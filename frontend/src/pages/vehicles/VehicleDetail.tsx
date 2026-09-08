import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, ErrorState, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface LocationNode {
  id: string
  type: 'STOCKYARD' | 'ZONE' | 'ROW' | 'SLOT'
  code: string
  name: string | null
  parentId: string | null
}

interface LocationWithAncestors extends LocationNode {
  parent: LocationWithAncestors | null
}

interface VehicleModel {
  id: string
  name: string
  variant: string | null
  vehicleClass: 'CV' | 'PV'
  fuelType: string | null
}

interface Movement {
  id: string
  movedAt: string
  reason: string | null
  remarks: string | null
  fromLocation: LocationNode | null
  toLocation: LocationNode | null
  user: { name: string }
}

interface VerificationItem {
  id: string
  scannedVin: string
  outcome: string
  verifiedAt: string
  notes: string | null
  verifiedBy: { name: string }
}

interface VehicleReconciliation {
  result: 'MATCH' | 'INVESTIGATE' | 'UNEXPECTED' | 'STATUS_MISMATCH' | 'UNVERIFIED'
  varianceReason: string | null
}

interface VehicleDetailData {
  id: string
  vin: string
  chassisNumber: string
  engineNumber: string | null
  registrationNumber: string | null
  variant: string | null
  vehicleClass: 'CV' | 'PV'
  fuelType: string | null
  transmission: string | null
  colour: string | null
  dateReceived: string | null
  source: string | null
  invoiceNumber: string | null
  invoiceDate: string | null
  status: string
  bookingStatus: string | null
  deliveryStatus: string | null
  cdmsVehicleId: string | null
  cdmsStatus: string | null
  cdmsLastUpdated: string | null
  cdmsMatchStatus: 'MATCHED' | 'UNMATCHED' | 'PENDING'
  lastVerifiedDate: string | null
  physicalStatus: string
  verificationNotes: string | null
  model: VehicleModel
  location: LocationWithAncestors | null
  movements: Movement[]
  verificationItems: VerificationItem[]
  ageInDays: number | null
  ageingBucket: string | null
  reconciliation: VehicleReconciliation
}

interface StatusOption {
  id: string
  code: string
  label: string
}

interface EditForm {
  status: string
  bookingStatus: string
  deliveryStatus: string
  registrationNumber: string
}

