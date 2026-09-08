import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

type ExceptionStatus = 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'IGNORED' | 'APPROVED_ADJUSTMENT'
type ExceptionEntityType = 'VEHICLE' | 'PART'
type ExceptionType =
  | 'VEHICLE_MISSING'
  | 'VEHICLE_UNEXPECTED'
  | 'VEHICLE_STATUS_MISMATCH'
  | 'VEHICLE_UNVERIFIED'
  | 'PARTS_SHORT'
  | 'PARTS_EXCESS'
  | 'PARTS_NOT_COUNTED'

interface ExceptionItem {
  id: string
  type: ExceptionType
  entityType: ExceptionEntityType
  referenceLabel: string
  cdmsValue: string | null
  physicalValue: string | null
  systemValue: string | null
  description: string | null
  status: ExceptionStatus
  assignedToId: string | null
  resolutionNotes: string | null
  createdAt: string
  vehicle: { id: string; vin: string; model: { name: string; variant: string | null } } | null
  part: { id: string; partNumber: string; description: string } | null
  assignedTo: { name: string } | null
  resolvedBy: { name: string } | null
}

const STATUS_OPTIONS: ExceptionStatus[] = ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'IGNORED', 'APPROVED_ADJUSTMENT']
const TYPE_OPTIONS: ExceptionType[] = [
  'VEHICLE_MISSING',
  'VEHICLE_UNEXPECTED',
  'VEHICLE_STATUS_MISMATCH',
  'VEHICLE_UNVERIFIED',
  'PARTS_SHORT',
  'PARTS_EXCESS',
  'PARTS_NOT_COUNTED',
]

function label(value: string) {
  return value.replace(/_/g, ' ')
}

