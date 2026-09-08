import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'

interface PartCategory {
  id: string
  name: string
  parentId: string | null
  active: boolean
}

interface Part {
  id: string
  partNumber: string
  description: string
  categoryId: string | null
  unitOfMeasure: string
  minimumStock: number
  maximumStock: number | null
  reorderLevel: number
  binLocation: string | null
  unitCost: string | number
  systemStock: number
  category: PartCategory | null
}

interface CreatePartInput {
  partNumber: string
  description: string
  categoryId?: string
  unitOfMeasure: string
  minimumStock: number
  maximumStock?: number
  reorderLevel: number
  binLocation?: string
  unitCost: number
  openingStock: number
}

const emptyForm = {
  partNumber: '',
  description: '',
  categoryId: '',
  unitOfMeasure: 'NOS',
  minimumStock: '0',
  maximumStock: '',
  reorderLevel: '0',
  binLocation: '',
  unitCost: '0',
  openingStock: '0',
}

export function PartList() {
  const navigate = useNavigate()
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [search, categoryId, lowStockOnly])

  const categoriesQuery = useQuery({
    queryKey: ['part-categories'],
    queryFn: () => unwrap<PartCategory[]>(api.get('/parts/categories')),
  })

  const partsQuery = useQuery({
    queryKey: ['parts', page, search, categoryId, lowStockOnly],
    queryFn: () =>
      unwrap<Paginated<Part>>(
        api.get('/parts', {
          params: {
            page,
            search: search || undefined,
            categoryId: categoryId || undefined,
            lowStock: lowStockOnly ? 'true' : undefined,
          },
        }),
      ),
  })

  const createMutation = useMutation({
    mutationFn: (input: CreatePartInput) => unwrap(api.post('/parts', input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['parts'] })
      setShowCreate(false)
      setForm(emptyForm)
      setFormError(null)
    },
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  function submitCreate() {
    setFormError(null)
    if (!form.partNumber.trim() || !form.description.trim()) {
      setFormError('Part number and description are required.')
      return
    }
    const input: CreatePartInput = {
      partNumber: form.partNumber.trim(),
      description: form.description.trim(),
      categoryId: form.categoryId || undefined,
      unitOfMeasure: form.unitOfMeasure.trim() || 'NOS',
      minimumStock: Number(form.minimumStock) || 0,
      maximumStock: form.maximumStock ? Number(form.maximumStock) : undefined,
      reorderLevel: Number(form.reorderLevel) || 0,
      binLocation: form.binLocation.trim() || undefined,
      unitCost: Number(form.unitCost) || 0,
      openingStock: Number(form.openingStock) || 0,
    }
    createMutation.mutate(input)
  }

  const categories = categoriesQuery.data ?? []
  const data = partsQuery.data

  return (
    <div>
      <PageHeader
        title="Parts Inventory"
        subtitle="Spare parts master list with live system stock."
        actions={
          hasPermission('parts:write') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              New Part
            </button>
          ) : undefined
        }
      />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[220px] flex-1">
          <Field label="Search">
            <input
              className="input"
              placeholder="Part number, description, bin location…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </Field>
        </div>
        <div className="min-w-[180px]">
          <Field label="Category">
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="mb-0.5 flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
          />
          Low stock only
        </label>
      </div>

      {partsQuery.isLoading && <LoadingState label="Loading parts…" />}
      {partsQuery.error && <ErrorState message={(partsQuery.error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No parts match these filters." />}

      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Part Number</th>
                <th>Description</th>
                <th>Category</th>
                <th>System Stock</th>
                <th>Bin Location</th>
                <th>Unit Cost</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((part) => {
                const low = part.systemStock <= part.reorderLevel
                return (
                  <tr key={part.id} className="cursor-pointer" onClick={() => navigate(`/parts/${part.id}`)}>
                    <td className="font-medium text-slate-900">{part.partNumber}</td>
                    <td>{part.description}</td>
                    <td>{part.category?.name ?? '—'}</td>
                    <td>
                      <span className={low ? 'font-semibold text-rose-600' : ''}>{part.systemStock}</span>
                      {low && (
                        <span className="badge badge-red ml-2" title={`Reorder level: ${part.reorderLevel}`}>
                          LOW
                        </span>
                      )}
                    </td>
                    <td>{part.binLocation ?? '—'}</td>
                    <td>₹{Number(part.unitCost).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showCreate && (
        <Modal title="New Part" onClose={() => setShowCreate(false)}>
          <div className="space-y-3">
            {formError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Part Number">
                <input
                  className="input"
                  value={form.partNumber}
                  onChange={(e) => setForm({ ...form, partNumber: e.target.value })}
                />
              </Field>
              <Field label="Unit of Measure">
                <input
                  className="input"
                  value={form.unitOfMeasure}
                  onChange={(e) => setForm({ ...form, unitOfMeasure: e.target.value })}
                />
              </Field>
            </div>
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
            <div className="grid grid-cols-3 gap-3">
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
              <Field label="Opening Stock">
                <input
                  type="number"
                  className="input"
                  value={form.openingStock}
                  onChange={(e) => setForm({ ...form, openingStock: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={createMutation.isPending} onClick={submitCreate}>
                {createMutation.isPending ? 'Saving…' : 'Create Part'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
