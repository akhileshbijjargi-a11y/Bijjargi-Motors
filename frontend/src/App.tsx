import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { useAuth } from './context/AuthContext'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'

import { VehicleList } from './pages/vehicles/VehicleList'
import { VehicleDetail } from './pages/vehicles/VehicleDetail'
import { Stockyard } from './pages/vehicles/Stockyard'
import { Verification } from './pages/vehicles/Verification'
import { VehicleReconciliation } from './pages/vehicles/VehicleReconciliation'

import { PartList } from './pages/parts/PartList'
import { PartDetail } from './pages/parts/PartDetail'
import { Receipts } from './pages/parts/Receipts'
import { Issues } from './pages/parts/Issues'
import { Returns } from './pages/parts/Returns'
import { Adjustments } from './pages/parts/Adjustments'
import { StockCounts } from './pages/parts/StockCounts'
import { StockCountDetail } from './pages/parts/StockCountDetail'
import { PartsReconciliation } from './pages/parts/PartsReconciliation'

import { OpenVariances } from './pages/reconciliation/OpenVariances'

import { VehicleStockReport } from './pages/reports/VehicleStockReport'
import { VehicleAgeingReport } from './pages/reports/VehicleAgeingReport'
import { PhysicalVsCdmsReport } from './pages/reports/PhysicalVsCdmsReport'
import { PartsStockReport } from './pages/reports/PartsStockReport'
import { PartsMovementReport } from './pages/reports/PartsMovementReport'
import { LowStockReport } from './pages/reports/LowStockReport'
import { ManagementSummaryReport } from './pages/reports/ManagementSummaryReport'

import { CdmsVehicleImport } from './pages/imports/CdmsVehicleImport'
import { PartsStockImport } from './pages/imports/PartsStockImport'

import { Users } from './pages/admin/Users'
import { Roles } from './pages/admin/Roles'
import { Settings } from './pages/admin/Settings'
import { PartCategories } from './pages/admin/PartCategories'
import { AuditLogs } from './pages/admin/AuditLogs'

export default function App() {
  const { user } = useAuth()

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />

        <Route
          path="vehicles"
          element={
            <ProtectedRoute permission={['vehicles:read']}>
              <VehicleList />
            </ProtectedRoute>
          }
        />
        <Route
          path="vehicles/:id"
          element={
            <ProtectedRoute permission={['vehicles:read']}>
              <VehicleDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="vehicles/stockyard"
          element={
            <ProtectedRoute permission={['vehicles:read']}>
              <Stockyard />
            </ProtectedRoute>
          }
        />
        <Route
          path="vehicles/verification"
          element={
            <ProtectedRoute permission={['vehicles:read']}>
              <Verification />
            </ProtectedRoute>
          }
        />
        <Route
          path="vehicles/reconciliation"
          element={
            <ProtectedRoute permission={['vehicle_reconciliation:read']}>
              <VehicleReconciliation />
            </ProtectedRoute>
          }
        />

        <Route
          path="parts"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <PartList />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/:id"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <PartDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/receipts"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <Receipts />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/issues"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <Issues />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/returns"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <Returns />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/adjustments"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <Adjustments />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/counts"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <StockCounts />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/counts/:id"
          element={
            <ProtectedRoute permission={['parts:read']}>
              <StockCountDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="parts/reconciliation"
          element={
            <ProtectedRoute permission={['parts_reconciliation:read']}>
              <PartsReconciliation />
            </ProtectedRoute>
          }
        />

        <Route
          path="reconciliation/exceptions"
          element={
            <ProtectedRoute permission={['vehicle_reconciliation:read', 'parts_reconciliation:read']}>
              <OpenVariances />
            </ProtectedRoute>
          }
        />

        <Route
          path="reports/vehicle-stock"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <VehicleStockReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/vehicle-ageing"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <VehicleAgeingReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/physical-vs-cdms"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <PhysicalVsCdmsReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/parts-stock"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <PartsStockReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/parts-movement"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <PartsMovementReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/low-stock"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <LowStockReport />
            </ProtectedRoute>
          }
        />
        <Route
          path="reports/management-summary"
          element={
            <ProtectedRoute permission={['reports:read']}>
              <ManagementSummaryReport />
            </ProtectedRoute>
          }
        />

        <Route
          path="imports/cdms-vehicle"
          element={
            <ProtectedRoute permission={['imports:write']}>
              <CdmsVehicleImport />
            </ProtectedRoute>
          }
        />
        <Route
          path="imports/parts-stock"
          element={
            <ProtectedRoute permission={['imports:write']}>
              <PartsStockImport />
            </ProtectedRoute>
          }
        />

        <Route
          path="admin/users"
          element={
            <ProtectedRoute permission={['admin:users']}>
              <Users />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/roles"
          element={
            <ProtectedRoute permission={['admin:roles']}>
              <Roles />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/settings"
          element={
            <ProtectedRoute permission={['admin:settings']}>
              <Settings />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/stockyard-locations"
          element={
            <ProtectedRoute permission={['stockyard:manage']}>
              <Stockyard />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/part-categories"
          element={
            <ProtectedRoute permission={['parts:write']}>
              <PartCategories />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/audit-logs"
          element={
            <ProtectedRoute permission={['admin:audit']}>
              <AuditLogs />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
