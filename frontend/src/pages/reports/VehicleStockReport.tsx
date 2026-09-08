import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field } from '../../components/ui/Common'

interface VehicleModel {
  id: string
  name: string
  variant: string | null
  vehicleClass: 'CV' | 'PV'
}

interface StockyardLocation {
  id: string
  type: string
  code: string
  name: string | null
}

interface VehicleStatusOption {
  id: string
  code: string
  label: string
}

interface StockRow {
  vin: string
  chassisNumber: string
  model: string
  variant: string | null
  vehicleClass: string
  dateReceived: string | null
  ageInDays: number | null
  location: string | null
  status: string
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

export function VehicleStockReport() {
  const { hasPermission } = useAuth()
  const canExport = hasPermission('reports:export')

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [modelId, setModelId] = useState('')
  const [vehicleClass, setVehicleClass] = useState('')
  const [status, setStatus] = useState('')
  const [locationId, setLocationId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const modelsQuery = useQuery({
    queryKey: ['vehicle-models'],
    queryFn: () => unwrap<VehicleModel[]>(api.get('/vehicles/models')),
  })
  const locationsQuery = useQuery({
    queryKey: ['vehicle-locations'],
    queryFn: () => unwrap<StockyardLocation[]>(api.get('/vehicles/locations')),
  })
  const statusOptionsQuery = useQuery({
    queryKey: ['vehicle-status-options'],
    queryFn: () => unwrap<VehicleStatusOption[]>(api.get('/vehicles/status-options')),
  })

  const params = {
    search: search || undefined,
    modelId: modelId || undefined,
    vehicleClass: vehicleClass || undefined,
    status: status || undefined,
    locationId: locationId || undefined,
    from: from || undefined,
    to: to || undefined,
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports', 'vehicle-stock', params],
    queryFn: () => unwrap<StockRow[]>(api.get('/reports/vehicle-stock', { params })),
  })

  async function handleExport(format: 'csv' | 'xlsx') {
    setExportError(null)
    setExporting(true)
    try {
      await downloadReport('/reports/vehicle-stock', params, format)
    } catch (err) {
      setExportError((err as ApiRequestError).message ?? 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  const models = modelsQuery.data ?? []
  const locations = locationsQuery.data ?? []
  const statusOptions = statusOptionsQuery.data ?? []

  return (
    <div>
      <PageHeader
        title="Vehicle Stock Report"
        subtitle="Current vehicle inventory with age, location and status."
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
        <div className="min-w-[200px] flex-1">
          <Field label="Search">
            <input
              className="input"
              placeholder="VIN, chassis number, model…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </Field>
        </div>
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
          <Field label="Status">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((s) => (
                <option key={s.id} value={s.code}>
                  {s.label}
                </option>
              ))}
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
        <div className="min-w-[140px]">
          <Field label="Received from">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
        <div className="min-w-[140px]">
          <Field label="Received to">
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
      </div>

      {exportError && <div className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{exportError}</div>}

      {isLoading && <LoadingState label="Loading report…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}
      {data && data.length === 0 && <EmptyState label="No vehicles match these filters." />}

      {data && data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>VIN</th>
                <th>Chassis Number</th>
                <th>Model</th>
                <th>Variant</th>
                <th>CV/PV</th>
                <th>Date Received</th>
                <th>Age (days)</th>
                <th>Location</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.vin}>
                  <td className="font-medium text-slate-900">{row.vin}</td>
                  <td>{row.chassisNumber}</td>
                  <td>{row.model}</td>
                  <td>{row.variant ?? '—'}</td>
                  <td>{row.vehicleClass}</td>
                  <td>{row.dateReceived ?? '—'}</td>
                  <td>{row.ageInDays ?? '—'}</td>
                  <td>{row.location ?? '—'}</td>
                  <td>{row.status.replace(/_/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-400">{data.length} vehicles</div>
        </div>
      )}
    </div>
  )
}
