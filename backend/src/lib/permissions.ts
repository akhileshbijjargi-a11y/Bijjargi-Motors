// Central permission-key registry. Roles are stored in the database
// (Role / RolePermission tables) so a Super Admin can add custom roles at
// runtime, but the set of *keys* the application understands is fixed here.
export const PERMISSIONS = [
  "dashboard:read",

  "vehicles:read",
  "vehicles:write",
  "vehicles:move",
  "vehicles:verify",
  "stockyard:manage",
  "vehicle_reconciliation:read",
  "vehicle_reconciliation:write",

  "parts:read",
  "parts:write",
  "parts_receipts:write",
  "parts_receipts:approve",
  "parts_issues:write",
  "parts_returns:write",
  "parts_adjustments:write",
  "parts_adjustments:approve",
  "parts_counts:write",
  "parts_reconciliation:read",
  "parts_reconciliation:write",

  "reports:read",
  "reports:export",
  "imports:write",

  "admin:users",
  "admin:roles",
  "admin:settings",
  "admin:audit",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

// Default seed roles. These are the seven roles from the PRD (section 5).
// A Super Admin can add further roles/permissions later via the admin API —
// this table is only the starting configuration.
export const DEFAULT_ROLES: Record<string, { description: string; permissions: Permission[] }> = {
  SUPER_ADMIN: {
    description: "Full system access",
    permissions: [...PERMISSIONS],
  },
  DEALERSHIP_MANAGEMENT: {
    description: "Read-only visibility across dashboard, inventory, reconciliation and reports",
    permissions: [
      "dashboard:read",
      "vehicles:read",
      "vehicle_reconciliation:read",
      "parts:read",
      "parts_reconciliation:read",
      "reports:read",
      "reports:export",
    ],
  },
  PARTS_MANAGER: {
    description: "Full spare-parts control including approvals",
    permissions: [
      "dashboard:read",
      "parts:read",
      "parts:write",
      "parts_receipts:write",
      "parts_receipts:approve",
      "parts_issues:write",
      "parts_returns:write",
      "parts_adjustments:write",
      "parts_adjustments:approve",
      "parts_counts:write",
      "parts_reconciliation:read",
      "parts_reconciliation:write",
      "reports:read",
      "reports:export",
      "imports:write",
    ],
  },
  PARTS_EXECUTIVE: {
    description: "Records receipts/issues/returns and physical counts; cannot approve",
    permissions: [
      "dashboard:read",
      "parts:read",
      "parts_receipts:write",
      "parts_issues:write",
      "parts_returns:write",
      "parts_counts:write",
      "parts_reconciliation:read",
    ],
  },
  STOCKYARD_MANAGER: {
    description: "Vehicle inventory, movement, verification and stockyard locations",
    permissions: [
      "dashboard:read",
      "vehicles:read",
      "vehicles:write",
      "vehicles:move",
      "vehicles:verify",
      "stockyard:manage",
      "vehicle_reconciliation:read",
      "vehicle_reconciliation:write",
      "reports:read",
      "imports:write",
    ],
  },
  SALES_MANAGER: {
    description: "Read-only vehicle status, booking, delivery and ageing",
    permissions: ["dashboard:read", "vehicles:read", "reports:read"],
  },
  AUDITOR: {
    description: "Reports, transaction history, audit trail, reconciliation and export",
    permissions: [
      "dashboard:read",
      "vehicles:read",
      "vehicle_reconciliation:read",
      "parts:read",
      "parts_reconciliation:read",
      "reports:read",
      "reports:export",
      "admin:audit",
    ],
  },
};
