import { NavLink } from 'react-router-dom'
import clsx from 'clsx'
import { NAV } from '../../config/nav'
import { useAuth } from '../../context/AuthContext'

export function Sidebar() {
  const { hasPermission } = useAuth()

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-4">
        <div className="text-sm font-semibold text-slate-900">Tata Motors Dealership</div>
        <div className="text-xs text-slate-400">Inventory Control</div>
      </div>
      <nav className="flex-1 space-y-5 px-3 py-4">
        {NAV.map((section) => {
          const items = section.items.filter((item) => !item.permission || hasPermission(...item.permission))
          if (items.length === 0) return null
          return (
            <div key={section.label || 'root'}>
              {section.label && (
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {section.label}
                </div>
              )}
              <div className="space-y-0.5">
                {items.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.path === '/'}
                    className={({ isActive }) =>
                      clsx(
                        'block rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
                        isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100',
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          )
        })}
      </nav>
    </aside>
  )
}
