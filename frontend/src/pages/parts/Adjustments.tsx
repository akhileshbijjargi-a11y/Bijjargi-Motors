import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface PartCategory {
  id: string
  name: string
  parentId: string | null
  active: boolean
}

interface PartLite {
  id: string
  partNumber: string
  description: string
  categoryId: string | null
  unitOfMeasure: string
  binLocation: string | null
  systemStock: number
  category?: PartCategory | null
}

type AdjustmentReason =
  | 'PHYSICAL_COUNT'
  | 'DAMAGE'
  | 'LOSS'
  | 'FOUND_STOCK'
  | 'DATA_CORRECTION'
  | 'SYSTEM_ERROR'
  | 'RETURN'
  | 'OTHER'

type AdjustmentStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

interface PartAdjustment {
  id: string
  partId: string
  previousQuantity: number
  newQuantity: number
  difference: number
  reason: AdjustmentReason
  supportingReference: string | null
  status: AdjustmentStatus
  requestedById: string
  approvedById: string | null
  createdAt: string
  approvedAt: string | null
  part: PartLite
  requestedBy: { name: string }
  approvedBy: { name: string } | null
}

const REASONS: { value: AdjustmentReason; label: string }[] = [
  { value: 'PHYSICAL_COUNT', label: 'Physical Count' },
  { value: 'DAMAGE', label: 'Damage' },
  { value: 'LOSS', label: 'Loss' },
  { value: 'FOUND_STOCK', label: 'Found Stock' },
  { value: 'DATA_CORRECTION', label: 'Data Correction' },
  { value: 'SYSTEM_ERROR', label: 'System Error' },
  { value: 'RETURN', label: 'Return' },
  { value: 'OTHER', label: 'Other' },
]
const REASON_LABEL: Record<AdjustmentReason, string> = Object.fromEntries(
  REASONS.map((r) => [r.value, r.label]),
) as Record<AdjustmentReason, string>

