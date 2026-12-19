import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, StatCard, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

type LocationType = 'STOCKYARD' | 'ZONE' | 'ROW' | 'SLOT'

interface LocationLite {
  id: string
  type: LocationType
  code: string
  name: string | null
  parentId: string | null
}

interface VerificationSession {
  id: string
  scopeLocationId: string | null
  startedAt: string
  completedAt: string | null
  status: 'IN_PROGRESS' | 'COMPLETED'
  expectedCount: number
  verifiedCount: number
  missingCount: number
  unexpectedCount: number
  pendingCount: number
  scopeLocation: LocationLite | null
  startedBy: { name: string }
}

interface VehicleLite {
  id: string
  vin: string
  chassisNumber: string
  model: { name: string; variant: string | null }
  location: LocationLite | null
}

interface VerificationItem {
  id: string
  vehicleId: string | null
  scannedVin: string
  outcome: string
  verifiedAt: string
  notes: string | null
  vehicle: VehicleLite | null
  location: LocationLite | null
  verifiedBy: { name: string }
}

interface SessionDetail extends VerificationSession {
  items: VerificationItem[]
  pendingVehicles: VehicleLite[]
}

interface ReconciliationSummary {
  totalChecked: number
  matchCount: number
  exceptionCount: number
  opened: number
  autoResolved: number
}

const OUTCOME_OPTIONS = ['FOUND', 'FOUND_WRONG_LOCATION', 'DAMAGED', 'ON_HOLD'] as const

function pathFor(locations: LocationLite[] | undefined, id: string | null): string {
  if (!locations || !id) return '—'
  const byId = new Map(locations.map((l) => [l.id, l]))
  const parts: string[] = []
  let cur = byId.get(id) ?? null
  while (cur) {
    parts.unshift(cur.code)
    cur = cur.parentId ? (byId.get(cur.parentId) ?? null) : null
  }
  return parts.length ? parts.join(' › ') : '—'
}

