import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, ErrorState } from '../../components/ui/Common'

interface ManagementSummaryData {
  vehicles: {
    physicalStock: number
    cdmsStock: number
    variance: number
    verifiedToday: number
    pendingVerification: number
  }
  parts: {
    systemStock: number
    physicalStock: number
    variance: number
    lowStockItems: number
    openExceptions: number
  }
}

function MetricRow({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' | 'warn' }) {
  const toneClass = {
    good: 'text-emerald-600',
    bad: 'text-rose-600',
    warn: 'text-amber-600',
    undefined: 'text-slate-900',
  }[tone ?? 'undefined']
  return (
    <div className="flex items-center justify-between border-b border-slate-100 py-3 last:border-b-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className={`text-lg font-semibold ${toneClass}`}>{value}</span>
    </div>
  )
}

async function downloadReport(path: string, params: Record<string, unknown>, format: 'pdf') {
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

export function ManagementSummaryReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'management-summary'],
    queryFn: () => unwrap<ManagementSummaryData>(api.get('/reports/management-summary')),
  })

  async function handleExport() {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/management-summary', {}, 'pdf')
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Management Summary"
        subtitle="A single-page snapshot of vehicle and spare parts stock health for management review."
        actions={
          canExport ? (
            <button className="btn btn-secondary" disabled={exporting} onClick={handleExport}>
              {exporting ? 'Generating…' : 'Export PDF'}
            </button>
          ) : undefined
        }
      />

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading summary…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}

      {data && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="card p-5">
            <h2 className="mb-1 text-base font-semibold text-slate-900">Vehicles</h2>
            <p className="mb-2 text-xs text-slate-400">Physical stockyard vs CDMS records</p>
            <MetricRow label="Physical Stock" value={data.vehicles.physicalStock} />
            <MetricRow label="CDMS Stock" value={data.vehicles.cdmsStock} />
            <MetricRow
              label="Variance"
              value={data.vehicles.variance}
              tone={data.vehicles.variance === 0 ? 'good' : 'bad'}
            />
            <MetricRow label="Verified Today" value={data.vehicles.verifiedToday} tone="good" />
            <MetricRow
              label="Pending Verification"
              value={data.vehicles.pendingVerification}
              tone={data.vehicles.pendingVerification > 0 ? 'warn' : 'good'}
            />
          </div>

          <div className="card p-5">
            <h2 className="mb-1 text-base font-semibold text-slate-900">Spare Parts</h2>
            <p className="mb-2 text-xs text-slate-400">System ledger vs physical count</p>
            <MetricRow label="System Stock" value={data.parts.systemStock} />
            <MetricRow label="Physical Stock" value={data.parts.physicalStock} />
            <MetricRow label="Variance" value={data.parts.variance} tone={data.parts.variance === 0 ? 'good' : 'bad'} />
            <MetricRow
              label="Low Stock Items"
              value={data.parts.lowStockItems}
              tone={data.parts.lowStockItems > 0 ? 'bad' : 'good'}
            />
            <MetricRow
              label="Open Exceptions"
              value={data.parts.openExceptions}
              tone={data.parts.openExceptions > 0 ? 'warn' : 'good'}
            />
          </div>
        </div>
      )}
    </div>
  )
}