export function OpenVariances() {
  const navigate = useNavigate()
  const { hasPermission } = useAuth()
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState(() => searchParams.get('status') ?? '')
  const [type, setType] = useState(() => searchParams.get('type') ?? '')
  const [entityType, setEntityType] = useState(() => searchParams.get('entityType') ?? '')

  const [noteModal, setNoteModal] = useState<{ id: string; action: 'RESOLVED' | 'IGNORED' } | null>(null)
  const [noteText, setNoteText] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    setPage(1)
  }, [status, type, entityType])

  const { data, isLoading, error } = useQuery({
    queryKey: ['exceptions', page, status, type, entityType],
    queryFn: () =>
      unwrap<Paginated<ExceptionItem>>(
        api.get('/reconciliation/exceptions', {
          params: {
            page,
            status: status || undefined,
            type: type || undefined,
            entityType: entityType || undefined,
          },
        }),
      ),
  })

  const patchMutation = useMutation({
    mutationFn: (input: { id: string; status: ExceptionStatus; resolutionNotes?: string }) =>
      unwrap(api.patch(`/reconciliation/exceptions/${input.id}`, { status: input.status, resolutionNotes: input.resolutionNotes })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['exceptions'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      setNoteModal(null)
      setNoteText('')
      setActionError(null)
    },
    onError: (err) => setActionError((err as ApiRequestError).message),
  })

  function canAct(entity: ExceptionEntityType) {
    return hasPermission(entity === 'VEHICLE' ? 'vehicle_reconciliation:write' : 'parts_reconciliation:write')
  }

  function investigate(id: string) {
    setActionError(null)
    patchMutation.mutate({ id, status: 'UNDER_REVIEW' })
  }

  function openNoteModal(id: string, action: 'RESOLVED' | 'IGNORED') {
    setActionError(null)
    setNoteText('')
    setNoteModal({ id, action })
  }

  function submitNoteModal() {
    if (!noteModal) return
    if (!noteText.trim()) {
      setActionError(
        noteModal.action === 'RESOLVED' ? 'Resolution notes are required.' : 'A reason is required to ignore this exception.',
      )
      return
    }
    patchMutation.mutate({ id: noteModal.id, status: noteModal.action, resolutionNotes: noteText.trim() })
  }

  const data_ = data

  return (
    <div>
      <PageHeader title="Open Variances" subtitle="Reconciliation exceptions raised across vehicles and spare parts." />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[160px]">
          <Field label="Status">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[200px]">
          <Field label="Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {label(t)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[160px]">
          <Field label="Entity">
            <select className="input" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              <option value="">Vehicles &amp; Parts</option>
              <option value="VEHICLE">Vehicles</option>
              <option value="PART">Parts</option>
            </select>
          </Field>
        </div>
        {(status || type || entityType) && (
          <button
            className="btn btn-secondary"
            onClick={() => {
              setStatus('')
              setType('')
              setEntityType('')
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {actionError && !noteModal && (
        <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{actionError}</div>
      )}

      {isLoading && <LoadingState label="Loading exceptions…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data_ && data_.items.length === 0 && <EmptyState label="No variances match these filters." />}

      {data_ && data_.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Type</th>
                <th>Entity</th>
                <th>Reference</th>
                <th>CDMS / System</th>
                <th>Physical</th>
                <th>Description</th>
                <th>Status</th>
                <th>Assigned To</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data_.items.map((ex) => {
                const canActOnRow = canAct(ex.entityType)
                const entityLabel = ex.vehicle ? ex.vehicle.vin : ex.part ? ex.part.partNumber : '—'
                const entityHref = ex.vehicle ? `/vehicles/${ex.vehicle.id}` : ex.part ? `/parts/${ex.part.id}` : null
                return (
                  <tr key={ex.id}>
                    <td>{label(ex.type)}</td>
                    <td>
                      {entityHref ? (
                        <button
                          className="font-medium text-slate-900 underline decoration-slate-300 hover:decoration-slate-900"
                          onClick={() => navigate(entityHref)}
                        >
                          {entityLabel}
                        </button>
                      ) : (
                        entityLabel
                      )}
                    </td>
                    <td>{ex.referenceLabel}</td>
                    <td>{ex.cdmsValue ?? ex.systemValue ?? '—'}</td>
                    <td>{ex.physicalValue ?? '—'}</td>
                    <td className="max-w-xs whitespace-normal text-slate-600">{ex.description ?? '—'}</td>
                    <td>
                      <StatusBadge status={ex.status} />
                    </td>
                    <td>{ex.assignedTo?.name ?? '—'}</td>
                    <td>{new Date(ex.createdAt).toLocaleDateString()}</td>
                    <td>
                      {canActOnRow ? (
                        <div className="flex flex-wrap gap-1.5">
                          {ex.status === 'OPEN' && (
                            <button
                              className="btn btn-secondary !px-2 !py-1 text-xs"
                              disabled={patchMutation.isPending}
                              onClick={() => investigate(ex.id)}
                            >
                              Investigate
                            </button>
                          )}
                          {(ex.status === 'OPEN' || ex.status === 'UNDER_REVIEW') && (
                            <>
                              <button
                                className="btn btn-primary !px-2 !py-1 text-xs"
                                disabled={patchMutation.isPending}
                                onClick={() => openNoteModal(ex.id, 'RESOLVED')}
                              >
                                Resolve
                              </button>
                              <button
                                className="btn btn-secondary !px-2 !py-1 text-xs"
                                disabled={patchMutation.isPending}
                                onClick={() => openNoteModal(ex.id, 'IGNORED')}
                              >
                                Ignore
                              </button>
                            </>
                          )}
                          {!['OPEN', 'UNDER_REVIEW'].includes(ex.status) && (
                            <span className="text-xs text-slate-400">Closed</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Pagination page={data_.page} totalPages={data_.totalPages} onChange={setPage} />
        </div>
      )}

      {noteModal && (
        <Modal
          title={noteModal.action === 'RESOLVED' ? 'Resolve Exception' : 'Ignore Exception'}
          onClose={() => setNoteModal(null)}
        >
          <div className="space-y-3">
            {actionError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{actionError}</div>}
            <Field label={noteModal.action === 'RESOLVED' ? 'Resolution notes' : 'Reason for ignoring'}>
              <textarea
                className="input min-h-[100px]"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={
                  noteModal.action === 'RESOLVED'
                    ? 'Describe how this variance was resolved…'
                    : 'Explain why this variance is being ignored…'
                }
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setNoteModal(null)}>
                Cancel
              </button>
              <button
                className={noteModal.action === 'RESOLVED' ? 'btn btn-primary' : 'btn btn-danger'}
                disabled={patchMutation.isPending}
                onClick={submitNoteModal}
              >
                {patchMutation.isPending ? 'Saving…' : noteModal.action === 'RESOLVED' ? 'Resolve' : 'Ignore'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