function locationPath(loc: LocationWithAncestors | null): string {
  if (!loc) return '—'
  const parts: string[] = []
  let cur: LocationWithAncestors | null = loc
  while (cur) {
    parts.unshift(cur.code)
    cur = cur.parent
  }
  return parts.join(' › ')
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleDateString()
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

export function VehicleDetail() {
  const { id } = useParams<{ id: string }>()
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState<EditForm>({
    status: '',
    bookingStatus: '',
    deliveryStatus: '',
    registrationNumber: '',
  })
  const [showMove, setShowMove] = useState(false)
  const [moveLocationId, setMoveLocationId] = useState('')
  const [moveReason, setMoveReason] = useState('')

  const { data: vehicle, isLoading, error } = useQuery({
    queryKey: ['vehicle', id],
    queryFn: () => unwrap<VehicleDetailData>(api.get(`/vehicles/${id}`)),
    enabled: !!id,
  })

  const { data: statusOptions } = useQuery({
    queryKey: ['vehicle-status-options'],
    queryFn: () => unwrap<StatusOption[]>(api.get('/vehicles/status-options')),
  })

  const { data: slotLocations } = useQuery({
    queryKey: ['vehicle-locations', 'SLOT'],
    queryFn: () => unwrap<LocationNode[]>(api.get('/vehicles/locations', { params: { type: 'SLOT' } })),
    enabled: showMove,
  })

  useEffect(() => {
    if (vehicle) {
      setEditForm({
        status: vehicle.status,
        bookingStatus: vehicle.bookingStatus ?? '',
        deliveryStatus: vehicle.deliveryStatus ?? '',
        registrationNumber: vehicle.registrationNumber ?? '',
      })
    }
  }, [vehicle])

  const updateMutation = useMutation({
    mutationFn: (input: Partial<EditForm>) => unwrap(api.patch(`/vehicles/${id}`, input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vehicle', id] })
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      setEditing(false)
    },
  })

  const moveMutation = useMutation({
    mutationFn: (input: { toLocationId: string; reason?: string }) =>
      unwrap(api.post(`/vehicles/${id}/movements`, input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vehicle', id] })
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      setShowMove(false)
      setMoveLocationId('')
      setMoveReason('')
    },
  })

  if (isLoading) return <LoadingState label="Loading vehicle…" />
  if (error) return <ErrorState message={(error as ApiRequestError).message} />
  if (!vehicle) return <ErrorState message="Vehicle not found." />

  return (
    <div>
      <PageHeader
        title={vehicle.vin}
        subtitle={`${vehicle.model.name}${vehicle.model.variant ? ` (${vehicle.model.variant})` : ''} · Chassis ${vehicle.chassisNumber}`}
        actions={
          <div className="flex items-center gap-2">
            <button className="btn btn-secondary" onClick={() => navigate('/vehicles')}>
              Back to list
            </button>
            {hasPermission('vehicles:move') && (
              <button className="btn btn-secondary" onClick={() => setShowMove(true)}>
                Move
              </button>
            )}
            {hasPermission('vehicles:write') && !editing && (
              <button className="btn btn-primary" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <StatusBadge status={vehicle.status} />
        <StatusBadge status={vehicle.reconciliation.result} />
        <StatusBadge status={vehicle.physicalStatus} />
        <StatusBadge status={vehicle.cdmsMatchStatus} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Identification</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <DL label="VIN" value={vehicle.vin} />
            <DL label="Chassis Number" value={vehicle.chassisNumber} />
            <DL label="Engine Number" value={vehicle.engineNumber ?? '—'} />
            <DL label="Registration Number" value={vehicle.registrationNumber ?? '—'} />
            <DL label="Model" value={`${vehicle.model.name}${vehicle.model.variant ? ` (${vehicle.model.variant})` : ''}`} />
            <DL label="Class" value={vehicle.vehicleClass} />
            <DL label="Variant" value={vehicle.variant ?? '—'} />
            <DL label="Colour" value={vehicle.colour ?? '—'} />
            <DL label="Fuel Type" value={vehicle.fuelType ?? '—'} />
            <DL label="Transmission" value={vehicle.transmission ?? '—'} />
          </dl>

          <h2 className="mb-3 mt-5 text-sm font-semibold text-slate-700">Inventory</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <DL label="Date Received" value={formatDate(vehicle.dateReceived)} />
            <DL label="Age" value={vehicle.ageInDays !== null ? `${vehicle.ageInDays} days (${vehicle.ageingBucket})` : '—'} />
            <DL label="Source" value={vehicle.source ?? '—'} />
            <DL label="Invoice Number" value={vehicle.invoiceNumber ?? '—'} />
            <DL label="Invoice Date" value={formatDate(vehicle.invoiceDate)} />
            <DL label="Location" value={locationPath(vehicle.location)} />
            <DL label="Booking Status" value={vehicle.bookingStatus ?? '—'} />
            <DL label="Delivery Status" value={vehicle.deliveryStatus ?? '—'} />
          </dl>

          <h2 className="mb-3 mt-5 text-sm font-semibold text-slate-700">CDMS</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <DL label="CDMS Vehicle ID" value={vehicle.cdmsVehicleId ?? '—'} />
            <DL label="CDMS Status" value={vehicle.cdmsStatus ?? '—'} />
            <DL label="CDMS Match Status" value={vehicle.cdmsMatchStatus} />
            <DL label="CDMS Last Updated" value={formatDateTime(vehicle.cdmsLastUpdated)} />
          </dl>

          <h2 className="mb-3 mt-5 text-sm font-semibold text-slate-700">Physical Verification</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <DL label="Physical Status" value={vehicle.physicalStatus} />
            <DL label="Last Verified" value={formatDateTime(vehicle.lastVerifiedDate)} />
            <DL label="Verification Notes" value={vehicle.verificationNotes ?? '—'} />
            <DL label="Reconciliation" value={vehicle.reconciliation.result} />
            <DL label="Variance Reason" value={vehicle.reconciliation.varianceReason ?? '—'} />
          </dl>
        </div>

        <div className="card p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Editable Fields</h2>
          {!hasPermission('vehicles:write') ? (
            <p className="text-sm text-slate-400">You don't have permission to edit this vehicle.</p>
          ) : editing ? (
            <div className="space-y-3">
              <Field label="Status">
                <select
                  className="input"
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                >
                  {statusOptions?.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Booking Status">
                <input
                  className="input"
                  value={editForm.bookingStatus}
                  onChange={(e) => setEditForm({ ...editForm, bookingStatus: e.target.value })}
                />
              </Field>
              <Field label="Delivery Status">
                <input
                  className="input"
                  value={editForm.deliveryStatus}
                  onChange={(e) => setEditForm({ ...editForm, deliveryStatus: e.target.value })}
                />
              </Field>
              <Field label="Registration Number">
                <input
                  className="input"
                  value={editForm.registrationNumber}
                  onChange={(e) => setEditForm({ ...editForm, registrationNumber: e.target.value })}
                />
              </Field>

              {updateMutation.isError && (
                <div className="text-sm text-rose-600">{(updateMutation.error as ApiRequestError).message}</div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button className="btn btn-secondary" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      status: editForm.status,
                      bookingStatus: editForm.bookingStatus || undefined,
                      deliveryStatus: editForm.deliveryStatus || undefined,
                      registrationNumber: editForm.registrationNumber || undefined,
                    } as never)
                  }
                >
                  {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Click Edit above to change status, booking/delivery status, or registration number.</p>
          )}
        </div>
      </div>

      <div className="mt-6 card overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <h2 className="text-sm font-semibold text-slate-700">Movement History</h2>
        </div>
        {vehicle.movements.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400">No movements recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Moved At</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Moved By</th>
                  <th>Reason</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {vehicle.movements.map((m) => (
                  <tr key={m.id}>
                    <td>{formatDateTime(m.movedAt)}</td>
                    <td>{m.fromLocation?.code ?? '—'}</td>
                    <td>{m.toLocation?.code ?? '—'}</td>
                    <td>{m.user.name}</td>
                    <td>{m.reason ?? '—'}</td>
                    <td>{m.remarks ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-6 card overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <h2 className="text-sm font-semibold text-slate-700">Verification History</h2>
        </div>
        {vehicle.verificationItems.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400">No verification scans recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Verified At</th>
                  <th>Scanned VIN</th>
                  <th>Outcome</th>
                  <th>Verified By</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {vehicle.verificationItems.map((item) => (
                  <tr key={item.id}>
                    <td>{formatDateTime(item.verifiedAt)}</td>
                    <td>{item.scannedVin}</td>
                    <td>
                      <StatusBadge status={item.outcome} />
                    </td>
                    <td>{item.verifiedBy.name}</td>
                    <td>{item.notes ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showMove && (
        <Modal title="Move Vehicle" onClose={() => setShowMove(false)}>
          <div className="space-y-3">
            <Field label="Destination Slot">
              <select className="input" value={moveLocationId} onChange={(e) => setMoveLocationId(e.target.value)}>
                <option value="">Select a slot</option>
                {slotLocations?.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reason">
              <input className="input" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} />
            </Field>

            {moveMutation.isError && (
              <div className="text-sm text-rose-600">{(moveMutation.error as ApiRequestError).message}</div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button className="btn btn-secondary" onClick={() => setShowMove(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!moveLocationId || moveMutation.isPending}
                onClick={() => moveMutation.mutate({ toLocationId: moveLocationId, reason: moveReason || undefined })}
              >
                {moveMutation.isPending ? 'Moving…' : 'Move Vehicle'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function DL({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value}</dd>
    </>
  )
}
