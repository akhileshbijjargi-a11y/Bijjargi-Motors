import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { PageHeader, Field, LoadingState, EmptyState, ErrorState, Pagination } from '../../components/ui/Common'
import { Badge, toneForStatus } from '../../components/ui/Badge'

interface AuditLogRecord {
  id: string
  userId: string | null
  role: string | null
  action: string
  entity: string
  entityId: string | null
  oldValue: unknown
  newValue: unknown
  reason: string | null
  ipAddress: string | null
  sessionInfo: string | null
  createdAt: string
  user: { name: string; email: string } | null
}

interface Filters {
  entity: string
  action: string
  userId: string
  from: string
  to: string
}

const emptyFilters: Filters = { entity: '', action: '', userId: '', from: '', to: '' }

function actionTone(action: string) {
  if (action === 'DELETE') return 'red'
  if (action === 'CREATE' || action === 'UPLOAD' || action === 'IMPORT') return 'green'
  if (action === 'LOGIN') return 'grey'
  return toneForStatus(action)
}

function formatJson(value: unknown) {
  if (value === null || value === undefined) return '—'
  return JSON.stringify(value, null, 2)
}

export function AuditLogs() {
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const auditQuery = useQuery({
    queryKey: ['audit-logs', page, filters],
    queryFn: () =>
      unwrap<Paginated<AuditLogRecord>>(
        api.get('/admin/audit-logs', {
          params: {
            page,
            pageSize: 20,
            entity: filters.entity || undefined,
            action: filters.action || undefined,
            userId: filters.userId || undefined,
            from: filters.from || undefined,
            to: filters.to || undefined,
          },
        }),
      ),
  })

  function applyFilters() {
    setPage(1)
    setFilters(draft)
  }

  function clearFilters() {
    setDraft(emptyFilters)
    setFilters(emptyFilters)
    setPage(1)
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Audit Logs" subtitle="Every create, update, delete and import action, with before/after values." />

      <div className="card p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field label="Entity">
            <input
              className="input"
              placeholder="e.g. Vehicle"
              value={draft.entity}
              onChange={(e) => setDraft((f) => ({ ...f, entity: e.target.value }))}
            />
          </Field>
          <Field label="Action">
            <input
              className="input"
              placeholder="e.g. UPDATE"
              value={draft.action}
              onChange={(e) => setDraft((f) => ({ ...f, action: e.target.value }))}
            />
          </Field>
          <Field label="User ID">
            <input
              className="input"
              placeholder="user id"
              value={draft.userId}
              onChange={(e) => setDraft((f) => ({ ...f, userId: e.target.value }))}
            />
          </Field>
          <Field label="From">
            <input
              className="input"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((f) => ({ ...f, from: e.target.value }))}
            />
          </Field>
          <Field label="To">
            <input
              className="input"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft((f) => ({ ...f, to: e.target.value }))}
            />
          </Field>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn btn-secondary" onClick={clearFilters}>
            Clear
          </button>
          <button className="btn btn-primary" onClick={applyFilters}>
            Apply Filters
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        {auditQuery.isLoading && <LoadingState label="Loading audit logs…" />}
        {auditQuery.error && <ErrorState message={(auditQuery.error as ApiRequestError).message} />}
        {auditQuery.data && auditQuery.data.items.length === 0 && <EmptyState label="No audit log entries match these filters." />}
        {auditQuery.data && auditQuery.data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>User</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Entity ID</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {auditQuery.data.items.map((log) => (
                    <Fragment key={log.id}>
                      <tr
                        className="cursor-pointer"
                        onClick={() => setExpandedId((prev) => (prev === log.id ? null : log.id))}
                      >
                        <td>{new Date(log.createdAt).toLocaleString()}</td>
                        <td>{log.user ? `${log.user.name}` : '—'}</td>
                        <td>
                          <Badge tone={actionTone(log.action)}>{log.action}</Badge>
                        </td>
                        <td>{log.entity}</td>
                        <td className="max-w-[14rem] truncate font-mono text-xs">{log.entityId ?? '—'}</td>
                        <td>{log.reason ?? '—'}</td>
                      </tr>
                      {expandedId === log.id && (
                        <tr>
                          <td colSpan={6} className="bg-slate-50">
                            <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
                              <div>
                                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                  Before
                                </div>
                                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white p-2 text-xs">
                                  {formatJson(log.oldValue)}
                                </pre>
                              </div>
                              <div>
                                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                  After
                                </div>
                                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white p-2 text-xs">
                                  {formatJson(log.newValue)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={auditQuery.data.page} totalPages={auditQuery.data.totalPages} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  )
}
