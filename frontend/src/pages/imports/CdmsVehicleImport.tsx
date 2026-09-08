import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { PageHeader, StatCard, Field, LoadingState, EmptyState, ErrorState, Pagination } from '../../components/ui/Common'
import { StatusBadge } from '../../components/ui/Badge'

interface ImportRowRecord {
  id: string
  rowNumber: number
  rawData: Record<string, string>
  status: 'VALID' | 'ERROR' | 'DUPLICATE'
  errorMessage: string | null
  action: 'CREATED' | 'UPDATED' | null
}

interface ImportBatchSummary {
  id: string
  type: 'CDMS_VEHICLE'
  fileName: string
  uploadedAt: string
  status: 'VALIDATED' | 'IMPORTED'
  totalRows: number
  validRows: number
  errorRows: number
  duplicateRows: number
  newRecords: number
  updatedRecords: number
  uploadedBy?: { name: string }
}

interface ImportBatchDetail extends ImportBatchSummary {
  rows: ImportRowRecord[]
}

interface ReconciliationSummary {
  totalChecked: number
  matchCount: number
  exceptionCount: number
  opened: number
  autoResolved: number
}

interface ConfirmResult {
  newRecords: number
  updatedRecords: number
  reconciliation: ReconciliationSummary | null
}

export function CdmsVehicleImport() {
  const qc = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [uploadMessage, setUploadMessage] = useState<string | null>(null)
  const [confirmResult, setConfirmResult] = useState<ConfirmResult | null>(null)
  const [historyPage, setHistoryPage] = useState(1)

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData()
      formData.append('file', file)
      const res = await api.post<{ success: boolean; data: ImportBatchDetail; message?: string }>(
        '/imports/cdms-vehicle',
        formData,
      )
      return res.data
    },
    onSuccess: (res) => {
      qc.setQueryData(['import-detail', res.data.id], res.data)
      setSelectedId(res.data.id)
      setUploadMessage(res.message ?? null)
      setConfirmResult(null)
      setFileName(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      qc.invalidateQueries({ queryKey: ['imports', 'CDMS_VEHICLE'] })
    },
  })

  const detailQuery = useQuery({
    queryKey: ['import-detail', selectedId],
    queryFn: () => unwrap<ImportBatchDetail>(api.get(`/imports/${selectedId}`)),
    enabled: !!selectedId,
  })

  const confirmMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ success: boolean; data: ConfirmResult; message?: string }>(
        `/imports/${selectedId}/confirm`,
      )
      return res.data
    },
    onSuccess: (res) => {
      setConfirmResult(res.data)
      qc.invalidateQueries({ queryKey: ['import-detail', selectedId] })
      qc.invalidateQueries({ queryKey: ['imports', 'CDMS_VEHICLE'] })
    },
  })

  const historyQuery = useQuery({
    queryKey: ['imports', 'CDMS_VEHICLE', historyPage],
    queryFn: () =>
      unwrap<Paginated<ImportBatchSummary>>(
        api.get('/imports', { params: { type: 'CDMS_VEHICLE', page: historyPage, pageSize: 10 } }),
      ),
  })

  const batch = detailQuery.data

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFileName(e.target.files?.[0]?.name ?? null)
  }

  function handleUpload() {
    const file = fileInputRef.current?.files?.[0]
    if (!file) return
    uploadMutation.mutate(file)
  }

  function openBatch(id: string) {
    setSelectedId(id)
    setUploadMessage(null)
    setConfirmResult(null)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="CDMS Vehicle Import"
        subtitle="Upload a CDMS vehicle stock extract (.csv or .xlsx) to validate and reconcile against inventory."
      />

      <div className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="File (.csv or .xlsx)">
            <input ref={fileInputRef} type="file" accept=".csv,.xlsx" onChange={handleFileChange} className="input" />
          </Field>
          <button className="btn btn-primary" disabled={!fileName || uploadMutation.isPending} onClick={handleUpload}>
            {uploadMutation.isPending ? 'Uploading…' : 'Upload & Validate'}
          </button>
        </div>
        {uploadMutation.error && (
          <p className="mt-3 text-sm text-rose-600">{(uploadMutation.error as ApiRequestError).message}</p>
        )}
      </div>

      {selectedId && (
        <div className="card space-y-4 p-4">
          {detailQuery.isLoading && <LoadingState label="Loading batch…" />}
          {detailQuery.error && <ErrorState message={(detailQuery.error as ApiRequestError).message} />}
          {batch && (
            <>
              {uploadMessage && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800">
                  {uploadMessage}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-medium text-slate-900">{batch.fileName}</h2>
                  <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                    Uploaded {new Date(batch.uploadedAt).toLocaleString()} by {batch.uploadedBy?.name ?? '—'}
                    <StatusBadge status={batch.status} />
                  </p>
                </div>
                <button
                  className="btn btn-primary"
                  disabled={batch.status !== 'VALIDATED' || batch.validRows === 0 || confirmMutation.isPending}
                  title={
                    batch.status !== 'VALIDATED'
                      ? `This batch is already ${batch.status.toLowerCase()}`
                      : batch.validRows === 0
                        ? 'No valid rows to import'
                        : undefined
                  }
                  onClick={() => confirmMutation.mutate()}
                >
                  {confirmMutation.isPending ? 'Importing…' : 'Confirm Import'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="Total Rows" value={batch.totalRows} />
                <StatCard label="Valid" value={batch.validRows} tone="good" />
                <StatCard label="Errors" value={batch.errorRows} tone="bad" />
                <StatCard label="Duplicates" value={batch.duplicateRows} tone="warn" />
              </div>

              {confirmMutation.error && <ErrorState message={(confirmMutation.error as ApiRequestError).message} />}

              {confirmResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  Import complete — {confirmResult.newRecords} new, {confirmResult.updatedRecords} updated.
                  {confirmResult.reconciliation && (
                    <>
                      {' '}
                      Reconciliation: {confirmResult.reconciliation.matchCount} matched,{' '}
                      {confirmResult.reconciliation.exceptionCount} exception(s) ({confirmResult.reconciliation.opened}{' '}
                      newly opened, {confirmResult.reconciliation.autoResolved} auto-resolved) out of{' '}
                      {confirmResult.reconciliation.totalChecked} vehicles checked.
                    </>
                  )}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>VIN</th>
                      <th>Model</th>
                      <th>Type</th>
                      <th>CDMS Status</th>
                      <th>Import Status</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batch.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          row.status === 'ERROR'
                            ? 'bg-rose-50'
                            : row.status === 'DUPLICATE'
                              ? 'bg-amber-50'
                              : undefined
                        }
                      >
                        <td>{row.rowNumber}</td>
                        <td>{row.rawData['VIN'] || '—'}</td>
                        <td>{row.rawData['Model'] || '—'}</td>
                        <td>{row.rawData['Vehicle Type'] || '—'}</td>
                        <td>{row.rawData['Status'] || '—'}</td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="whitespace-normal text-rose-600">{row.errorMessage ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card">
        <div className="p-4 pb-0">
          <h2 className="font-medium text-slate-900">Import History</h2>
        </div>
        <div className="p-4">
          {historyQuery.isLoading && <LoadingState label="Loading history…" />}
          {historyQuery.error && <ErrorState message={(historyQuery.error as ApiRequestError).message} />}
          {historyQuery.data && historyQuery.data.items.length === 0 && (
            <EmptyState label="No CDMS vehicle imports yet." />
          )}
        </div>
        {historyQuery.data && historyQuery.data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Uploaded</th>
                    <th>By</th>
                    <th>Status</th>
                    <th>Total / Valid / Errors / Dupes</th>
                    <th>New / Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {historyQuery.data.items.map((b) => (
                    <tr key={b.id} className="cursor-pointer" onClick={() => openBatch(b.id)}>
                      <td className="font-medium text-slate-900">{b.fileName}</td>
                      <td>{new Date(b.uploadedAt).toLocaleString()}</td>
                      <td>{b.uploadedBy?.name ?? '—'}</td>
                      <td>
                        <StatusBadge status={b.status} />
                      </td>
                      <td>
                        {b.totalRows} / {b.validRows} / {b.errorRows} / {b.duplicateRows}
                      </td>
                      <td>
                        {b.newRecords} / {b.updatedRecords}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={historyQuery.data.page} totalPages={historyQuery.data.totalPages} onChange={setHistoryPage} />
          </>
        )}
      </div>
    </div>
  )
}
