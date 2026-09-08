import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field } from '../../components/ui/Common'

interface PartCategory {
  id: string
  name: string
}

interface PartsStockRow {
  partNumber: string
  description: string
  opening: number
  received: number
  retail: number
  workshopIssue: number
  returns: number
  adjustments: number
  closing: number
  physical: number | null
  variance: number | null
}

async function downloadReport(path: string, params: Record<string, unknown>, format: 'csv' | 'xlsx') {
  const res = await api.get(path, { params: { ...params, format }, responseType: 'blob' })
  const disposition = res.headers['content-disposition'] as string | undefined
  const filename = disposition?.match(/filename="(.+)"/)?.[1] ?? `report.${format}`
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function PartsStockReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const categoriesQuery = useQuery({
    queryKey: ['part-categories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  const params = {
    search: search || undefined,
    categoryId: categoryId || undefined,
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'parts-stock', params],
    queryFn: () => unwrap<PartsStockRow[]>(api.get('/reports/parts-stock', { params })),
  })

  async function handleExport(format: 'csv' | 'xlsx') {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/parts-stock', params, format)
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
        title="Parts Stock Report"
        subtitle="Opening, movement and closing balances for every active part, with physical variance."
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
        <div className="min-w-[220px] flex-1">
          <Field label="Search">
            <input
              className="input"
              placeholder="Part number or description…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </Field>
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
      </div>

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.length === 0 && <EmptyState label="No parts match these filters." />}

      {data && data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Part Number</th>
                <th>Description</th>
                <th>Opening</th>
                <th>Received</th>
                <th>Retail</th>
                <th>Workshop Issue</th>
                <th>Returns</th>
                <th>Adjustments</th>
                <th>Closing</th>
                <th>Physical</th>
                <th>Variance</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.partNumber}>
                  <td className="font-medium text-slate-900">{row.partNumber}</td>
                  <td>{row.description}</td>
                  <td>{row.opening}</td>
                  <td>{row.received}</td>
                  <td>{row.retail}</td>
                  <td>{row.workshopIssue}</td>
                  <td>{row.returns}</td>
                  <td>{row.adjustments}</td>
                  <td>{row.closing}</td>
                  <td>{row.physical ?? '—'}</td>
                  <td className={row.variance ? 'font-semibold text-rose-600' : 'text-slate-400'}>
                    {row.variance ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-400">{data.length} parts</div>
        </div>
      )}
    </div>
  )
}
