import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, LoadingState, EmptyState, ErrorState, Field, Modal } from '../../components/ui/Common'
import { Badge } from '../../components/ui/Badge'

type LocationType = 'STOCKYARD' | 'ZONE' | 'ROW' | 'SLOT'

interface StockyardLocation {
  id: string
  type: LocationType
  code: string
  name: string | null
  parentId: string | null
  active: boolean
  _count: { vehicles: number }
}

interface LocationNode extends StockyardLocation {
  children: LocationNode[]
}

interface CreateLocationInput {
  type: LocationType
  code: string
  name?: string
  parentId?: string
}

const TYPE_LABEL: Record<LocationType, string> = {
  STOCKYARD: 'Stockyard',
  ZONE: 'Zone',
  ROW: 'Row',
  SLOT: 'Slot',
}

// A location's required parent type — a Stockyard sits at the root.
const PARENT_TYPE: Record<LocationType, LocationType | null> = {
  STOCKYARD: null,
  ZONE: 'STOCKYARD',
  ROW: 'ZONE',
  SLOT: 'ROW',
}

function buildTree(flat: StockyardLocation[]): LocationNode[] {
  const nodes = new Map<string, LocationNode>()
  flat.forEach((loc) => nodes.set(loc.id, { ...loc, children: [] }))
  const roots: LocationNode[] = []
  nodes.forEach((node) => {
    if (node.parentId && nodes.has(node.parentId)) {
      nodes.get(node.parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  })
  return roots
}

function LocationRow({ node, depth }: { node: LocationNode; depth: number }) {
  const isSlot = node.type === 'SLOT'
  const occupied = isSlot && node._count.vehicles > 0
  return (
    <>
      <div
        className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0"
        style={{ paddingLeft: `${12 + depth * 24}px` }}
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-400">{TYPE_LABEL[node.type]}</span>
          <span className="font-medium text-slate-900">{node.code}</span>
          {node.name && <span className="text-sm text-slate-500">{node.name}</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">
            {node._count.vehicles} vehicle{node._count.vehicles === 1 ? '' : 's'}
          </span>
          {isSlot && <Badge tone={occupied ? 'yellow' : 'green'}>{occupied ? 'Occupied' : 'Empty'}</Badge>}
        </div>
      </div>
      {node.children.map((child) => (
        <LocationRow key={child.id} node={child} depth={depth + 1} />
      ))}
    </>
  )
}

export function Stockyard() {
  const { hasPermission } = useAuth()
  const qc = useQueryClient()
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState<CreateLocationInput>({ type: 'STOCKYARD', code: '', name: '', parentId: '' })

  const { data: locations, isLoading, error } = useQuery({
    queryKey: ['vehicle-locations', 'all'],
    queryFn: () => unwrap<StockyardLocation[]>(api.get('/vehicles/locations')),
  })

  const tree = useMemo(() => (locations ? buildTree(locations) : []), [locations])

  const requiredParentType = PARENT_TYPE[form.type]
  const parentOptions = useMemo(
    () => (locations ?? []).filter((l) => l.type === requiredParentType),
    [locations, requiredParentType],
  )

  const createMutation = useMutation({
    mutationFn: (input: CreateLocationInput) =>
      unwrap(
        api.post('/vehicles/locations', {
          type: input.type,
          code: input.code,
          name: input.name || undefined,
          parentId: input.parentId || undefined,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vehicle-locations'] })
      setShowCreate(false)
      setForm({ type: 'STOCKYARD', code: '', name: '', parentId: '' })
    },
  })

  const canSubmit = form.code.trim().length > 0 && (requiredParentType === null || !!form.parentId)

  return (
    <div>
      <PageHeader
        title="Stockyard"
        subtitle="Stockyard → Zone → Row → Slot hierarchy and current vehicle occupancy."
        actions={
          hasPermission('stockyard:manage') ? (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              Add Location
            </button>
          ) : undefined
        }
      />

      {isLoading ? (
        <LoadingState label="Loading stockyard layout…" />
      ) : error ? (
        <ErrorState message={(error as ApiRequestError).message} />
      ) : tree.length === 0 ? (
        <EmptyState label="No stockyard locations have been set up yet." />
      ) : (
        <div className="card overflow-hidden">
          {tree.map((node) => (
            <LocationRow key={node.id} node={node} depth={0} />
          ))}
        </div>
      )}

      {showCreate && (
        <Modal title="Add Location" onClose={() => setShowCreate(false)}>
          <div className="space-y-3">
            <Field label="Type">
              <select
                className="input"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as LocationType, parentId: '' })}
              >
                {(Object.keys(TYPE_LABEL) as LocationType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Code">
              <input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
            <Field label="Name (optional)">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            {requiredParentType && (
              <Field label={`Parent ${TYPE_LABEL[requiredParentType]}`}>
                <select className="input" value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
                  <option value="">Select a {TYPE_LABEL[requiredParentType].toLowerCase()}</option>
                  {parentOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                      {p.name ? ` — ${p.name}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {createMutation.isError && (
              <div className="text-sm text-rose-600">{(createMutation.error as ApiRequestError).message}</div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!canSubmit || createMutation.isPending}
                onClick={() => createMutation.mutate(form)}
              >
                {createMutation.isPending ? 'Creating…' : 'Create Location'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
