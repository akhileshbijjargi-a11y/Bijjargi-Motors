import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, ErrorState } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface PartLite {
  id: string
  partNumber: string
  description: string
  unitOfMeasure: string
  binLocation: string | null
}

interface PartStockCountItem {
  id: string
  countId: string
  partId: string
  systemQuantity: number
  physicalQuantity: number | null
  difference: number | null
  reason: string | null
  adjustmentId: string | null
  part: PartLite
}

interface PartStockCount {
  id: string
  countNumber: string
  categoryScope: string | null
  rackScope: string | null
  startedById: string
  startedAt: string
  completedAt: string | null
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'APPROVED'
  items: PartStockCountItem[]
  startedBy: { name: string }
}

function formatDateTime(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

interface RowDraft {
  physicalQuantity: string
  reason: string
}

export function StockCountDetail() {
  const { id } = useParams<{ id: string }>()
  const qc = useQueryClient()
  const { hasPermission } = useAuth()

  const { data, isLoading, error } = useQuery({
    queryKey: ['stockCount', id],
    queryFn: () => unwrap<PartStockCount>(api.get(`/parts/counts/${id}`)),
    enabled: !!id,
  })

  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({})
  const [rowStatus, setRowStatus] = useState<Record<string, 'saving' | 'saved' | 'error'>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitResult, setSubmitResult] = useState<string[] | null>(null)

  // Seed local drafts from server data once per item — after that the draft
  // is the source of truth for what's on screen, so a background refetch
  // never clobbers text the user is mid-typing.
  useEffect(() => {
    if (!data) return
    setDrafts((prev) => {
      const next = { ...prev }
      for (const item of data.items) {
        if (!(item.id in next)) {
          next[item.id] = {
            physicalQuantity: item.physicalQuantity !== null ? String(item.physicalQuantity) : '',
            reason: item.reason ?? '',
          }
        }
      }
      return next
    })
  }, [data])

  const patchMutation = useMutation({
    mutationFn: (vars: { itemId: string; physicalQuantity: number; reason?: string }) =>
      unwrap<PartStockCountItem>(
        api.patch(`/parts/counts/${id}/items/${vars.itemId}`, {
          physicalQuantity: vars.physicalQuantity,
          reason: vars.reason,
        }),
      ),
    onMutate: (vars) => {
      setRowStatus((s) => ({ ...s, [vars.itemId]: 'saving' }))
      setRowErrors((s) => ({ ...s, [vars.itemId]: '' }))
    },
    onSuccess: (updated) => {
      setRowStatus((s) => ({ ...s, [updated.id]: 'saved' }))
      qc.setQueryData<PartStockCount | undefined>(['stockCount', id], (old) =>
        old ? { ...old, items: old.items.map((i) => (i.id === updated.id ? updated : i)) } : old,
      )
    },
    onError: (err, vars) => {
      setRowStatus((s) => ({ ...s, [vars.itemId]: 'error' }))
      setRowErrors((s) => ({ ...s, [vars.itemId]: (err as ApiRequestError).message }))
    },
  })

  const submitMutation = useMutation({
    mutationFn: () => unwrap<{ adjustmentIds: string[] }>(api.post(`/parts/counts/${id}/submit`)),
    onSuccess: (result) => {
      setSubmitError(null)
      setSubmitResult(result.adjustmentIds)
      qc.invalidateQueries({ queryKey: ['stockCount', id] })
      qc.invalidateQueries({ queryKey: ['stockCounts'] })
    },
    onError: (err) => setSubmitError((err as ApiRequestError).message),
  })

  function updateDraft(itemId: string, patch: Partial<RowDraft>) {
    setDrafts((prev) => ({ ...prev, [itemId]: { ...prev[itemId], ...patch } }))
  }

  function saveRow(itemId: string) {
    const draft = drafts[itemId]
    if (!draft || draft.physicalQuantity.trim() === '') return
    const qty = Number(draft.physicalQuantity)
    if (Number.isNaN(qty) || qty < 0) return
    const item = data?.items.find((i) => i.id === itemId)
    // Skip the round trip if nothing actually changed since the last save.
    if (item && item.physicalQuantity === qty && (item.reason ?? '') === draft.reason.trim()) return
    patchMutation.mutate({ itemId, physicalQuantity: qty, reason: draft.reason.trim() || undefined })
  }

  if (isLoading) return <LoadingState />
  if (error) return <ErrorState message={(error as ApiRequestError).message} />
  if (!data) return <ErrorState message="Stock count not found" />

  const editable = data.status === 'IN_PROGRESS'
  const canSubmit = hasPermission('parts_counts:write') && editable

  const uncountedCount = data.items.filter((i) => {
    const d = drafts[i.id]
    return !d || d.physicalQuantity.trim() === ''
  }).length
  const missingReasonCount = data.items.filter((i) => {
    const d = drafts[i.id]
    if (!d || d.physicalQuantity.trim() === '') return false
    const diff = Number(d.physicalQuantity) - i.systemQuantity
    return diff !== 0 && d.reason.trim() === ''
  }).length

  return (
    <div>
      <PageHeader
        title={`Stock Count ${data.countNumber}`}
        subtitle={`Started by ${data.startedBy.name} on ${formatDateTime(data.startedAt)}${
          data.completedAt ? ` · completed ${formatDateTime(data.completedAt)}` : ''
        }`}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={data.status} />
            {canSubmit && (
              <button
                className="btn btn-primary"
                disabled={submitMutation.isPending}
                onClick={() => submitMutation.mutate()}
              >
                {submitMutation.isPending ? 'Submitting…' : 'Submit Count'}
              </button>
            )}
          </div>
        }
      />

      {editable && (uncountedCount > 0 || missingReasonCount > 0) && (
        <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {uncountedCount > 0 && <div>{uncountedCount} part(s) still need a physical quantity entered.</div>}
          {missingReasonCount > 0 && <div>{missingReasonCount} part(s) have a variance and need a reason.</div>}
        </div>
      )}

      {submitError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{submitError}</div>}

      {submitResult && (
        <div className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Count submitted — {submitResult.length} adjustment(s) created and awaiting manager approval.{' '}
          <Link to="/parts/adjustments" className="font-medium underline">
            Go to Adjustments to approve
          </Link>
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Part Number</th>
              <th>Description</th>
              <th>Bin</th>
              <th>System Qty</th>
              <th>Physical Qty</th>
              <th>Difference</th>
              <th>Reason</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => {
              const draft = drafts[item.id] ?? { physicalQuantity: '', reason: '' }
              const qtyNum = draft.physicalQuantity.trim() === '' ? null : Number(draft.physicalQuantity)
              const diff = qtyNum === null || Number.isNaN(qtyNum) ? null : qtyNum - item.systemQuantity
              const needsReason = diff !== null && diff !== 0 && draft.reason.trim() === ''
              const status = rowStatus[item.id]
              return (
                <tr key={item.id} className={needsReason ? 'bg-amber-50/60' : undefined}>
                  <td className="font-medium text-slate-900">{item.part.partNumber}</td>
                  <td>{item.part.description}</td>
                  <td>{item.part.binLocation ?? '—'}</td>
                  <td>{item.systemQuantity}</td>
                  <td>
                    <input
                      className="input w-24"
                      type="number"
                      min={0}
                      disabled={!editable}
                      value={draft.physicalQuantity}
                      onChange={(e) => updateDraft(item.id, { physicalQuantity: e.target.value })}
                      onBlur={() => saveRow(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                    />
                  </td>
                  <td className={diff === null ? 'text-slate-400' : diff === 0 ? 'text-emerald-600' : 'text-rose-600'}>
                    {diff === null ? '—' : diff > 0 ? `+${diff}` : diff}
                  </td>
                  <td>
                    <input
                      className="input w-48"
                      placeholder={needsReason ? 'Required for variance' : 'Optional'}
                      disabled={!editable}
                      value={draft.reason}
                      onChange={(e) => updateDraft(item.id, { reason: e.target.value })}
                      onBlur={() => saveRow(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                    />
                  </td>
                  <td className="text-xs">
                    {status === 'saving' && <span className="text-slate-400">Saving…</span>}
                    {status === 'saved' && <span className="text-emerald-600">Saved</span>}
                    {status === 'error' && <span className="text-rose-600">{rowErrors[item.id]}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
