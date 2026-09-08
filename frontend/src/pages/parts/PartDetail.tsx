import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field } from '../../components/ui/Common'
import { Badge } from '../../components/ui/Badge'

interface PartCategory {
  id: string
  name: string
}

interface Part {
  id: string
  partNumber: string
  description: string
  categoryId: string | null
  vehicleApplicability: string | null
  unitOfMeasure: string
  tataMotorsPartNumber: string | null
  minimumStock: number
  maximumStock: number | null
  reorderLevel: number
  binLocation: string | null
  unitCost: string | number
  systemStock: number
  category: PartCategory | null
}

interface LedgerRow {
  id: string
  type: string
  quantityIn: number
  quantityOut: number
  balanceAfter: number
  referenceNumber: string | null
  occurredAt: string
  reason: string | null
  user: { name: string }
}

interface UpdatePartInput {
  description: string
  categoryId?: string
  vehicleApplicability?: string
  unitOfMeasure: string
  tataMotorsPartNumber?: string
  minimumStock: number
  maximumStock?: number
  reorderLevel: number
  binLocation?: string
  unitCost: number
}

function toEditForm(part: Part) {
  return {
    description: part.description,
    categoryId: part.categoryId ?? '',
    vehicleApplicability: part.vehicleApplicability ?? '',
    unitOfMeasure: part.unitOfMeasure,
    tataMotorsPartNumber: part.tataMotorsPartNumber ?? '',
    minimumStock: String(part.minimumStock),
    maximumStock: part.maximumStock != null ? String(part.maximumStock) : '',
    reorderLevel: String(part.reorderLevel),
    binLocation: part.binLocation ?? '',
    unitCost: String(part.unitCost),
  }
}

