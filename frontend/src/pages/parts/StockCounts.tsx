import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface PartCategory {
  id: string
  name: string
  parentId: string | null
  active: boolean
}

interface PartStockCountItem {
  id: string
  partId: string
  systemQuantity: number
  physicalQuantity: number | null
  difference: number | null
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

function StartCountModal({
  categories,
  onClose,
  onStarted,
}: {
  categories: PartCategory[]
  onClose: () => void
  onStarted: (id: string) => void
}) {
  const [categoryScope, setCategoryScope] = useState('')
  const [rackScope, setRackScope] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const startMutation = useMutation({
    mutationFn: () =>
      unwrap<PartStockCount>(
        api.post('/parts/counts', {
          categoryScope: categoryScope || undefined,
          rackScope: rackScope.trim() || undefined,
        }),
      ),
    onSuccess: (count) => onStarted(count.id),
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  return (
    <Modal title="Start Physical Stock Count" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Leave both fields blank to count every active part. Each part's system quantity is snapshotted the moment
          the count starts, so it won't shift under you while counting.
        </p>
        {formError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}
        <Field label="Category (optional)">
          <select className="input" value={categoryScope} onChange={(e) => setCategoryScope(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rack / Bin location (optional)">
          <input
            className="input"
            value={rackScope}
            onChange={(e) => setRackScope(e.target.value)}
            placeholder="e.g. A-12"
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={startMutation.isPending}
            onClick={() => startMutation.mutate()}
          >
            {startMutation.isPending ? 'Starting…' : 'Start Count'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function StockCounts() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [showModal, setShowModal] = useState(false)

  const { data, isLoading, error } = useQuery({
    queryKey: ['stockCounts'],
    queryFn: () => unwrap<PartStockCount[]>(api.get('/parts/counts')),
  })

  const { data: categories } = useQuery({
    queryKey: ['partCategories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  function scopeLabel(count: PartStockCount) {
    const parts: string[] = []
    if (count.categoryScope) {
      const cat = categories?.find((c) => c.id === count.categoryScope)
      parts.push(`Category: ${cat?.name ?? '—'}`)
    }
    if (count.rackScope) parts.push(`Bin: ${count.rackScope}`)
    return parts.length > 0 ? parts.join(' · ') : 'All parts'
  }

  return (
    <div>
      <PageHeader
        title="Physical Stock Counts"
        subtitle="Start a count session and reconcile physical quantities against system stock"
        actions={
          hasPermission('parts_counts:write') ? (
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              Start Count
            </button>
          ) : undefined
        }
      />

      {isLoading && <LoadingState />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.length === 0 && <EmptyState label="No stock counts have been started yet." />}
      {data && data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Count #</th>
                <th>Status</th>
                <th>Scope</th>
                <th>Items</th>
                <th>Started By</th>
                <th>Started At</th>
                <th>Completed At</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.map((count) => (
                <tr key={count.id} className="cursor-pointer" onClick={() => navigate(`/parts/counts/${count.id}`)}>
                  <td className="font-medium text-slate-900">{count.countNumber}</td>
                  <td>
                    <StatusBadge status={count.status} />
                  </td>
                  <td>{scopeLabel(count)}</td>
                  <td>{count.items.length}</td>
                  <td>{count.startedBy.name}</td>
                  <td>{formatDateTime(count.startedAt)}</td>
                  <td>{formatDateTime(count.completedAt)}</td>
                  <td>
                    <button
                      className="btn btn-secondary"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate(`/parts/counts/${count.id}`)
                      }}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <StartCountModal
          categories={categories ?? []}
          onClose={() => setShowModal(false)}
          onStarted={(id) => {
            setShowModal(false)
            navigate(`/parts/counts/${id}`)
          }}
        />
      )}
    </div>
  )
}
