export interface NavItem {
  label: string
  path: string
  /** User needs at least one of these permissions to see this item. */
  permission?: string[]
}

export interface NavSection {
  label: string
  items: NavItem[]
}

// Mirrors PRD section 6. Two intentional simplifications vs. the literal
// PRD nav tree, both because there is no backing endpoint yet (Phase 2):
//  - "Imports > Transaction Import" is omitted (only CDMS Vehicle + Parts
//    Stock import exist).
//  - "Administration > Dealership Settings" edits the generic key/value
//    Setting store (ageing threshold, negative-inventory toggle), not a
//    dedicated dealership-profile form — there is no such endpoint.
export const NAV: NavSection[] = [
  {
    label: '',
    items: [{ label: 'Dashboard', path: '/', permission: ['dashboard:read'] }],
  },
  {
    label: 'Vehicles',
    items: [
      { label: 'Vehicle Inventory', path: '/vehicles', permission: ['vehicles:read'] },
      { label: 'Stockyard', path: '/vehicles/stockyard', permission: ['vehicles:read'] },
      { label: 'Physical Verification', path: '/vehicles/verification', permission: ['vehicles:read'] },
      { label: 'Vehicle Reconciliation', path: '/vehicles/reconciliation', permission: ['vehicle_reconciliation:read'] },
      { label: 'Vehicle Ageing', path: '/reports/vehicle-ageing', permission: ['reports:read'] },
    ],
  },
  {
    label: 'Spare Parts',
    items: [
      { label: 'Parts Inventory', path: '/parts', permission: ['parts:read'] },
      { label: 'Receipts', path: '/parts/receipts', permission: ['parts:read'] },
      { label: 'Retail / Issues', path: '/parts/issues', permission: ['parts:read'] },
      { label: 'Returns', path: '/parts/returns', permission: ['parts:read'] },
      { label: 'Stock Adjustments', path: '/parts/adjustments', permission: ['parts:read'] },
      { label: 'Physical Stock Count', path: '/parts/counts', permission: ['parts:read'] },
      { label: 'Parts Reconciliation', path: '/parts/reconciliation', permission: ['parts_reconciliation:read'] },
    ],
  },
  {
    label: 'Reconciliation',
    items: [
      { label: 'Open Variances', path: '/reconciliation/exceptions', permission: ['vehicle_reconciliation:read', 'parts_reconciliation:read'] },
    ],
  },
  {
    label: 'Reports',
    items: [
      { label: 'Vehicle Stock', path: '/reports/vehicle-stock', permission: ['reports:read'] },
      { label: 'Physical vs CDMS', path: '/reports/physical-vs-cdms', permission: ['reports:read'] },
      { label: 'Parts Stock', path: '/reports/parts-stock', permission: ['reports:read'] },
      { label: 'Parts Movement', path: '/reports/parts-movement', permission: ['reports:read'] },
      { label: 'Low Stock', path: '/reports/low-stock', permission: ['reports:read'] },
      { label: 'Management Summary', path: '/reports/management-summary', permission: ['reports:read'] },
      { label: 'Audit', path: '/admin/audit-logs', permission: ['admin:audit'] },
    ],
  },
  {
    label: 'Imports',
    items: [
      { label: 'CDMS Vehicle Import', path: '/imports/cdms-vehicle', permission: ['imports:write'] },
      { label: 'Parts Stock Import', path: '/imports/parts-stock', permission: ['imports:write'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Users', path: '/admin/users', permission: ['admin:users'] },
      { label: 'Roles', path: '/admin/roles', permission: ['admin:roles'] },
      { label: 'Dealership Settings', path: '/admin/settings', permission: ['admin:settings'] },
      { label: 'Stockyard Locations', path: '/admin/stockyard-locations', permission: ['stockyard:manage'] },
      { label: 'Part Categories', path: '/admin/part-categories', permission: ['parts:write'] },
      { label: 'Audit Logs', path: '/admin/audit-logs', permission: ['admin:audit'] },
    ],
  },
]
