import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface PartCategory {
  id: string
  name: string
}

interface PartLite {
  id: string
  partNumber: string
  description: string
  category?: PartCategory | null
}

type PartReconciliationStatus = 'MATCH' | 'SHORT' | 'EXCESS' | 'NOT_COUNTED'

interface PartReconciliationRow {
  part: PartLite
  systemStock: number
  physicalQuantity: number | null
  difference: number | null
  status: PartReconciliationStatus
  lastCountedAt: string | null
}

function formatDateTime(iso: string | null) {
  if (!iso) return 'Never'
  return new Date(iso).toLocaleString()
}

export function PartsReconciliation() {
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [status, setStatus] = useState<'' | PartReconciliationStatus>('')
  const [page, setPage] = useState(1)

  const { data: categories } = useQuery({
    queryKey: ['partCategories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  const { data, isLoading, error } = useQuery({
    queryKey: ['partsReconciliation', page, search, categoryId, status],
    queryFn: () =>
      unwrap<Paginated<PartReconciliationRow>>(
        api.get('/reconciliation/parts', {
          params: { page, search: search || undefined, categoryId: categoryId || undefined, status: status || undefined },
        }),
      ),
  })

  return (
    <div>
      <PageHeader
        title="Parts Reconciliation"
        subtitle="Compare live system stock against the most recent physical count for every part"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          className="input max-w-xs"
          placeholder="Search part number or description…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          className="input max-w-[200px]"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All categories</option>
          {categories?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          className="input max-w-[200px]"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as PartReconciliationStatus | '')
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="MATCH">Match</option>
          <option value="SHORT">Short</option>
          <option value="EXCESS">Excess</option>
          <option value="NOT_COUNTED">Not Counted</option>
        </select>
      </div>

      {isLoading && <LoadingState />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No parts match these filters." />}
      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Part Number</th>
                <th>Description</th>
                <th>Category</th>
                <th>System Stock</th>
                <th>Physical Quantity</th>
                <th>Difference</th>
                <th>Status</th>
                <th>Last Counted</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.part.id}>
                  <td className="font-medium text-slate-900">{row.part.partNumber}</td>
                  <td>{row.part.description}</td>
                  <td>{row.part.category?.name ?? '—'}</td>
                  <td>{row.systemStock}</td>
                  <td>{row.physicalQuantity ?? '—'}</td>
                  <td
                    className={
                      row.difference === null || row.difference === 0
                        ? ''
                        : row.difference < 0
                          ? 'text-rose-600'
                          : 'text-emerald-600'
                    }
                  >
                    {row.difference === null ? '—' : row.difference > 0 ? `+${row.difference}` : row.difference}
                  </td>
                  <td>
                    <StatusBadge status={row.status} />
                  </td>
                  <td>{formatDateTime(row.lastCountedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}
    </div>
  )
}
