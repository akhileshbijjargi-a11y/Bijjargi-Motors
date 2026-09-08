import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

type VehicleClass = 'CV' | 'PV'

interface VehicleModelOption {
  id: string
  name: string
  variant: string | null
  vehicleClass: VehicleClass
}

interface StatusOption {
  id: string
  code: string
  label: string
}

interface VehicleReconciliation {
  result: 'MATCH' | 'INVESTIGATE' | 'UNEXPECTED' | 'STATUS_MISMATCH' | 'UNVERIFIED'
  varianceReason: string | null
}

interface VehicleRow {
  id: string
  vin: string
  chassisNumber: string
  vehicleClass: VehicleClass
  status: string
  model: { id: string; name: string; variant: string | null }
  location: { id: string; code: string } | null
  ageInDays: number | null
  ageingBucket: string | null
  reconciliation: VehicleReconciliation
}

interface CreateVehicleInput {
  vin: string
  chassisNumber: string
  modelId: string
  vehicleClass: VehicleClass
  variant?: string
  colour?: string
  fuelType?: string
  transmission?: string
  dateReceived?: string
  source?: string
  invoiceNumber?: string
  invoiceDate?: string
  status: string
}

const PAGE_SIZE = 20

const emptyCreateForm: CreateVehicleInput = {
  vin: '',
  chassisNumber: '',
  modelId: '',
  vehicleClass: 'PV',
  variant: '',
  colour: '',
  fuelType: '',
  transmission: '',
  dateReceived: '',
  source: '',
  invoiceNumber: '',
  invoiceDate: '',
  status: 'IN_STOCK',
}

export function VehicleList() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [modelId, setModelId] = useState('')
  const [vehicleClass, setVehicleClass] = useState('')
  const [status, setStatus] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState<CreateVehicleInput>(emptyCreateForm)

  // Debounce the free-text search so we don't re-fetch on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 350)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [search, modelId, vehicleClass, status])

  const { data: models } = useQuery({
    queryKey: ['vehicle-models'],
    queryFn: () => unwrap<VehicleModelOption[]>(api.get('/vehicles/models')),
  })

  const { data: statusOptions } = useQuery({
    queryKey: ['vehicle-status-options'],
    queryFn: () => unwrap<StatusOption[]>(api.get('/vehicles/status-options')),
  })

  const { data, isLoading, error } = useQuery({
    queryKey: ['vehicles', page, search, modelId, vehicleClass, status],
    queryFn: () =>
      unwrap<Paginated<VehicleRow>>(
        api.get('/vehicles', {
          params: {
            page,
            pageSize: PAGE_SIZE,
            search: search || undefined,
            modelId: modelId || undefined,
            vehicleClass: vehicleClass || undefined,
            status: status || undefined,
          },
        }),
      ),
  })

  const createMutation = useMutation({
    mutationFn: (input: CreateVehicleInput) =>
      unwrap(
        api.post('/vehicles', {
          ...input,
          variant: input.variant || undefined,
          colour: input.colour || undefined,
          fuelType: input.fuelType || undefined,
          transmission: input.transmission || undefined,
          dateReceived: input.dateReceived || undefined,
          source: input.source || undefined,
          invoiceNumber: input.invoiceNumber || undefined,
          invoiceDate: input.invoiceDate || undefined,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      setShowCreate(false)
      setForm(emptyCreateForm)
    },
  })

  function submitCreate() {
    createMutation.mutate(form)
  }

  return (
    <div>
      <PageHeader
        title="Vehicle Inventory"
        subtitle="Every vehicle received against a CDMS invoice, tracked through to delivery."
        actions={
          hasPermission('vehicles:write') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              New Vehicle
            </button>
          ) : undefined
        }
      />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[220px] flex-1">
          <Field label="Search">
            <input
              className="input"
              placeholder="VIN, chassis no., registration no."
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
      </div>

      {isLoading ? (
        <LoadingState label="Loading vehicles…" />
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
                  <th>Chassis No.</th>
                  <th>Model</th>
                  <th>Class</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>Age</th>
                  <th>Reconciliation</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.id} className="cursor-pointer" onClick={() => navigate(`/vehicles/${v.id}`)}>
                    <td className="font-medium text-slate-900">{v.vin}</td>
                    <td>{v.chassisNumber}</td>
                    <td>
                      {v.model.name}
                      {v.model.variant ? ` (${v.model.variant})` : ''}
                    </td>
                    <td>{v.vehicleClass}</td>
                    <td>
                      <StatusBadge status={v.status} />
                    </td>
                    <td>{v.location?.code ?? '—'}</td>
                    <td>{v.ageInDays !== null ? `${v.ageInDays}d (${v.ageingBucket})` : '—'}</td>
                    <td>
                      <StatusBadge status={v.reconciliation.result} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showCreate && (
        <Modal title="New Vehicle" onClose={() => setShowCreate(false)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="VIN">
              <input className="input" value={form.vin} onChange={(e) => setForm({ ...form, vin: e.target.value })} />
            </Field>
            <Field label="Chassis Number">
              <input
                className="input"
                value={form.chassisNumber}
                onChange={(e) => setForm({ ...form, chassisNumber: e.target.value })}
              />
            </Field>
            <Field label="Model">
              <select className="input" value={form.modelId} onChange={(e) => setForm({ ...form, modelId: e.target.value })}>
                <option value="">Select a model</option>
                {models?.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.variant ? ` (${m.variant})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vehicle Class">
              <select
                className="input"
                value={form.vehicleClass}
                onChange={(e) => setForm({ ...form, vehicleClass: e.target.value as VehicleClass })}
              >
                <option value="CV">CV</option>
                <option value="PV">PV</option>
              </select>
            </Field>
            <Field label="Variant">
              <input className="input" value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} />
            </Field>
            <Field label="Colour">
              <input className="input" value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} />
            </Field>
            <Field label="Fuel Type">
              <input className="input" value={form.fuelType} onChange={(e) => setForm({ ...form, fuelType: e.target.value })} />
            </Field>
            <Field label="Transmission">
              <input
                className="input"
                value={form.transmission}
                onChange={(e) => setForm({ ...form, transmission: e.target.value })}
              />
            </Field>
            <Field label="Date Received">
              <input
                type="date"
                className="input"
                value={form.dateReceived}
                onChange={(e) => setForm({ ...form, dateReceived: e.target.value })}
              />
            </Field>
            <Field label="Source">
              <input className="input" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
            </Field>
            <Field label="Invoice Number">
              <input
                className="input"
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
              />
            </Field>
            <Field label="Invoice Date">
              <input
                type="date"
                className="input"
                value={form.invoiceDate}
                onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
              />
            </Field>
            <Field label="Initial Status">
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {statusOptions?.map((s) => (
                  <option key={s.id} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {createMutation.isError && (
            <div className="mt-3 text-sm text-rose-600">{(createMutation.error as ApiRequestError).message}</div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!form.vin || !form.chassisNumber || !form.modelId || createMutation.isPending}
              onClick={submitCreate}
            >
              {createMutation.isPending ? 'Creating…' : 'Create Vehicle'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