export function PartDetail() {
  const { id = '' } = useParams<{ id: string }>()
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [ledgerPage, setLedgerPage] = useState(1)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<ReturnType<typeof toEditForm> | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const partQuery = useQuery({
    queryKey: ['part', id],
    queryFn: () => unwrap<Part>(api.get(`/parts/${id}`)),
    enabled: !!id,
  })

  const categoriesQuery = useQuery({
    queryKey: ['part-categories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  const ledgerQuery = useQuery({
    queryKey: ['part-ledger', id, ledgerPage],
    queryFn: () => unwrap<Paginated<LedgerRow>>(api.get(`/parts/${id}/ledger`, { params: { page: ledgerPage } })),
    enabled: !!id,
  })

  useEffect(() => {
    if (partQuery.data) setForm(toEditForm(partQuery.data))
  }, [partQuery.data])

  const updateMutation = useMutation({
    mutationFn: (input: UpdatePartInput) => unwrap<Part>(api.patch(`/parts/${id}`, input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['part', id] })
      qc.invalidateQueries({ queryKey: ['parts'] })
      setEditing(false)
      setFormError(null)
    },
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  function submitUpdate() {
    if (!form) return
    setFormError(null)
    if (!form.description.trim()) {
      setFormError('Description is required.')
      return
    }
    updateMutation.mutate({
      description: form.description.trim(),
      categoryId: form.categoryId || undefined,
      vehicleApplicability: form.vehicleApplicability.trim() || undefined,
      unitOfMeasure: form.unitOfMeasure.trim() || 'NOS',
      tataMotorsPartNumber: form.tataMotorsPartNumber.trim() || undefined,
      minimumStock: Number(form.minimumStock) || 0,
      maximumStock: form.maximumStock ? Number(form.maximumStock) : undefined,
      reorderLevel: Number(form.reorderLevel) || 0,
      binLocation: form.binLocation.trim() || undefined,
      unitCost: Number(form.unitCost) || 0,
    })
  }

  if (partQuery.isLoading || !form) return <LoadingState label="Loading part…" />
  if (partQuery.error) return <ErrorState message={(partQuery.error as ApiRequestError).message} />
  const part = partQuery.data
  if (!part) return <EmptyState label="Part not found." />

  const categories = categoriesQuery.data ?? []
  const low = part.systemStock <= part.reorderLevel
  const ledger = ledgerQuery.data

  return (
    <div>
      <PageHeader
        title={part.partNumber}
        subtitle={part.description}
        actions={
          hasPermission('parts:write') && !editing ? (
            <button className="btn btn-secondary" onClick={() => setEditing(true)}>
              Edit
            </button>
          ) : undefined
        }
      />

      <div className="card mb-6 p-5">
        {formError && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}

        {!editing ? (
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <DetailField label="System Stock">
              <span className={low ? 'font-semibold text-rose-600' : 'font-semibold'}>{part.systemStock}</span>
              {low && <span className="badge badge-red ml-2">LOW</span>}
            </DetailField>
            <DetailField label="Category">{part.category?.name ?? '—'}</DetailField>
            <DetailField label="Unit of Measure">{part.unitOfMeasure}</DetailField>
            <DetailField label="Minimum Stock">{part.minimumStock}</DetailField>
            <DetailField label="Maximum Stock">{part.maximumStock ?? '—'}</DetailField>
            <DetailField label="Reorder Level">{part.reorderLevel}</DetailField>
            <DetailField label="Bin Location">{part.binLocation ?? '—'}</DetailField>
            <DetailField label="Unit Cost">
              ₹{Number(part.unitCost).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </DetailField>
            <DetailField label="Tata Motors Part No.">{part.tataMotorsPartNumber ?? '—'}</DetailField>
            <DetailField label="Vehicle Applicability">{part.vehicleApplicability ?? '—'}</DetailField>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Description">
                <input
                  className="input"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </Field>
              <Field label="Category">
                <select
                  className="input"
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Unit of Measure">
                <input
                  className="input"
                  value={form.unitOfMeasure}
                  onChange={(e) => setForm({ ...form, unitOfMeasure: e.target.value })}
                />
              </Field>
              <Field label="Bin Location">
                <input
                  className="input"
                  value={form.binLocation}
                  onChange={(e) => setForm({ ...form, binLocation: e.target.value })}
                />
              </Field>
              <Field label="Unit Cost">
                <input
                  type="number"
                  className="input"
                  value={form.unitCost}
                  onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Minimum Stock">
                <input
                  type="number"
                  className="input"
                  value={form.minimumStock}
                  onChange={(e) => setForm({ ...form, minimumStock: e.target.value })}
                />
              </Field>
              <Field label="Maximum Stock">
                <input
                  type="number"
                  className="input"
                  value={form.maximumStock}
                  onChange={(e) => setForm({ ...form, maximumStock: e.target.value })}
                />
              </Field>
              <Field label="Reorder Level">
                <input
                  type="number"
                  className="input"
                  value={form.reorderLevel}
                  onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tata Motors Part No.">
                <input
                  className="input"
                  value={form.tataMotorsPartNumber}
                  onChange={(e) => setForm({ ...form, tataMotorsPartNumber: e.target.value })}
                />
              </Field>
              <Field label="Vehicle Applicability">
                <input
                  className="input"
                  value={form.vehicleApplicability}
                  onChange={(e) => setForm({ ...form, vehicleApplicability: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setEditing(false)
                  setForm(toEditForm(part))
                  setFormError(null)
                }}
              >
                Cancel
              </button>
              <button className="btn btn-primary" disabled={updateMutation.isPending} onClick={submitUpdate}>
                {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}
      </div>

      <h2 className="mb-3 text-base font-semibold text-slate-900">Inventory Ledger</h2>
      {ledgerQuery.isLoading && <LoadingState label="Loading ledger…" />}
      {ledgerQuery.error && <ErrorState message={(ledgerQuery.error as ApiRequestError).message} />}
      {ledger && ledger.items.length === 0 && <EmptyState label="No transactions recorded for this part yet." />}

      {ledger && ledger.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Reference Number</th>
                <th className="text-right">In</th>
                <th className="text-right">Out</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {ledger.items.map((row) => (
                <tr key={row.id}>
                  <td>{format(new Date(row.occurredAt), 'dd MMM yyyy, HH:mm')}</td>
                  <td>
                    <Badge tone="blue">{row.type.replace(/_/g, ' ')}</Badge>
                  </td>
                  <td>{row.referenceNumber ?? '—'}</td>
                  <td className="text-right text-emerald-700">{row.quantityIn > 0 ? `+${row.quantityIn}` : '—'}</td>
                  <td className="text-right text-rose-700">{row.quantityOut > 0 ? `-${row.quantityOut}` : '—'}</td>
                  <td className="text-right font-semibold text-slate-900">{row.balanceAfter}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={ledger.page} totalPages={ledger.totalPages} onChange={setLedgerPage} />
        </div>
      )}
    </div>
  )
}

function DetailField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-slate-900">{children}</div>
    </div>
  )
}
