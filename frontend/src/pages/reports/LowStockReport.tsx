import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState } from '../../components/ui/Common'

interface LowStockRow {
  partNumber: string
  description: string
  currentStock: number
  minimumStock: number
  reorderLevel: number
  shortfall: number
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

export function LowStockReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'low-stock'],
    queryFn: () => unwrap<LowStockRow[]>(api.get('/reports/low-stock')),
  })

  async function handleExport(format: 'csv' | 'xlsx') {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/low-stock', {}, format)
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Low Stock Report"
        subtitle="Active parts at or below their reorder level, with the shortfall to close the gap."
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

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.length === 0 && <EmptyState label="No parts are currently at or below their reorder level." />}

      {data && data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Part Number</th>
                <th>Description</th>
                <th>Current Stock</th>
                <th>Minimum Stock</th>
                <th>Reorder Level</th>
                <th>Shortfall</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.partNumber}>
                  <td className="font-medium text-slate-900">{row.partNumber}</td>
                  <td>{row.description}</td>
                  <td>{row.currentStock}</td>
                  <td>{row.minimumStock}</td>
                  <td>{row.reorderLevel}</td>
                  <td className="font-semibold text-rose-600">{row.shortfall}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-400">{data.length} parts below reorder level</div>
        </div>
      )}
    </div>
  )
}
