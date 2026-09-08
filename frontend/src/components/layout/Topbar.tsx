import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { api } from '../../lib/api'

interface SearchResults {
  vehicles: { id: string; vin: string; model: string; status: string }[]
  parts: { id: string; partNumber: string; description: string }[]
}

export function Topbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [open, setOpen] = useState(false)

  async function onSearch(value: string) {
    setQ(value)
    if (value.trim().length < 2) {
      setResults(null)
      setOpen(false)
      return
    }
    const res = await api.get('/search', { params: { q: value } })
    setResults(res.data.data)
    setOpen(true)
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
      <div className="relative w-96 max-w-full">
        <input
          className="input"
          placeholder="Search VIN, chassis number, part number…"
          value={q}
          onChange={(e) => onSearch(e.target.value)}
          onFocus={() => q.length >= 2 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {open && results && (results.vehicles.length > 0 || results.parts.length > 0) && (
          <div className="absolute z-40 mt-1 w-full rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {results.vehicles.map((v) => (
              <button
                key={v.id}
                className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                onMouseDown={() => navigate(`/vehicles/${v.id}`)}
              >
                <span className="font-medium">{v.vin}</span> — {v.model} · {v.status}
              </button>
            ))}
            {results.parts.map((p) => (
              <button
                key={p.id}
                className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                onMouseDown={() => navigate(`/parts/${p.id}`)}
              >
                <span className="font-medium">{p.partNumber}</span> — {p.description}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="text-right text-sm">
          <div className="font-medium text-slate-900">{user?.name}</div>
          <div className="text-xs text-slate-400">{user?.roleName.replace(/_/g, ' ')}</div>
        </div>
        <button className="btn btn-secondary" onClick={logout}>
          Log out
        </button>
      </div>
    </header>
  )
}
