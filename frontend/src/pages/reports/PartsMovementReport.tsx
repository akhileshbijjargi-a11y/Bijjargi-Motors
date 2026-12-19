import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field, Pagination } from '../../components/ui/Common'

interface PartCategory {
  id: string
  name: string
}

interface PartLite {
  id: string
  partNumber: string
  description: string
}

type PartTransactionType =
  | 'OPENING'
  | 'RECEIPT'
  | 'RETAIL'
  | 'WORKSHOP_ISSUE'
  | 'RETURN_CUSTOMER'
  | 'RETURN_WORKSHOP'
  | 'RETURN_SUPPLIER'
  | 'ADJUSTMENT'
  | 'TRANSFER'
  | 'WARRANTY'
  | 'DAMAGED'

const TYPE_OPTIONS: PartTransactionType[] = [
  'OPENING',
  'RECEIPT',
  'RETAIL',
  'WORKSHOP_ISSUE',
  'RETURN_CUSTOMER',
  'RETURN_WORKSHOP',
  'RETURN_SUPPLIER',
  'ADJUSTMENT',
  'TRANSFER',
  'WARRANTY',
  'DAMAGED',
]

interface MovementRow {
  id: string
  type: PartTransactionType
  quantityIn: number
  quantityOut: number
  balanceAfter: number
  referenceNumber: string | null
  occurredAt: string
  remarks: string | null
  part: { partNumber: string; description: string }
  user: { name: string }
}

async function downloadReport(
  path: string,
  params: Record<string, unknown>,
  format: 'csv' | 'xlsx',
): Promise<boolean> {
  const res = await api.get(path, { params: { ...params, format }, responseType: 'blob' })
  const disposition = res.headers['content-disposition'] as string | undefined
  const filename = disposition?.match(/filename="(.+)"/)?.[1] ?? `report.${format}`
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  return res.headers['x-report-truncated'] === 'true'
}

export function PartsMovementReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [page, setPage] = useState(1)
  const [partSearchInput, setPartSearchInput] = useState('')
  const [partSearch, setPartSearch] = useState('')
  const [selectedPart, setSelectedPart] = useState<PartLite | null>(null)
  const [showPartResults, setShowPartResults] = useState(false)
  const [categoryId, setCategoryId] = useState('')
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportNotice, setExportNotice] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setPartSearch(partSearchInput), 300)
    return () => clearTimeout(t)
  }, [partSearchInput])

  useEffect(() => {
    setPage(1)
  }, [selectedPart, categoryId, type, from, to])

  const categoriesQuery = useQuery({
    queryKey: ['part-categories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  const partSearchQuery = useQuery({
    queryKey: ['part-search', partSearch],
    queryFn: () =>
      unwrap<Paginated<PartLite>>(api.get('/parts', { params: { search: partSearch, pageSize: 8 } })),
    enabled: partSearch.length > 0,
  })

  const params = {
    partId: selectedPart?.id || undefined,
    categoryId: categoryId || undefined,
    type: type || undefined,
    from: from || undefined,
    to: to || undefined,
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'parts-movement', page, params],
    queryFn: () =>
      unwrap<Paginated<MovementRow>>(api.get('/reports/parts-movement', { params: { ...params, page } })),
  })

  async function handleExport(format: 'csv' | 'xlsx') {
    setExportError(null)
    setExportNotice(null)
    setExporting(true)
    try {
      const truncated = await downloadReport('/reports/parts-movement', params, format)
      if (truncated) setExportNotice('Export was truncated to the first 5,000 matching transactions.')
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  const categories = categoriesQuery.data ?? []

  return (
    <div>
      <PageHeader
        title="Parts Movement Report"
        subtitle="Full ledger of parts transactions — receipts, retail, issues, returns and adjustments."
        actions={
          canExport ? (
            <>
              <button className="btn btn-secondary" disabled={exporting} onClick={() => handleExport('csv')}>
                Export CSV
              </button>
              <button className="btn btn-secondary" disabled={exporting} onClick={() => handleExport('xlsx')}>
                Export XLSX
              </button>
            </>
          ) : undefined
        }
      />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="relative min-w-[220px]">
          <Field label="Part">
            {selectedPart ? (
              <div className="flex items-center justify-between rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <span className="truncate font-medium text-slate-900">{selectedPart.partNumber}</span>
                <button
                  className="ml-2 text-slate-400 hover:text-slate-700"
                  onClick={() => {
                    setSelectedPart(null)
                    setPartSearchInput('')
                  }}
                >
                  ✕
                </button>
              </div>
            ) : (
              <input
                className="input"
                placeholder="Search part number…"
                value={partSearchInput}
                onChange={(e) => {
                  setPartSearchInput(e.target.value)
                  setShowPartResults(true)
                }}
                onFocus={() => setShowPartResults(true)}
                onBlur={() => setTimeout(() => setShowPartResults(false), 150)}
              />
            )}
          </Field>
          {showPartResults && !selectedPart && partSearch && (partSearchQuery.data?.items.length ?? 0) > 0 && (
            <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
              {partSearchQuery.data!.items.map((p) => (
                <li key={p.id}>
                  <button
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                    onClick={() => {
                      setSelectedPart(p)
                      setPartSearchInput('')
                      setShowPartResults(false)
                    }}
                  >
                    <span className="font-medium text-slate-900">{p.partNumber}</span>
                    <span className="ml-2 text-slate-500">{p.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-[180px]">
          <Field label="Category">
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[180px]">
          <Field label="Transaction Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[140px]">
          <Field label="From">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
        <div className="min-w-[140px]">
          <Field label="To">
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
      </div>

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}
      {exportNotice && <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{exportNotice}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No transactions match these filters." />}

      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Date</th>
                <th>Part Number</th>
                <th>Description</th>
                <th>Type</th>
                <th>Qty In</th>
                <th>Qty Out</th>
                <th>Balance After</th>
                <th>Reference</th>
                <th>User</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.occurredAt).toLocaleString()}</td>
                  <td className="font-medium text-slate-900">{row.part.partNumber}</td>
                  <td>{row.part.description}</td>
                  <td>{row.type.replace(/_/g, ' ')}</td>
                  <td>{row.quantityIn || '—'}</td>
                  <td>{row.quantityOut || '—'}</td>
                  <td>{row.balanceAfter}</td>
                  <td>{row.referenceNumber ?? '—'}</td>
                  <td>{row.user.name}</td>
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
