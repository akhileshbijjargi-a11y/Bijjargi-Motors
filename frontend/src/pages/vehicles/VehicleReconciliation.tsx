import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

type VehicleClass = 'CV' | 'PV'
type ReconciliationResult = 'MATCH' | 'INVESTIGATE' | 'UNEXPECTED' | 'STATUS_MISMATCH' | 'UNVERIFIED'

interface VehicleModelOption {
  id: string
  name: string
  variant: string | null
}

interface StatusOption {
  id: string
  code: string
  label: string
}

interface ReconciliationRow {
  id: string
  vin: string
  chassisNumber: string
  vehicleClass: VehicleClass
  status: string
  cdmsStatus: string | null
  physicalStatus: string
  lastVerifiedDate: string | null
  model: { name: string; variant: string | null }
  reconciliation: { result: ReconciliationResult; varianceReason: string | null }
}

interface RunSummary {
  totalChecked: number
  matchCount: number
  exceptionCount: number
  opened: number
  autoResolved: number
}

const PAGE_SIZE = 20
const RESULT_OPTIONS: ReconciliationResult[] = ['MATCH', 'INVESTIGATE', 'UNEXPECTED', 'STATUS_MISMATCH', 'UNVERIFIED']

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

export function VehicleReconciliation() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [modelId, setModelId] = useState('')
  const [vehicleClass, setVehicleClass] = useState('')
  const [status, setStatus] = useState('')
  const [result, setResult] = useState('')
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 350)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [search, modelId, vehicleClass, status, result])

  const { data: models } = useQuery({
    queryKey: ['vehicle-models'],
    queryFn: () => unwrap<VehicleModelOption[]>(api.get('/vehicles/models')),
  })

  const { data: statusOptions } = useQuery({
    queryKey: ['vehicle-status-options'],
    queryFn: () => unwrap<StatusOption[]>(api.get('/vehicles/status-options')),
  })

  const { data, isLoading, error } = useQuery({
    queryKey: ['vehicle-reconciliation', page, search, modelId, vehicleClass, status, result],
    queryFn: () =>
      unwrap<Paginated<ReconciliationRow>>(
        api.get('/reconciliation/vehicles', {
          params: {
            page,
            pageSize: PAGE_SIZE,
            search: search || undefined,
            modelId: modelId || undefined,
            vehicleClass: vehicleClass || undefined,
            status: status || undefined,
            result: result || undefined,
          },
        }),
      ),
  })

  const runMutation = useMutation({
    mutationFn: () => unwrap<RunSummary>(api.post('/reconciliation/vehicles/run')),
    onSuccess: (summary) => {
      setRunSummary(summary)
      qc.invalidateQueries({ queryKey: ['vehicle-reconciliation'] })
    },
  })

  return (
    <div>
      <PageHeader
        title="Vehicle Reconciliation"
        subtitle="Compares CDMS status against physical verification results for every vehicle."
        actions={
          hasPermission('vehicle_reconciliation:write') ? (
            <button className="btn btn-primary" disabled={runMutation.isPending} onClick={() => runMutation.mutate()}>
              {runMutation.isPending ? 'Running…' : 'Run Reconciliation'}
            </button>
          ) : undefined
        }
      />

      {runMutation.isError && (
        <div className="card mb-4 border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {(runMutation.error as ApiRequestError).message}
        </div>
      )}
      {runSummary && (
        <div className="card mb-4 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          Reconciliation run complete — {runSummary.matchCount} matched, {runSummary.exceptionCount} exceptions (
          {runSummary.opened} newly opened, {runSummary.autoResolved} auto-resolved) out of {runSummary.totalChecked} vehicles
          checked.
        </div>
      )}

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[200px] flex-1">
          <Field label="Search">
            <input
              className="input"
              placeholder="VIN or chassis no."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </Field>
        </div>
        <div className="w-48">
          <Field label="Model">
            <select className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">All models</option>
              {models?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.variant ? ` (${m.variant})` : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="w-32">
          <Field label="Class">
            <select className="input" value={vehicleClass} onChange={(e) => setVehicleClass(e.target.value)}>
              <option value="">All</option>
              <option value="CV">CV</option>
              <option value="PV">PV</option>
            </select>
          </Field>
        </div>
        <div className="w-44">
          <Field label="Status">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {statusOptions?.map((s) => (
                <option key={s.id} value={s.code}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="w-48">
          <Field label="Result">
            <select className="input" value={result} onChange={(e) => setResult(e.target.value)}>
              <option value="">All results</option>
              {RESULT_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {isLoading ? (
        <LoadingState label="Loading reconciliation…" />
      ) : error ? (
        <ErrorState message={(error as ApiRequestError).message} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState label="No vehicles match these filters." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>VIN</th>
                  <th>Model</th>
                  <th>Class</th>
                  <th>CDMS Status</th>
                  <th>Physical Status</th>
                  <th>Result</th>
                  <th>Variance Reason</th>
                  <th>Last Verified</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.id}>
                    <td className="font-medium text-slate-900">{v.vin}</td>
                    <td>
                      {v.model.name}
                      {v.model.variant ? ` (${v.model.variant})` : ''}
                    </td>
                    <td>{v.vehicleClass}</td>
                    <td>{v.cdmsStatus ?? '—'}</td>
                    <td>
                      <StatusBadge status={v.physicalStatus} />
                    </td>
                    <td>
                      <StatusBadge status={v.reconciliation.result} />
                    </td>
                    <td>{v.reconciliation.varianceReason ?? '—'}</td>
                    <td>{formatDate(v.lastVerifiedDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}
    </div>
  )
}
