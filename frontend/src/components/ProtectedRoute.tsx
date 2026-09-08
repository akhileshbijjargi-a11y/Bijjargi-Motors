import { Navigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'

export function ProtectedRoute({ permission, children }: { permission?: string[]; children: ReactNode }) {
  const { user, hasPermission } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (permission && !hasPermission(...permission)) {
    return (
      <div className="card p-10 text-center text-slate-500">
        You don't have permission to view this page. Contact your Super Admin if you believe this is a mistake.
      </div>
    )
  }
  return <>{children}</>
}
