import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../lib/api'
import { PageHeader, StatCard, LoadingState, EmptyState, ErrorState } from '../components/ui/Common'
import { StatusBadge } from '../components/ui/Badge'

interface DashboardData {
  vehicles: {
    physical: number
    cdms: number
    variance: number
    pendingVerification: number
  }
  parts: {
    totalUnits: number
    receivedLast30Days: number
    retailedIssuedLast30Days: number
    variance: number
    lowStockCount: number
  }
  alerts: {
    vehicleMismatches: number
    partsMismatches: number
    unverifiedVehicles: number
    lowStockParts: number
    ageingVehicles: number
  }
  recentReconciliation: Array<{
    vin: string
    model: string
    cdmsStatus: string | null
    physicalStatus: string
    result: string
    varianceReason: string | null
  }>
}

function AlertRow({
  label,
  count,
  to,
}: {
  label: string
  count: number
  to: string
}) {
  const isAlert = count > 0
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-sm text-slate-700">{label}</span>
      <div className="flex items-center gap-3">
        <span
          className={
            isAlert
              ? 'badge badge-red font-semibold'
              : 'badge badge-green font-semibold'
          }
        >
          {count}
        </span>
        <Link to={to} className="text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline">
          View →
        </Link>
      </div>
    </li>
  )
}

export function Dashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => unwrap<DashboardData>(api.get('/dashboard')),
  })

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Live snapshot of vehicle and spare parts inventory across physical stock, CDMS and reconciliation."
      />

      {isLoading && <LoadingState label="Loading dashboard…" />}
      {error && <ErrorState message={(error as ApiRequestError).message} />}

      {data && (
        <div className="space-y-6">
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Vehicles</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCard label="Physical Vehicles" value={data.vehicles.physical} />
              <StatCard label="CDMS Vehicles" value={data.vehicles.cdms} />
              <StatCard
                label="Vehicle Variance"
                value={data.vehicles.variance}
                tone={data.vehicles.variance === 0 ? 'good' : 'bad'}
              />
              <StatCard
                label="Pending Verification"
                value={data.vehicles.pendingVerification}
                tone={data.vehicles.pendingVerification > 0 ? 'warn' : 'good'}
              />
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Spare Parts</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <StatCard label="Total Parts Units" value={data.parts.totalUnits} />
              <StatCard label="Received (30d)" value={data.parts.receivedLast30Days} tone="good" />
              <StatCard label="Retailed / Issued (30d)" value={data.parts.retailedIssuedLast30Days} />
              <StatCard
                label="Parts Variance"
                value={data.parts.variance}
                tone={data.parts.variance === 0 ? 'good' : 'bad'}
              />
              <StatCard
                label="Low Stock Items"
                value={data.parts.lowStockCount}
                tone={data.parts.lowStockCount > 0 ? 'bad' : 'good'}
              />
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="card p-4 lg:col-span-1">
              <h2 className="mb-1 text-sm font-semibold text-slate-900">Alerts</h2>
              <ul className="divide-y divide-slate-100">
                <AlertRow
                  label="Vehicle mismatches"
                  count={data.alerts.vehicleMismatches}
                  to="/reconciliation/exceptions?entityType=VEHICLE"
                />
                <AlertRow
                  label="Parts mismatches"
                  count={data.alerts.partsMismatches}
                  to="/reconciliation/exceptions?entityType=PART"
                />
                <AlertRow
                  label="Unverified vehicles"
                  count={data.alerts.unverifiedVehicles}
                  to="/vehicles/verification"
                />
                <AlertRow label="Low stock parts" count={data.alerts.lowStockParts} to="/reports/low-stock" />
                <AlertRow
                  label="Ageing vehicles (180+ days)"
                  count={data.alerts.ageingVehicles}
                  to="/reports/vehicle-ageing"
                />
              </ul>
            </section>

            <section className="card p-4 lg:col-span-2">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Reconciliation Variances</h2>
              {data.recentReconciliation.length === 0 ? (
                <EmptyState label="No outstanding vehicle reconciliation variances." />
              ) : (
                <div className="overflow-x-auto">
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
                      {data.recentReconciliation.map((row) => (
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
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
