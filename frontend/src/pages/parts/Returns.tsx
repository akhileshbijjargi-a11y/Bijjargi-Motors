import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'
import { Badge, type BadgeTone } from '../../components/ui/Badge'

interface PartOption {
  id: string
  partNumber: string
  description: string
}

type ReturnType_ = 'CUSTOMER' | 'WORKSHOP' | 'SUPPLIER'

interface PartReturn {
  id: string
  returnNumber: string
  type: ReturnType_
  date: string
  quantity: number
  originalReferenceId: string | null
  reason: string | null
  remarks: string | null
  part: PartOption
  receivedBy: { name: string }
}

const TYPE_OPTIONS: ReturnType_[] = ['CUSTOMER', 'WORKSHOP', 'SUPPLIER']
const TYPE_TONE: Record<ReturnType_, BadgeTone> = {
  CUSTOMER: 'blue',
  WORKSHOP: 'yellow',
  SUPPLIER: 'red',
}

export function Returns() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [type, setType] = useState('')
  const [partFilter, setPartFilter] = useState<PartOption | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [form, setForm] = useState({
    type: 'CUSTOMER' as ReturnType_,
    date: new Date().toISOString().slice(0, 10),
    part: null as PartOption | null,
    quantity: '',
    originalReferenceId: '',
    reason: '',
    remarks: '',
  })

  useEffect(() => setPage(1), [type, partFilter])

  const returnsQuery = useQuery({
    queryKey: ['returns', page, type, partFilter?.id],
    queryFn: () =>
      unwrap<Paginated<PartReturn>>(
        api.get('/parts/returns', { params: { page, type: type || undefined, partId: partFilter?.id || undefined } }),
      ),
  })

  function resetForm() {
    setForm({
      type: 'CUSTOMER',
      date: new Date().toISOString().slice(0, 10),
      part: null,
      quantity: '',
      originalReferenceId: '',
      reason: '',
      remarks: '',
    })
    setFormError(null)
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => unwrap(api.post('/parts/returns', payload)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['returns'] })
      qc.invalidateQueries({ queryKey: ['parts'] })
      setShowCreate(false)
      resetForm()
    },
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  function submitCreate() {
    setFormError(null)
    if (!form.part) {
      setFormError('Select a part.')
      return
    }
    if (!form.quantity || Number(form.quantity) <= 0) {
      setFormError('Enter a valid quantity.')
      return
    }
    createMutation.mutate({
      type: form.type,
      date: form.date,
      partId: form.part.id,
      quantity: Number(form.quantity),
      originalReferenceId: form.originalReferenceId || undefined,
      reason: form.reason || undefined,
      remarks: form.remarks || undefined,
    })
  }

  const data = returnsQuery.data

  return (
    <div>
      <PageHeader
        title="Parts Returns"
        subtitle="Customer, workshop and supplier returns and their inventory impact."
        actions={
          hasPermission('parts_returns:write') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              New Return
            </button>
          ) : undefined
        }
      />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[180px]">
          <Field label="Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[260px] flex-1">
          <Field label="Part">
            <PartCombobox value={partFilter} onChange={setPartFilter} placeholder="Filter by part…" />
          </Field>
        </div>
      </div>

      {returnsQuery.isLoading && <LoadingState label="Loading returns…" />}
      {returnsQuery.error && <ErrorState message={(returnsQuery.error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No returns match these filters." />}

      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Return Number</th>
                <th>Date</th>
                <th>Type</th>
                <th>Part</th>
                <th className="text-right">Quantity</th>
                <th>Reason</th>
                <th>Received By</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium text-slate-900">{r.returnNumber}</td>
                  <td>{format(new Date(r.date), 'dd MMM yyyy')}</td>
                  <td>
                    <Badge tone={TYPE_TONE[r.type]}>{r.type}</Badge>
                  </td>
                  <td>
                    {r.part.partNumber} — {r.part.description}
                  </td>
                  <td className="text-right">{r.quantity}</td>
                  <td>{r.reason ?? '—'}</td>
                  <td>{r.receivedBy?.name ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showCreate && (
        <Modal
          title="New Return"
          onClose={() => {
            setShowCreate(false)
            resetForm()
          }}
        >
          <div className="space-y-3">
            {formError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">
                <select
                  className="input"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value as ReturnType_ })}
                >
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Date">
                <input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </Field>
            </div>

            {form.type === 'SUPPLIER' && (
              <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                Supplier returns reduce stock — quantity will be deducted from system stock.
              </div>
            )}

            <Field label="Part">
              <PartCombobox value={form.part} onChange={(part) => setForm({ ...form, part })} />
            </Field>

            <Field label="Quantity">
              <input
                type="number"
                className="input"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </Field>

            <Field label="Original Reference (optional)">
              <input
                className="input"
                placeholder="Original invoice / job card / GRN number"
                value={form.originalReferenceId}
                onChange={(e) => setForm({ ...form, originalReferenceId: e.target.value })}
              />
            </Field>

            <Field label="Reason">
              <input className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>

            <Field label="Remarks">
              <input className="input" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setShowCreate(false)
                  resetForm()
                }}
              >
                Cancel
              </button>
              <button className="btn btn-primary" disabled={createMutation.isPending} onClick={submitCreate}>
                {createMutation.isPending ? 'Saving…' : 'Create Return'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function PartCombobox({
  value,
  onChange,
  placeholder,
}: {
  value: PartOption | null
  onChange: (part: PartOption | null) => void
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250)
    return () => clearTimeout(t)
  }, [query])

  const searchQuery = useQuery({
    queryKey: ['part-search', debounced],
    queryFn: () =>
      unwrap<Paginated<PartOption>>(api.get('/parts', { params: { search: debounced, page: 1, pageSize: 10 } })),
    enabled: debounced.trim().length > 0,
  })

  const options = searchQuery.data?.items ?? []

  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
        <span className="flex-1">
          {value.partNumber} — {value.description}
        </span>
        <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        className="input"
        placeholder={placeholder ?? 'Search part…'}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && debounced.trim().length > 0 && (
        <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {searchQuery.isLoading && <div className="px-3 py-2 text-xs text-slate-400">Searching…</div>}
          {searchQuery.data && options.length === 0 && (
            <div className="px-3 py-2 text-xs text-slate-400">No parts found.</div>
          )}
          {options.map((opt) => (
            <button
              type="button"
              key={opt.id}
              className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
              onMouseDown={(e) => {
                e.preventDefault()
                onChange(opt)
                setQuery('')
                setOpen(false)
              }}
            >
              <span className="font-medium">{opt.partNumber}</span>{' '}
              <span className="text-slate-500">— {opt.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
