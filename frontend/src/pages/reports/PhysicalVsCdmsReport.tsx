import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field, StatCard } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface VehicleModel {
  id: string
  name: string
  variant: string | null
}

interface StockyardLocation {
  id: string
  type: string
  code: string
  name: string | null
}

type ReconciliationResult = 'MATCH' | 'INVESTIGATE' | 'UNEXPECTED' | 'STATUS_MISMATCH' | 'UNVERIFIED'

interface PhysicalVsCdmsData {
  summary: Record<ReconciliationResult, number>
  detail: Array<{
    vin: string
    model: string
    cdmsStatus: string | null
    physicalStatus: string
    result: ReconciliationResult
    varianceReason: string | null
  }>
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

export function PhysicalVsCdmsReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [modelId, setModelId] = useState('')
  const [vehicleClass, setVehicleClass] = useState('')
  const [locationId, setLocationId] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const modelsQuery = useQuery({
    queryKey: ['vehicle-models'],
    queryFn: () => unwrap<VehicleModel[]>(api.get('/vehicles/models')),
  })
  const locationsQuery = useQuery({
    queryKey: ['vehicle-locations'],
    queryFn: () => unwrap<StockyardLocation[]>(api.get('/vehicles/locations')),
  })

  const params = {
    modelId: modelId || undefined,
    vehicleClass: vehicleClass || undefined,
    locationId: locationId || undefined,
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'physical-vs-cdms', params],
    queryFn: () => unwrap<PhysicalVsCdmsData>(api.get('/reports/physical-vs-cdms', { params })),
  })

  async function handleExport(format: 'csv' | 'xlsx') {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/physical-vs-cdms', params, format)
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  const models = modelsQuery.data ?? []
  const locations = locationsQuery.data ?? []

  return (
    <div>
      <PageHeader
        title="Physical vs CDMS Report"
        subtitle="Reconciliation outcome for every vehicle: physical stockyard status vs CDMS record."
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
        <div className="min-w-[180px]">
          <Field label="Model">
            <select className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">All models</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.variant ?? ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[130px]">
          <Field label="CV / PV">
            <select className="input" value={vehicleClass} onChange={(e) => setVehicleClass(e.target.value)}>
              <option value="">All</option>
              <option value="CV">CV</option>
              <option value="PV">PV</option>
            </select>
          </Field>
        </div>
        <div className="min-w-[160px]">
          <Field label="Location">
            <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code}
                  {l.name ? ` — ${l.name}` : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}

      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <StatCard label="Match" value={data.summary.MATCH} tone="good" />
            <StatCard label="Investigate" value={data.summary.INVESTIGATE} tone={data.summary.INVESTIGATE > 0 ? 'bad' : 'good'} />
            <StatCard label="Unexpected" value={data.summary.UNEXPECTED} tone={data.summary.UNEXPECTED > 0 ? 'bad' : 'good'} />
            <StatCard
              label="Status Mismatch"
              value={data.summary.STATUS_MISMATCH}
              tone={data.summary.STATUS_MISMATCH > 0 ? 'bad' : 'good'}
            />
            <StatCard
              label="Unverified"
              value={data.summary.UNVERIFIED}
              tone={data.summary.UNVERIFIED > 0 ? 'warn' : 'good'}
            />
          </div>

          {data.detail.length === 0 ? (
            <EmptyState label="No vehicles match these filters." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>VIN</th>
                    <th>Model</th>
                    <th>CDMS Status</th>
                    <th>Physical Status</th>
                    <th>Result</th>
                    <th>Variance Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.detail.map((row) => (
                    <tr key={row.vin}>
                      <td className="font-medium text-slate-900">{row.vin}</td>
                      <td>{row.model}</td>
                      <td>{row.cdmsStatus ?? '—'}</td>
                      <td>{row.physicalStatus.replace(/_/g, ' ')}</td>
                      <td>
                        <StatusBadge status={row.result} />
                      </td>
                      <td className="max-w-xs whitespace-normal text-slate-500">{row.varianceReason ?? '—'}</td>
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