function formatDateTime(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

function PartPicker({ value, onSelect }: { value: PartLite | null; onSelect: (part: PartLite | null) => void }) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const { data, isFetching } = useQuery({
    queryKey: ['partSearch', debounced],
    queryFn: () => unwrap<Paginated<PartLite>>(api.get('/parts', { params: { search: debounced, pageSize: 10 } })),
    enabled: open && debounced.length > 0,
  })

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{value.partNumber}</span> — {value.description}{' '}
          <span className="text-slate-400">(stock: {value.systemStock})</span>
        </span>
        <button type="button" className="text-xs font-medium text-slate-500 hover:text-slate-800" onClick={() => onSelect(null)}>
          Change
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        className="input"
        placeholder="Search part number or description…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && debounced.length > 0 && (
        <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {isFetching && <div className="px-3 py-2 text-xs text-slate-400">Searching…</div>}
          {!isFetching && (data?.items.length ?? 0) === 0 && (
            <div className="px-3 py-2 text-xs text-slate-400">No parts found</div>
          )}
          {data?.items.map((p) => (
            <button
              key={p.id}
              type="button"
              className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onSelect(p)
                setQuery('')
                setOpen(false)
              }}
            >
              <span className="font-medium">{p.partNumber}</span> — {p.description}{' '}
              <span className="text-slate-400">(stock: {p.systemStock})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function RequestAdjustmentModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [part, setPart] = useState<PartLite | null>(null)
  const [newQuantity, setNewQuantity] = useState('')
  const [reason, setReason] = useState<AdjustmentReason | ''>('')
  const [supportingReference, setSupportingReference] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const createMutation = useMutation({
    mutationFn: () =>
      unwrap<PartAdjustment>(
        api.post('/parts/adjustments', {
          partId: part!.id,
          newQuantity: Number(newQuantity),
          reason,
          supportingReference: supportingReference.trim() || undefined,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adjustments'] })
      onClose()
    },
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  const qtyNum = Number(newQuantity)
  const canSubmit = !!part && newQuantity.trim() !== '' && !Number.isNaN(qtyNum) && qtyNum >= 0 && !!reason

  return (
    <Modal title="Request Stock Adjustment" onClose={onClose}>
      <div className="space-y-4">
        {formError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}
        <Field label="Part">
          <PartPicker value={part} onSelect={setPart} />
        </Field>
        <Field label="New Quantity">
          <input
            className="input"
            type="number"
            min={0}
            value={newQuantity}
            onChange={(e) => setNewQuantity(e.target.value)}
          />
        </Field>
        {part && newQuantity.trim() !== '' && !Number.isNaN(qtyNum) && (
          <div className="text-xs text-slate-500">
            Difference vs current system stock ({part.systemStock}):{' '}
            <span className={qtyNum - part.systemStock === 0 ? '' : qtyNum - part.systemStock < 0 ? 'text-rose-600' : 'text-emerald-600'}>
              {qtyNum - part.systemStock > 0 ? '+' : ''}
              {qtyNum - part.systemStock}
            </span>
          </div>
        )}
        <Field label="Reason">
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value as AdjustmentReason)}>
            <option value="">Select a reason…</option>
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Supporting Reference (optional)">
          <input
            className="input"
            value={supportingReference}
            onChange={(e) => setSupportingReference(e.target.value)}
            placeholder="e.g. delivery challan #, photo reference"
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSubmit || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? 'Submitting…' : 'Request Adjustment'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function Adjustments() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()
  const [status, setStatus] = useState<'' | AdjustmentStatus>('')
  const [page, setPage] = useState(1)
  const [showModal, setShowModal] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['adjustments', page, status],
    queryFn: () =>
      unwrap<Paginated<PartAdjustment>>(api.get('/parts/adjustments', { params: { page, status: status || undefined } })),
  })

  const approveMutation = useMutation({
    mutationFn: (id: string) => unwrap<PartAdjustment>(api.post(`/parts/adjustments/${id}/approve`)),
    onSuccess: () => {
      setActionError(null)
      qc.invalidateQueries({ queryKey: ['adjustments'] })
    },
    onError: (err) => setActionError((err as ApiRequestError).message),
  })
  const rejectMutation = useMutation({
    mutationFn: (id: string) => unwrap<PartAdjustment>(api.post(`/parts/adjustments/${id}/reject`)),
    onSuccess: () => {
      setActionError(null)
      qc.invalidateQueries({ queryKey: ['adjustments'] })
    },
    onError: (err) => setActionError((err as ApiRequestError).message),
  })

  function handleReject(id: string) {
    if (window.confirm('Reject this adjustment request? This cannot be undone.')) {
      rejectMutation.mutate(id)
    }
  }

  return (
    <div>
      <PageHeader
        title="Stock Adjustments"
        subtitle="Review and approve corrections to part quantities"
        actions={
          hasPermission('parts_adjustments:write') ? (
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              Request Adjustment
            </button>
          ) : undefined
        }
      />

      <div className="mb-4 flex items-center gap-2">
        <select
          className="input max-w-[200px]"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as AdjustmentStatus | '')
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {actionError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{actionError}</div>}

      {isLoading && <LoadingState />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No adjustments found." />}
      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Part</th>
                <th>Previous</th>
                <th>New</th>
                <th>Difference</th>
                <th>Reason</th>
                <th>Requested By</th>
                <th>Requested At</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((adj) => (
                <tr key={adj.id}>
                  <td>
                    <div className="font-medium text-slate-900">{adj.part.partNumber}</div>
                    <div className="text-xs text-slate-500">{adj.part.description}</div>
                  </td>
                  <td>{adj.previousQuantity}</td>
                  <td>{adj.newQuantity}</td>
                  <td className={adj.difference === 0 ? '' : adj.difference < 0 ? 'text-rose-600' : 'text-emerald-600'}>
                    {adj.difference > 0 ? '+' : ''}
                    {adj.difference}
                  </td>
                  <td>{REASON_LABEL[adj.reason]}</td>
                  <td>{adj.requestedBy.name}</td>
                  <td>{formatDateTime(adj.createdAt)}</td>
                  <td>
                    <StatusBadge status={adj.status} />
                  </td>
                  <td>
                    {adj.status === 'PENDING' && hasPermission('parts_adjustments:approve') && (
                      <div className="flex gap-1.5">
                        <button
                          className="btn btn-secondary"
                          disabled={approveMutation.isPending && approveMutation.variables === adj.id}
                          onClick={() => approveMutation.mutate(adj.id)}
                        >
                          Approve
                        </button>
                        <button
                          className="btn btn-danger"
                          disabled={rejectMutation.isPending && rejectMutation.variables === adj.id}
                          onClick={() => handleReject(adj.id)}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showModal && <RequestAdjustmentModal onClose={() => setShowModal(false)} />}
    </div>
  )
}
