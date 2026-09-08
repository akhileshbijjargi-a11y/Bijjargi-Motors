import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { PageHeader, Field, LoadingState, EmptyState, ErrorState, Modal } from '../../components/ui/Common'

interface CategoryRecord {
  id: string
  dealershipId: string
  name: string
  parentId: string | null
  active: boolean
}

function flattenForSelect(categories: CategoryRecord[]): { id: string; label: string }[] {
  const byParent = new Map<string | null, CategoryRecord[]>()
  categories.forEach((c) => {
    const list = byParent.get(c.parentId) ?? []
    list.push(c)
    byParent.set(c.parentId, list)
  })
  const out: { id: string; label: string }[] = []
  function walk(parentId: string | null, depth: number) {
    const children = (byParent.get(parentId) ?? []).sort((a, b) => a.name.localeCompare(b.name))
    for (const c of children) {
      out.push({ id: c.id, label: `${'— '.repeat(depth)}${c.name}` })
      walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

function CategoryTree({
  categories,
  parentId,
  depth,
}: {
  categories: CategoryRecord[]
  parentId: string | null
  depth: number
}) {
  const children = categories.filter((c) => c.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))
  if (children.length === 0) return null
  return (
    <ul className={depth === 0 ? 'space-y-1' : 'ml-5 mt-1 space-y-1 border-l border-slate-200 pl-3'}>
      {children.map((c) => (
        <li key={c.id}>
          <div className="flex items-center gap-2 py-1 text-sm text-slate-800">
            <span className="font-medium">{c.name}</span>
            {!c.active && <span className="badge badge-grey">Inactive</span>}
          </div>
          <CategoryTree categories={categories} parentId={c.id} depth={depth + 1} />
        </li>
      ))}
    </ul>
  )
}

export function PartCategories() {
  const qc = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')

  const categoriesQuery = useQuery({
    queryKey: ['part-categories'],
    queryFn: () => unwrap<CategoryRecord[]>(api.get('/parts/categories')),
  })

  const createMutation = useMutation({
    mutationFn: (input: { name: string; parentId?: string }) =>
      unwrap<CategoryRecord>(api.post('/parts/categories', input)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['part-categories'] })
      setCreateOpen(false)
      setName('')
      setParentId('')
    },
  })

  const categories = categoriesQuery.data ?? []
  const parentOptions = flattenForSelect(categories)

  function submitCreate() {
    createMutation.mutate({ name: name.trim(), parentId: parentId || undefined })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Part Categories"
        subtitle="Organize spare parts into a category hierarchy."
        actions={
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            Add Category
          </button>
        }
      />

      <div className="card p-4">
        {categoriesQuery.isLoading && <LoadingState label="Loading categories…" />}
        {categoriesQuery.error && <ErrorState message={(categoriesQuery.error as ApiRequestError).message} />}
        {categories.length === 0 && !categoriesQuery.isLoading && !categoriesQuery.error && (
          <EmptyState label="No part categories yet." />
        )}
        {categories.length > 0 && <CategoryTree categories={categories} parentId={null} depth={0} />}
      </div>

      {createOpen && (
        <Modal title="Add Category" onClose={() => setCreateOpen(false)}>
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Parent Category (optional)">
              <select className="input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value="">None (top-level)</option>
                {parentOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            {createMutation.error && (
              <p className="text-sm text-rose-600">{(createMutation.error as ApiRequestError).message}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={!name.trim() || createMutation.isPending} onClick={submitCreate}>
                {createMutation.isPending ? 'Creating…' : 'Create Category'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
