import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState } from '../../components/ui/Common'

interface AgeingSummaryBucket {
  bucket: string
  count: number
}

interface AgeingDetailRow {
  vin: string
  model: string
  ageInDays: number
  bucket: string
  location: string | null
  status: string
}

interface AgeingReportData {
  summary: AgeingSummaryBucket[]
  detail: AgeingDetailRow[]
}

async function downloadReport(path: string, params: Record<string, unknown>, format: 'csv' | 'xlsx' | 'pdf') {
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

export function VehicleAgeingReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'vehicle-ageing'],
    queryFn: () => unwrap<AgeingReportData>(api.get('/reports/vehicle-ageing')),
  })

  async function handleExport(format: 'csv' | 'xlsx' | 'pdf') {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/vehicle-ageing', {}, format)
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Vehicle Ageing Report"
        subtitle="Days-in-stock distribution across the standard PRD ageing buckets."
        actions={
          canExport ? (
            <>
              <button className="btn btn-secondary" disabled={exporting} onClick={() => handleExport('csv')}>
                Export CSV
              </button>
              <button className="btn btn-secondary" disabled={exporting} onClick={() => handleExport('xlsx')}>
                Export XLSX
              </button>
              <button className="btn btn-secondary" disabled={exporting} onClick={() => handleExport('pdf')}>
                Export PDF
              </button>
            </>
          ) : undefined
        }
      />

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}

      {data && (
        <div className="space-y-4">
          <div className="card p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Vehicles by Age Bucket</h2>
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer>
                <BarChart data={data.summary} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, (max: number) => Math.max(1, Math.ceil(max))]}
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    width={32}
                  />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 13 }}
                  />
                  <Bar dataKey="count" name="Vehicles" fill="#0284c7" radius={[4, 4, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {data.detail.length === 0 ? (
            <EmptyState label="No vehicles with a recorded receipt date." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>VIN</th>
                    <th>Model</th>
                    <th>Age (days)</th>
                    <th>Bucket</th>
                    <th>Location</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.detail.map((row) => (
                    <tr key={row.vin}>
                      <td className="font-medium text-slate-900">{row.vin}</td>
                      <td>{row.model}</td>
                      <td>{row.ageInDays}</td>
                      <td>{row.bucket}</td>
                      <td>{row.location ?? '—'}</td>
                      <td>{row.status.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-400">
                {data.detail.length} vehicles
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
