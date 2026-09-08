import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import type { Paginated } from '../../lib/types'
import { PageHeader, Field, LoadingState, EmptyState, ErrorState, Pagination, Modal } from '../../components/ui/Common'
import { Badge } from '../../components/ui/Badge'

interface UserRecord {
  id: string
  email: string
  name: string
  roleId: string
  dealershipId: string | null
  isActive: boolean
  lastLoginAt: string | null
  createdAt: string
  role: { name: string }
}

interface RoleOption {
  id: string
  name: string
}

interface CreateUserInput {
  email: string
  password: string
  name: string
  roleId: string
  dealershipId?: string
}

interface UpdateUserInput {
  name?: string
  roleId?: string
  isActive?: boolean
  password?: string
}

const emptyCreateForm: CreateUserInput = { email: '', password: '', name: '', roleId: '', dealershipId: '' }

export function Users() {
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [createOpen, setCreateOpen] = useState(false)
  const [editUser, setEditUser] = useState<UserRecord | null>(null)
  const [createForm, setCreateForm] = useState<CreateUserInput>(emptyCreateForm)
  const [editForm, setEditForm] = useState<UpdateUserInput & { password: string }>({
    name: '',
    roleId: '',
    isActive: true,
    password: '',
  })

  const usersQuery = useQuery({
    queryKey: ['admin-users', page],
    queryFn: () => unwrap<Paginated<UserRecord>>(api.get('/admin/users', { params: { page, pageSize: 20 } })),
  })

  const rolesQuery = useQuery({
    queryKey: ['admin-roles-options'],
    queryFn: () => unwrap<RoleOption[]>(api.get('/admin/roles')),
  })

  const createMutation = useMutation({
    mutationFn: (input: CreateUserInput) =>
      unwrap<UserRecord>(
        api.post('/admin/users', {
          ...input,
          dealershipId: input.dealershipId?.trim() ? input.dealershipId.trim() : undefined,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      setCreateOpen(false)
      setCreateForm(emptyCreateForm)
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateUserInput }) =>
      unwrap<UserRecord>(api.patch(`/admin/users/${id}`, input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      setEditUser(null)
    },
  })

  function openEdit(user: UserRecord) {
    setEditUser(user)
    setEditForm({ name: user.name, roleId: user.roleId, isActive: user.isActive, password: '' })
  }

  function submitCreate() {
    createMutation.mutate(createForm)
  }

  function submitEdit() {
    if (!editUser) return
    const input: UpdateUserInput = {
      name: editForm.name,
      roleId: editForm.roleId,
      isActive: editForm.isActive,
    }
    if (editForm.password.trim()) input.password = editForm.password.trim()
    updateMutation.mutate({ id: editUser.id, input })
  }

  const roles = rolesQuery.data ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        subtitle="Manage staff accounts, roles and access."
        actions={
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            New User
          </button>
        }
      />

      <div className="card overflow-hidden">
        {usersQuery.isLoading && <LoadingState label="Loading users…" />}
        {usersQuery.error && <ErrorState message={(usersQuery.error as ApiRequestError).message} />}
        {usersQuery.data && usersQuery.data.items.length === 0 && <EmptyState label="No users yet." />}
        {usersQuery.data && usersQuery.data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last Login</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {usersQuery.data.items.map((u) => (
                    <tr key={u.id} className="cursor-pointer" onClick={() => openEdit(u)}>
                      <td className="font-medium text-slate-900">{u.name}</td>
                      <td>{u.email}</td>
                      <td>{u.role.name}</td>
                      <td>
                        <Badge tone={u.isActive ? 'green' : 'grey'}>{u.isActive ? 'Active' : 'Inactive'}</Badge>
                      </td>
                      <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}</td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEdit(u)
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={usersQuery.data.page} totalPages={usersQuery.data.totalPages} onChange={setPage} />
          </>
        )}
      </div>

      {createOpen && (
        <Modal title="New User" onClose={() => setCreateOpen(false)}>
          <div className="space-y-3">
            <Field label="Email">
              <input
                className="input"
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
              />
            </Field>
            <Field label="Password">
              <input
                className="input"
                type="password"
                value={createForm.password}
                onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Minimum 8 characters"
              />
            </Field>
            <Field label="Name">
              <input
                className="input"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
              />
            </Field>
            <Field label="Role">
              <select
                className="input"
                value={createForm.roleId}
                onChange={(e) => setCreateForm((f) => ({ ...f, roleId: e.target.value }))}
              >
                <option value="">Select a role…</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Dealership ID (optional)">
              <input
                className="input"
                value={createForm.dealershipId}
                onChange={(e) => setCreateForm((f) => ({ ...f, dealershipId: e.target.value }))}
                placeholder="Leave blank to use the default dealership"
              />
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
                disabled={
                  !createForm.email || !createForm.password || !createForm.name || !createForm.roleId || createMutation.isPending
                }
                onClick={submitCreate}
              >
                {createMutation.isPending ? 'Creating…' : 'Create User'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editUser && (
        <Modal title={`Edit ${editUser.name}`} onClose={() => setEditUser(null)}>
          <div className="space-y-3">
            <Field label="Email">
              <input className="input bg-slate-50 text-slate-500" value={editUser.email} disabled />
            </Field>
            <Field label="Name">
              <input
                className="input"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              />
            </Field>
            <Field label="Role">
              <select
                className="input"
                value={editForm.roleId}
                onChange={(e) => setEditForm((f) => ({ ...f, roleId: e.target.value }))}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={editForm.isActive}
                onChange={(e) => setEditForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              Active
            </label>
            <Field label="Reset password (optional)">
              <input
                className="input"
                type="password"
                value={editForm.password}
                onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Leave blank to keep current password"
              />
            </Field>
            {updateMutation.error && (
              <p className="text-sm text-rose-600">{(updateMutation.error as ApiRequestError).message}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setEditUser(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!editForm.name || !editForm.roleId || updateMutation.isPending}
                onClick={submitEdit}
              >
                {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
