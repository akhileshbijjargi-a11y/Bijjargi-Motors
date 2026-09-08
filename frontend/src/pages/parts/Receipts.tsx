import { Fragment, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Pagination, Field, Modal } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface PartOption {
  id: string
  partNumber: string
  description: string
}

interface ReceiptItem {
  id: string
  partId: string
  quantityOrdered: number | null
  quantityReceived: number
  damagedQuantity: number
  shortQuantity: number
  unitCost: string | number
  totalCost: string | number
  batchNumber: string | null
  part: PartOption
}

interface Receipt {
  id: string
  grnNumber: string
  receiptDate: string
  supplier: string
  tataMotorsInvoiceNumber: string | null
  deliveryChallan: string | null
  remarks: string | null
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
  receivedBy: { name: string }
  approvedBy: { name: string } | null
  items: ReceiptItem[]
}

interface ItemDraft {
  key: number
  part: PartOption | null
  quantityReceived: string
  damagedQuantity: string
  shortQuantity: string
  unitCost: string
  batchNumber: string
}

let itemKeySeq = 0
function newItemDraft(): ItemDraft {
  return {
    key: ++itemKeySeq,
    part: null,
    quantityReceived: '',
    damagedQuantity: '0',
    shortQuantity: '0',
    unitCost: '',
    batchNumber: '',
  }
}

const STATUS_OPTIONS = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'] as const

