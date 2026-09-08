import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { PageHeader, Field, LoadingState, EmptyState, ErrorState, Modal } from '../../components/ui/Common'
import { Badge } from '../../components/ui/Badge'

interface RoleRecord {
  id: string
  name: string
  description: string | null
  isSystem: boolean
  userCount: number
  permissions: string[]
}

function prettyPermission(perm: string) {
  return perm.replace(/[:_]/g, ' ')
}

function PermissionGrid({
  allPermissions,
  selected,
  onToggle,
}: {
  allPermissions: string[]
  selected: Set<string>
  onToggle: (perm: string) => void
}) {
  return (
    <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
      {allPermissions.map((perm) => (
        <label key={perm} className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={selected.has(perm)} onChange={() => onToggle(perm)} />
          {prettyPermission(perm)}
        </label>
      ))}
    </div>
  )
}

export function Roles() {
  const qc = useQueryClient()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [createOpen, setCreateOpen] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDescription, setCreateDescription] = useState('')
  const [createPerms, setCreatePerms] = useState<Set<string>>(new Set())
  const [editRole, setEditRole] = useState<RoleRecord | null>(null)
  const [editDescription, setEditDescription] = useState('')
  const [editPerms, setEditPerms] = useState<Set<string>>(new Set())

  const rolesQuery = useQuery({
    queryKey: ['admin-roles'],
    queryFn: () => unwrap<RoleRecord[]>(api.get('/admin/roles')),
  })

  const permissionsQuery = useQuery({
    queryKey: ['admin-permissions'],
    queryFn: () => unwrap<string[]>(api.get('/admin/roles/permissions')),
  })

  const createMutation = useMutation({
    mutationFn: (input: { name: string; description?: string; permissions: string[] }) =>
      unwrap<RoleRecord>(api.post('/admin/roles', input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-roles'] })
      setCreateOpen(false)
      setCreateName('')
      setCreateDescription('')
      setCreatePerms(new Set())
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: { description?: string; permissions?: string[] } }) =>
      unwrap<RoleRecord>(api.patch(`/admin/roles/${id}`, input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-roles'] })
      setEditRole(null)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => unwrap(api.delete(`/admin/roles/${id}`)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-roles'] }),
  })

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleCreatePerm(perm: string) {
    setCreatePerms((prev) => {
      const next = new Set(prev)
      if (next.has(perm)) next.delete(perm)
      else next.add(perm)
      return next
    })
  }

  function toggleEditPerm(perm: string) {
    setEditPerms((prev) => {
      const next = new Set(prev)
      if (next.has(perm)) next.delete(perm)
      else next.add(perm)
      return next
    })
  }

  function openEdit(role: RoleRecord) {
    setEditRole(role)
    setEditDescription(role.description ?? '')
    setEditPerms(new Set(role.permissions))
  }

  function submitCreate() {
    createMutation.mutate({
      name: createName.trim(),
      description: createDescription.trim() || undefined,
      permissions: Array.from(createPerms),
    })
  }

  function submitEdit() {
    if (!editRole) return
    updateMutation.mutate({
      id: editRole.id,
      input: { description: editDescription.trim() || undefined, permissions: Array.from(editPerms) },
    })
  }

  function handleDelete(role: RoleRecord) {
    if (role.isSystem || role.userCount > 0) return
    if (!confirm(`Delete role "${role.name}"? This cannot be undone.`)) return
    deleteMutation.mutate(role.id)
  }

  const allPermissions = permissionsQuery.data ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles"
        subtitle="Define roles and the permissions granted to each."
        actions={
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            New Role
          </button>
        }
      />

      {rolesQuery.isLoading && <LoadingState label="Loading roles…" />}
      {rolesQuery.error && <ErrorState message={(rolesQuery.error as ApiRequestError).message} />}
      {rolesQuery.data && rolesQuery.data.length === 0 && <EmptyState label="No roles yet." />}

      <div className="space-y-3">
        {rolesQuery.data?.map((role) => {
          const isOpen = expanded.has(role.id)
          const deleteDisabled = role.isSystem || role.userCount > 0
          const deleteTitle = role.isSystem
            ? 'System roles cannot be deleted'
            : role.userCount > 0
              ? `Still assigned to ${role.userCount} user(s) — reassign them first`
              : undefined
          return (
            <div key={role.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button className="flex items-center gap-3 text-left" onClick={() => toggleExpanded(role.id)}>
                  <span className="text-slate-400">{isOpen ? '▾' : '▸'}</span>
                  <div>
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      {role.name}
                      {role.isSystem && <Badge tone="blue">System</Badge>}
                    </div>
                    {role.description && <p className="text-xs text-slate-500">{role.description}</p>}
                  </div>
                </button>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-slate-500">{role.userCount} user(s)</span>
                  <span className="text-slate-500">· {role.permissions.length} permission(s)</span>
                  <button className="btn btn-secondary" onClick={() => openEdit(role)}>
                    Edit Permissions
                  </button>
                  <button
                    className="btn btn-danger"
                    disabled={deleteDisabled}
                    title={deleteTitle}
                    onClick={() => handleDelete(role)}
                  >
                    Delete
                  </button>
                </div>
              </div>
              {isOpen && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                  {role.permissions.length === 0 && <span className="text-sm text-slate-400">No permissions granted.</span>}
                  {role.permissions.map((p) => (
                    <Badge key={p} tone="blue">
                      {prettyPermission(p)}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {createOpen && (
        <Modal title="New Role" onClose={() => setCreateOpen(false)}>
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" value={createName} onChange={(e) => setCreateName(e.target.value)} />
            </Field>
            <Field label="Description">
              <input
                className="input"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
              />
            </Field>
            <Field label="Permissions">
              {permissionsQuery.isLoading ? (
                <LoadingState label="Loading permissions…" />
              ) : (
                <PermissionGrid allPermissions={allPermissions} selected={createPerms} onToggle={toggleCreatePerm} />
              )}
            </Field>
            {createMutation.error && (
              <p className="text-sm text-rose-600">{(createMutation.error as ApiRequestError).message}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!createName.trim() || createMutation.isPending}
                onClick={submitCreate}
              >
                {createMutation.isPending ? 'Creating…' : 'Create Role'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editRole && (
        <Modal title={`Edit Permissions — ${editRole.name}`} onClose={() => setEditRole(null)}>
          <div className="space-y-3">
            <Field label="Description">
              <input className="input" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
            </Field>
            <Field label="Permissions">
              {permissionsQuery.isLoading ? (
                <LoadingState label="Loading permissions…" />
              ) : (
                <PermissionGrid allPermissions={allPermissions} selected={editPerms} onToggle={toggleEditPerm} />
              )}
            </Field>
            {updateMutation.error && (
              <p className="text-sm text-rose-600">{(updateMutation.error as ApiRequestError).message}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setEditRole(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={updateMutation.isPending} onClick={submitEdit}>
                {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
