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

type IssueType = 'RETAIL' | 'WORKSHOP_ISSUE' | 'TRANSFER' | 'WARRANTY' | 'DAMAGED'

interface Issue {
  id: string
  issueNumber: string
  type: IssueType
  date: string
  partId: string
  quantity: number
  unitPrice: string | number | null
  total: string | number | null
  salesInvoiceNumber: string | null
  customerName: string | null
  jobCardNumber: string | null
  remarks: string | null
  part: PartOption
  issuedBy: { name: string }
}

const TYPE_OPTIONS: IssueType[] = ['RETAIL', 'WORKSHOP_ISSUE', 'TRANSFER', 'WARRANTY', 'DAMAGED']
const TYPE_TONE: Record<IssueType, BadgeTone> = {
  RETAIL: 'blue',
  WORKSHOP_ISSUE: 'yellow',
  TRANSFER: 'grey',
  WARRANTY: 'green',
  DAMAGED: 'red',
}

export function Issues() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [form, setForm] = useState({
    type: 'RETAIL' as IssueType,
    date: new Date().toISOString().slice(0, 10),
    part: null as PartOption | null,
    quantity: '',
    remarks: '',
    customerName: '',
    customerReference: '',
    salesInvoiceNumber: '',
    unitPrice: '',
    discount: '',
    tax: '',
    jobCardNumber: '',
    vehicleReference: '',
    technicianDept: '',
  })

  useEffect(() => setPage(1), [type, from, to])

  const issuesQuery = useQuery({
    queryKey: ['issues', page, type, from, to],
    queryFn: () =>
      unwrap<Paginated<Issue>>(
        api.get('/parts/issues', {
          params: { page, type: type || undefined, from: from || undefined, to: to || undefined },
        }),
      ),
  })

  function resetForm() {
    setForm({
      type: 'RETAIL',
      date: new Date().toISOString().slice(0, 10),
      part: null,
      quantity: '',
      remarks: '',
      customerName: '',
      customerReference: '',
      salesInvoiceNumber: '',
      unitPrice: '',
      discount: '',
      tax: '',
      jobCardNumber: '',
      vehicleReference: '',
      technicianDept: '',
    })
    setFormError(null)
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => unwrap(api.post('/parts/issues', payload)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['issues'] })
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
      remarks: form.remarks || undefined,
      unitPrice: form.unitPrice ? Number(form.unitPrice) : undefined,
      discount: form.discount ? Number(form.discount) : undefined,
      tax: form.tax ? Number(form.tax) : undefined,
      salesInvoiceNumber: form.type === 'RETAIL' ? form.salesInvoiceNumber || undefined : undefined,
      customerName: form.type === 'RETAIL' ? form.customerName || undefined : undefined,
      customerReference: form.type === 'RETAIL' ? form.customerReference || undefined : undefined,
      jobCardNumber: form.type === 'WORKSHOP_ISSUE' ? form.jobCardNumber || undefined : undefined,
      vehicleReference: form.type === 'WORKSHOP_ISSUE' ? form.vehicleReference || undefined : undefined,
      technicianDept: form.type === 'WORKSHOP_ISSUE' ? form.technicianDept || undefined : undefined,
    })
  }

  const data = issuesQuery.data

  return (
    <div>
      <PageHeader
        title="Retail / Workshop Issues"
        subtitle="Parts issued out of stock for retail sale, workshop jobs, transfers, warranty or damage write-off."
        actions={
          hasPermission('parts_issues:write') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              New Issue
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
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-[160px]">
          <Field label="From">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
        <div className="min-w-[160px]">
          <Field label="To">
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
      </div>

      {issuesQuery.isLoading && <LoadingState label="Loading issues…" />}
      {issuesQuery.error && <ErrorState message={(issuesQuery.error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No issues match these filters." />}

      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Issue Number</th>
                <th>Date</th>
                <th>Type</th>
                <th>Part</th>
                <th className="text-right">Quantity</th>
                <th className="text-right">Total</th>
                <th>Reference</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((issue) => (
                <tr key={issue.id}>
                  <td className="font-medium text-slate-900">{issue.issueNumber}</td>
                  <td>{format(new Date(issue.date), 'dd MMM yyyy')}</td>
                  <td>
                    <Badge tone={TYPE_TONE[issue.type]}>{issue.type.replace(/_/g, ' ')}</Badge>
                  </td>
                  <td>
                    {issue.part.partNumber} — {issue.part.description}
                  </td>
                  <td className="text-right">{issue.quantity}</td>
                  <td className="text-right">
                    {issue.total != null ? `₹${Number(issue.total).toLocaleString('en-IN')}` : '—'}
                  </td>
                  <td>{issue.salesInvoiceNumber ?? issue.jobCardNumber ?? issue.customerName ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showCreate && (
        <Modal
          title="New Issue"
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
                  onChange={(e) => setForm({ ...form, type: e.target.value as IssueType })}
                >
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Date">
                <input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </Field>
            </div>

            <Field label="Part">
              <PartCombobox value={form.part} onChange={(part) => setForm({ ...form, part })} />
            </Field>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Quantity">
                <input
                  type="number"
                  className="input"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
              </Field>
              <Field label="Unit Price">
                <input
                  type="number"
                  className="input"
                  value={form.unitPrice}
                  onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
                />
              </Field>
              <Field label="Tax">
                <input
                  type="number"
                  className="input"
                  value={form.tax}
                  onChange={(e) => setForm({ ...form, tax: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Discount">
              <input
                type="number"
                className="input"
                value={form.discount}
                onChange={(e) => setForm({ ...form, discount: e.target.value })}
              />
            </Field>

            {form.type === 'RETAIL' && (
              <div className="space-y-3 rounded-lg border border-sky-100 bg-sky-50 p-3">
                <div className="text-xs font-medium text-sky-800">Retail sale details</div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Customer Name">
                    <input
                      className="input"
                      value={form.customerName}
                      onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    />
                  </Field>
                  <Field label="Customer Reference">
                    <input
                      className="input"
                      value={form.customerReference}
                      onChange={(e) => setForm({ ...form, customerReference: e.target.value })}
                    />
                  </Field>
                </div>
                <Field label="Sales Invoice Number">
                  <input
                    className="input"
                    value={form.salesInvoiceNumber}
                    onChange={(e) => setForm({ ...form, salesInvoiceNumber: e.target.value })}
                  />
                </Field>
              </div>
            )}

            {form.type === 'WORKSHOP_ISSUE' && (
              <div className="space-y-3 rounded-lg border border-amber-100 bg-amber-50 p-3">
                <div className="text-xs font-medium text-amber-800">Workshop job details</div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Job Card Number">
                    <input
                      className="input"
                      value={form.jobCardNumber}
                      onChange={(e) => setForm({ ...form, jobCardNumber: e.target.value })}
                    />
                  </Field>
                  <Field label="Vehicle Reference">
                    <input
                      className="input"
                      value={form.vehicleReference}
                      onChange={(e) => setForm({ ...form, vehicleReference: e.target.value })}
                    />
                  </Field>
                </div>
                <Field label="Technician / Department">
                  <input
                    className="input"
                    value={form.technicianDept}
                    onChange={(e) => setForm({ ...form, technicianDept: e.target.value })}
                  />
                </Field>
              </div>
            )}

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
                {createMutation.isPending ? 'Saving…' : 'Create Issue'}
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
