import type { Prisma, PrismaClient } from "@prisma/client";

type Tx = PrismaClient | Prisma.TransactionClient;

export interface AuditEntry {
  userId?: string | null;
  role?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
  sessionInfo?: string | null;
}

// Every inventory-changing (or otherwise sensitive) action must go through
// this helper so there is always a User + Timestamp + Reason on record —
// see PRD section 31.
export async function writeAuditLog(tx: Tx, entry: AuditEntry) {
  await tx.auditLog.create({
    data: {
      userId: entry.userId ?? null,
      role: entry.role ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      oldValue: entry.oldValue === undefined ? undefined : (entry.oldValue as Prisma.InputJsonValue),
      newValue: entry.newValue === undefined ? undefined : (entry.newValue as Prisma.InputJsonValue),
      reason: entry.reason ?? null,
      ipAddress: entry.ipAddress ?? null,
      sessionInfo: entry.sessionInfo ?? null,
    },
  });
}