export function Receipts() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [showCreate, setShowCreate] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [supplier, setSupplier] = useState('Tata Motors')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [deliveryChallan, setDeliveryChallan] = useState('')
  const [remarks, setRemarks] = useState('')
  const [items, setItems] = useState<ItemDraft[]>([newItemDraft()])

  useEffect(() => setPage(1), [status])

  const receiptsQuery = useQuery({
    queryKey: ['receipts', page, status],
    queryFn: () =>
      unwrap<Paginated<Receipt>>(api.get('/parts/receipts', { params: { page, status: status || undefined } })),
  })

  function resetForm() {
    setReceiptDate(new Date().toISOString().slice(0, 10))
    setSupplier('Tata Motors')
    setInvoiceNumber('')
    setDeliveryChallan('')
    setRemarks('')
    setItems([newItemDraft()])
    setFormError(null)
  }

  const createMutation = useMutation({
    mutationFn: (payload: unknown) => unwrap(api.post('/parts/receipts', payload)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['receipts'] })
      setShowCreate(false)
      resetForm()
    },
    onError: (err) => setFormError((err as ApiRequestError).message),
  })

  const approveMutation = useMutation({
    mutationFn: (id: string) => unwrap(api.post(`/parts/receipts/${id}/approve`)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['receipts'] })
      qc.invalidateQueries({ queryKey: ['parts'] })
    },
  })

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      unwrap(api.post(`/parts/receipts/${id}/reject`, { reason })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['receipts'] }),
  })

  function submitCreate() {
    setFormError(null)
    const validItems = items.filter((i) => i.part)
    if (validItems.length === 0) {
      setFormError('Add at least one line item with a part selected.')
      return
    }
    for (const i of validItems) {
      if (!i.quantityReceived || Number(i.quantityReceived) < 0) {
        setFormError(`Enter a valid quantity received for ${i.part!.partNumber}.`)
        return
      }
    }
    createMutation.mutate({
      receiptDate,
      supplier,
      tataMotorsInvoiceNumber: invoiceNumber || undefined,
      deliveryChallan: deliveryChallan || undefined,
      remarks: remarks || undefined,
      items: validItems.map((i) => ({
        partId: i.part!.id,
        quantityReceived: Number(i.quantityReceived) || 0,
        damagedQuantity: Number(i.damagedQuantity) || 0,
        shortQuantity: Number(i.shortQuantity) || 0,
        unitCost: Number(i.unitCost) || 0,
        batchNumber: i.batchNumber || undefined,
      })),
    })
  }

  function updateItem(key: number, patch: Partial<ItemDraft>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const data = receiptsQuery.data

  return (
    <div>
      <PageHeader
        title="Parts Receipts (GRN)"
        subtitle="Goods received from Tata Motors, awaiting or after approval."
        actions={
          hasPermission('parts_receipts:write') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              New Receipt
            </button>
          ) : undefined
        }
      />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[200px]">
          <Field label="Status">
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {receiptsQuery.isLoading && <LoadingState label="Loading receipts…" />}
      {receiptsQuery.error && <ErrorState message={(receiptsQuery.error as ApiRequestError).message} />}
      {data && data.items.length === 0 && <EmptyState label="No receipts match these filters." />}

      {data && data.items.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>GRN Number</th>
                <th>Date</th>
                <th>Supplier</th>
                <th>Invoice</th>
                <th>Status</th>
                <th>Received By</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <Fragment key={r.id}>
                  <tr className="cursor-pointer" onClick={() => toggleExpanded(r.id)}>
                    <td className="font-medium text-slate-900">{r.grnNumber}</td>
                    <td>{format(new Date(r.receiptDate), 'dd MMM yyyy')}</td>
                    <td>{r.supplier}</td>
                    <td>{r.tataMotorsInvoiceNumber ?? '—'}</td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td>{r.receivedBy?.name ?? '—'}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {r.status === 'PENDING_APPROVAL' && hasPermission('parts_receipts:approve') && (
                        <div className="flex gap-2">
                          <button
                            className="btn btn-secondary !py-1 !text-xs"
                            disabled={approveMutation.isPending}
                            onClick={() => approveMutation.mutate(r.id)}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-danger !py-1 !text-xs"
                            disabled={rejectMutation.isPending}
                            onClick={() => {
                              const reason = window.prompt('Reason for rejecting this receipt:')
                              if (reason && reason.trim()) rejectMutation.mutate({ id: r.id, reason: reason.trim() })
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                  {expanded.has(r.id) && (
                    <tr>
                      <td colSpan={7} className="bg-slate-50 p-3">
                        {r.remarks && <div className="mb-2 text-xs text-slate-500">Remarks: {r.remarks}</div>}
                        <table className="table-base">
                          <thead>
                            <tr>
                              <th>Part</th>
                              <th className="text-right">Received</th>
                              <th className="text-right">Damaged</th>
                              <th className="text-right">Short</th>
                              <th className="text-right">Unit Cost</th>
                              <th className="text-right">Total Cost</th>
                              <th>Batch</th>
                            </tr>
                          </thead>
                          <tbody>
                            {r.items.map((item) => (
                              <tr key={item.id}>
                                <td>
                                  {item.part.partNumber} — {item.part.description}
                                </td>
                                <td className="text-right">{item.quantityReceived}</td>
                                <td className="text-right">{item.damagedQuantity}</td>
                                <td className="text-right">{item.shortQuantity}</td>
                                <td className="text-right">₹{Number(item.unitCost).toLocaleString('en-IN')}</td>
                                <td className="text-right">₹{Number(item.totalCost).toLocaleString('en-IN')}</td>
                                <td>{item.batchNumber ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </div>
      )}

      {showCreate && (
        <Modal
          title="New Receipt (GRN)"
          onClose={() => {
            setShowCreate(false)
            resetForm()
          }}
        >
          <div className="space-y-3">
            {formError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Receipt Date">
                <input
                  type="date"
                  className="input"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                />
              </Field>
              <Field label="Supplier">
                <input className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tata Motors Invoice Number">
                <input
                  className="input"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                />
              </Field>
              <Field label="Delivery Challan">
                <input
                  className="input"
                  value={deliveryChallan}
                  onChange={(e) => setDeliveryChallan(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Remarks">
              <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">Line Items</span>
                <button
                  type="button"
                  className="btn btn-secondary !py-1 !text-xs"
                  onClick={() => setItems((prev) => [...prev, newItemDraft()])}
                >
                  + Add Item
                </button>
              </div>
              <div className="space-y-3">
                {items.map((item) => (
                  <div key={item.key} className="rounded-lg border border-slate-200 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <PartCombobox
                        value={item.part}
                        onChange={(part) => updateItem(item.key, { part })}
                        placeholder="Search part number or description…"
                      />
                      {items.length > 1 && (
                        <button
                          type="button"
                          className="ml-2 text-xs text-rose-600 hover:underline"
                          onClick={() => setItems((prev) => prev.filter((i) => i.key !== item.key))}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <Field label="Qty Received">
                        <input
                          type="number"
                          className="input"
                          value={item.quantityReceived}
                          onChange={(e) => updateItem(item.key, { quantityReceived: e.target.value })}
                        />
                      </Field>
                      <Field label="Damaged Qty">
                        <input
                          type="number"
                          className="input"
                          value={item.damagedQuantity}
                          onChange={(e) => updateItem(item.key, { damagedQuantity: e.target.value })}
                        />
                      </Field>
                      <Field label="Short Qty">
                        <input
                          type="number"
                          className="input"
                          value={item.shortQuantity}
                          onChange={(e) => updateItem(item.key, { shortQuantity: e.target.value })}
                        />
                      </Field>
                      <Field label="Unit Cost">
                        <input
                          type="number"
                          className="input"
                          value={item.unitCost}
                          onChange={(e) => updateItem(item.key, { unitCost: e.target.value })}
                        />
                      </Field>
                    </div>
                    <div className="mt-2">
                      <Field label="Batch Number">
                        <input
                          className="input"
                          value={item.batchNumber}
                          onChange={(e) => updateItem(item.key, { batchNumber: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            </div>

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
                {createMutation.isPending ? 'Saving…' : 'Create Receipt'}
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
      <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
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
    <div className="relative flex-1">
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
