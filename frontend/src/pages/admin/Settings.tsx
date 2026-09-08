import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap, ApiRequestError } from '../../lib/api'
import { PageHeader, Field, LoadingState, ErrorState } from '../../components/ui/Common'

interface SettingRecord {
  key: string
  value: unknown
  description: string | null
  updatedAt: string
}

type SettingKind = 'number' | 'boolean' | 'json'

const SUGGESTED_DEFAULTS: Record<string, { defaultValue: unknown; description: string; kind: SettingKind }> = {
  ageingThresholdDays: {
    defaultValue: 180,
    description: 'Vehicles in stock longer than this many days are flagged as ageing stock on the dashboard.',
    kind: 'number',
  },
  allowNegativeInventory: {
    defaultValue: false,
    description: 'When off, parts issues and adjustments that would push system stock below zero are blocked.',
    kind: 'boolean',
  },
}

function guessKind(value: unknown): SettingKind {
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  return 'json'
}

function SettingRow({
  settingKey,
  initialValue,
  initialDescription,
  kind,
  isNew,
  onSave,
  saving,
  error,
}: {
  settingKey: string
  initialValue: unknown
  initialDescription: string
  kind: SettingKind
  isNew: boolean
  onSave: (value: unknown, description: string) => void
  saving: boolean
  error?: string
}) {
  const [description, setDescription] = useState(initialDescription)
  const [numberValue, setNumberValue] = useState(kind === 'number' ? String(initialValue ?? '') : '')
  const [boolValue, setBoolValue] = useState(kind === 'boolean' ? Boolean(initialValue) : false)
  const [jsonValue, setJsonValue] = useState(kind === 'json' ? JSON.stringify(initialValue ?? null, null, 2) : '')
  const [jsonError, setJsonError] = useState<string | null>(null)

  function handleSave() {
    if (kind === 'number') {
      const n = Number(numberValue)
      if (!Number.isFinite(n)) {
        setJsonError('Must be a number')
        return
      }
      setJsonError(null)
      onSave(n, description)
    } else if (kind === 'boolean') {
      onSave(boolValue, description)
    } else {
      try {
        const parsed = jsonValue.trim() ? JSON.parse(jsonValue) : null
        setJsonError(null)
        onSave(parsed, description)
      } catch {
        setJsonError('Invalid JSON')
      }
    }
  }

  return (
    <div className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 font-mono text-sm font-medium text-slate-900">
            {settingKey}
            {isNew && <span className="badge badge-yellow">not saved yet</span>}
          </div>
        </div>
        <button className="btn btn-primary" disabled={saving} onClick={handleSave}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <Field label="Description">
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>

      <Field label="Value">
        {kind === 'number' && (
          <input className="input" type="number" value={numberValue} onChange={(e) => setNumberValue(e.target.value)} />
        )}
        {kind === 'boolean' && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={boolValue} onChange={(e) => setBoolValue(e.target.checked)} />
            {boolValue ? 'Enabled' : 'Disabled'}
          </label>
        )}
        {kind === 'json' && (
          <textarea
            className="input font-mono text-xs"
            rows={4}
            value={jsonValue}
            onChange={(e) => setJsonValue(e.target.value)}
          />
        )}
      </Field>

      {(jsonError || error) && <p className="text-sm text-rose-600">{jsonError || error}</p>}
    </div>
  )
}

export function Settings() {
  const qc = useQueryClient()
  const [newKey, setNewKey] = useState('')
  const [addingCustom, setAddingCustom] = useState(false)

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => unwrap<SettingRecord[]>(api.get('/admin/settings')),
  })

  const saveMutation = useMutation({
    mutationFn: ({ key, value, description }: { key: string; value: unknown; description?: string }) =>
      unwrap<SettingRecord>(api.put(`/admin/settings/${key}`, { value, description })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-settings'] })
      setAddingCustom(false)
      setNewKey('')
    },
  })

  if (settingsQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dealership Settings" subtitle="Application-wide configuration values." />
        <LoadingState label="Loading settings…" />
      </div>
    )
  }

  if (settingsQuery.error) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dealership Settings" subtitle="Application-wide configuration values." />
        <ErrorState message={(settingsQuery.error as ApiRequestError).message} />
      </div>
    )
  }

  const existing = settingsQuery.data ?? []
  const existingByKey = new Map(existing.map((s) => [s.key, s]))

  const suggestedRows = Object.entries(SUGGESTED_DEFAULTS).map(([key, def]) => {
    const saved = existingByKey.get(key)
    return {
      key,
      isNew: !saved,
      kind: def.kind,
      value: saved ? saved.value : def.defaultValue,
      description: saved ? (saved.description ?? '') : def.description,
    }
  })

  const customRows = existing
    .filter((s) => !(s.key in SUGGESTED_DEFAULTS))
    .map((s) => ({
      key: s.key,
      isNew: false,
      kind: guessKind(s.value),
      value: s.value,
      description: s.description ?? '',
    }))

  const rows = [...suggestedRows, ...customRows]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dealership Settings"
        subtitle="Application-wide configuration values, stored as key/value pairs."
        actions={
          <button className="btn btn-secondary" onClick={() => setAddingCustom(true)}>
            Add Setting
          </button>
        }
      />

      <div className="space-y-3">
        {rows.map((row) => (
          <SettingRow
            key={row.key}
            settingKey={row.key}
            initialValue={row.value}
            initialDescription={row.description}
            kind={row.kind}
            isNew={row.isNew}
            saving={saveMutation.isPending && saveMutation.variables?.key === row.key}
            error={
              saveMutation.isError && saveMutation.variables?.key === row.key
                ? (saveMutation.error as ApiRequestError).message
                : undefined
            }
            onSave={(value, description) => saveMutation.mutate({ key: row.key, value, description })}
          />
        ))}
      </div>

      {addingCustom && (
        <div className="card space-y-3 p-4">
          <h2 className="font-medium text-slate-900">New Setting</h2>
          <Field label="Key">
            <input
              className="input font-mono"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="e.g. lowStockAlertThreshold"
            />
          </Field>
          <p className="text-xs text-slate-500">
            Enter the key, save, then edit its value below once it appears in the list.
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn btn-secondary" onClick={() => setAddingCustom(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!newKey.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate({ key: newKey.trim(), value: null, description: '' })}
            >
              Create
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