export function Verification() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeSessionId = searchParams.get('session')

  const [showStart, setShowStart] = useState(false)
  const [scopeLocationId, setScopeLocationId] = useState('')

  const { data: sessions, isLoading, error } = useQuery({
    queryKey: ['verification-sessions'],
    queryFn: () => unwrap<VerificationSession[]>(api.get('/vehicles/verification-sessions')),
    enabled: !activeSessionId,
  })

  const { data: allLocations } = useQuery({
    queryKey: ['vehicle-locations', 'all'],
    queryFn: () => unwrap<LocationLite[]>(api.get('/vehicles/locations')),
  })

  const startMutation = useMutation({
    mutationFn: (input: { scopeLocationId?: string }) =>
      unwrap<VerificationSession>(api.post('/vehicles/verification-sessions', input)),
    onSuccess: (session) => {
      qc.invalidateQueries({ queryKey: ['verification-sessions'] })
      setShowStart(false)
      setScopeLocationId('')
      const next = new URLSearchParams(searchParams)
      next.set('session', session.id)
      setSearchParams(next)
    },
  })

  function openSession(id: string) {
    const next = new URLSearchParams(searchParams)
    next.set('session', id)
    setSearchParams(next)
  }

  function exitSession() {
    const next = new URLSearchParams(searchParams)
    next.delete('session')
    setSearchParams(next)
  }

  if (activeSessionId) {
    return <ActiveSession sessionId={activeSessionId} onExit={exitSession} />
  }

  return (
    <div>
      <PageHeader
        title="Physical Verification"
        subtitle="Scan vehicles against expected stock to reconcile the physical yard with CDMS."
        actions={
          hasPermission('vehicles:verify') ? (
            <button className="btn btn-primary" onClick={() => setShowStart(true)}>
              Start Session
            </button>
          ) : undefined
        }
      />

      {isLoading ? (
        <LoadingState label="Loading verification sessions…" />
      ) : error ? (
        <ErrorState message={(error as ApiRequestError).message} />
      ) : !sessions || sessions.length === 0 ? (
        <EmptyState label="No verification sessions have been run yet." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Scope</th>
                  <th>Status</th>
                  <th>Expected</th>
                  <th>Verified</th>
                  <th>Missing</th>
                  <th>Unexpected</th>
                  <th>Pending</th>
                  <th>Started By</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id} className="cursor-pointer" onClick={() => openSession(s.id)}>
                    <td>{new Date(s.startedAt).toLocaleString()}</td>
                    <td>{s.scopeLocation ? pathFor(allLocations, s.scopeLocation.id) : 'Entire dealership'}</td>
                    <td>
                      <StatusBadge status={s.status} />
                    </td>
                    <td>{s.expectedCount}</td>
                    <td>{s.verifiedCount}</td>
                    <td>{s.missingCount}</td>
                    <td>{s.unexpectedCount}</td>
                    <td>{s.pendingCount}</td>
                    <td>{s.startedBy.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showStart && (
        <Modal title="Start Verification Session" onClose={() => setShowStart(false)}>
          <div className="space-y-3">
            <Field label="Scope (optional)">
              <select className="input" value={scopeLocationId} onChange={(e) => setScopeLocationId(e.target.value)}>
                <option value="">Entire dealership</option>
                {allLocations?.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {pathFor(allLocations, loc.id)}
                  </option>
                ))}
              </select>
            </Field>

            {startMutation.isError && (
              <div className="text-sm text-rose-600">{(startMutation.error as ApiRequestError).message}</div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button className="btn btn-secondary" onClick={() => setShowStart(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={startMutation.isPending}
                onClick={() => startMutation.mutate({ scopeLocationId: scopeLocationId || undefined })}
              >
                {startMutation.isPending ? 'Starting…' : 'Start Session'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function ActiveSession({ sessionId, onExit }: { sessionId: string; onExit: () => void }) {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()
  const vinRef = useRef<HTMLInputElement>(null)

  const [vin, setVin] = useState('')
  const [outcome, setOutcome] = useState<(typeof OUTCOME_OPTIONS)[number]>('FOUND')
  const [locationId, setLocationId] = useState('')
  const [notes, setNotes] = useState('')
  const [completionSummary, setCompletionSummary] = useState<ReconciliationSummary | null>(null)

  const { data: session, isLoading, error } = useQuery({
    queryKey: ['verification-session', sessionId],
    queryFn: () => unwrap<SessionDetail>(api.get(`/vehicles/verification-sessions/${sessionId}`)),
  })

  const { data: slotLocations } = useQuery({
    queryKey: ['vehicle-locations', 'SLOT'],
    queryFn: () => unwrap<LocationLite[]>(api.get('/vehicles/locations', { params: { type: 'SLOT' } })),
  })

  const canVerify = hasPermission('vehicles:verify')

  const scanMutation = useMutation({
    mutationFn: () =>
      unwrap(
        api.post(`/vehicles/verification-sessions/${sessionId}/scan`, {
          vin: vin.trim(),
          outcome,
          locationId: locationId || undefined,
          notes: notes || undefined,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['verification-session', sessionId] })
      qc.invalidateQueries({ queryKey: ['verification-sessions'] })
      setVin('')
      vinRef.current?.focus()
    },
  })

  const completeMutation = useMutation({
    mutationFn: () =>
      unwrap<{ session: VerificationSession; reconciliation: ReconciliationSummary }>(
        api.post(`/vehicles/verification-sessions/${sessionId}/complete`),
      ),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['verification-session', sessionId] })
      qc.invalidateQueries({ queryKey: ['verification-sessions'] })
      setCompletionSummary(result.reconciliation)
    },
  })

  function submitScan() {
    if (!vin.trim() || scanMutation.isPending || session?.status !== 'IN_PROGRESS') return
    scanMutation.mutate()
  }

  const scopeLabel = useMemo(() => {
    if (!session) return ''
    return session.scopeLocation ? session.scopeLocation.code : 'Entire dealership'
  }, [session])

  if (isLoading) return <LoadingState label="Loading session…" />
  if (error) return <ErrorState message={(error as ApiRequestError).message} />
  if (!session) return <ErrorState message="Verification session not found." />

  return (
    <div>
      <PageHeader
        title={`Verification Session — ${scopeLabel}`}
        subtitle={`Started ${new Date(session.startedAt).toLocaleString()} by ${session.startedBy.name}`}
        actions={
          <div className="flex items-center gap-2">
            <button className="btn btn-secondary" onClick={onExit}>
              Back to sessions
            </button>
            {canVerify && session.status === 'IN_PROGRESS' && (
              <button className="btn btn-primary" disabled={completeMutation.isPending} onClick={() => completeMutation.mutate()}>
                {completeMutation.isPending ? 'Completing…' : 'Complete Session'}
              </button>
            )}
          </div>
        }
      />

      <div className="mb-4 flex items-center gap-2">
        <StatusBadge status={session.status} />
      </div>

      {completionSummary && (
        <div className="card mb-4 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          Session completed and reconciliation refreshed — {completionSummary.matchCount} matched,{' '}
          {completionSummary.exceptionCount} exceptions ({completionSummary.opened} newly opened,{' '}
          {completionSummary.autoResolved} auto-resolved) out of {completionSummary.totalChecked} vehicles checked.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard label="Expected" value={session.expectedCount} />
        <StatCard label="Verified" value={session.verifiedCount} tone="good" />
        <StatCard label="Missing" value={session.missingCount} tone={session.missingCount > 0 ? 'bad' : 'default'} />
        <StatCard label="Unexpected" value={session.unexpectedCount} tone={session.unexpectedCount > 0 ? 'warn' : 'default'} />
        <StatCard label="Pending" value={session.pendingCount} tone={session.pendingCount > 0 ? 'warn' : 'default'} />
      </div>

      {canVerify && session.status === 'IN_PROGRESS' && (
        <div className="card mb-4 p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Scan Vehicle</h2>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              submitScan()
            }}
          >
            <div className="min-w-[200px] flex-1">
              <Field label="VIN">
                <input
                  ref={vinRef}
                  className="input"
                  autoFocus
                  value={vin}
                  onChange={(e) => setVin(e.target.value)}
                  placeholder="Scan or type VIN, then press Enter"
                />
              </Field>
            </div>
            <div className="w-52">
              <Field label="Outcome">
                <select
                  className="input"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as (typeof OUTCOME_OPTIONS)[number])}
                >
                  {OUTCOME_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="w-44">
              <Field label="Location (optional)">
                <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">Unchanged</option>
                  {slotLocations?.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.code}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="min-w-[160px] flex-1">
              <Field label="Notes (optional)">
                <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>
            <button type="submit" className="btn btn-primary" disabled={!vin.trim() || scanMutation.isPending}>
              {scanMutation.isPending ? 'Scanning…' : 'Scan'}
            </button>
          </form>
          {scanMutation.isError && (
            <div className="mt-2 text-sm text-rose-600">{(scanMutation.error as ApiRequestError).message}</div>
          )}
          {scanMutation.isSuccess && <div className="mt-2 text-sm text-emerald-600">Scan recorded.</div>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <h2 className="text-sm font-semibold text-slate-700">Scanned Items ({session.items.length})</h2>
          </div>
          {session.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">Nothing scanned yet.</div>
          ) : (
            <div className="max-h-96 overflow-y-auto overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>VIN</th>
                    <th>Outcome</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {session.items.map((item) => (
                    <tr key={item.id}>
                      <td>{new Date(item.verifiedAt).toLocaleTimeString()}</td>
                      <td>{item.scannedVin}</td>
                      <td>
                        <StatusBadge status={item.outcome} />
                      </td>
                      <td>{item.verifiedBy.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <h2 className="text-sm font-semibold text-slate-700">Pending Vehicles ({session.pendingVehicles.length})</h2>
          </div>
          {session.pendingVehicles.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">Nothing outstanding.</div>
          ) : (
            <div className="max-h-96 overflow-y-auto overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>VIN</th>
                    <th>Model</th>
                    <th>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {session.pendingVehicles.map((v) => (
                    <tr key={v.id}>
                      <td>{v.vin}</td>
                      <td>
                        {v.model.name}
                        {v.model.variant ? ` (${v.model.variant})` : ''}
                      </td>
                      <td>{v.location?.code ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
