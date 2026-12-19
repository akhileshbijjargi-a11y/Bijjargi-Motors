import type { Prisma, PrismaClient, PartTransactionType } from "@prisma/client";
import { AppError } from "./errors.js";
import { env } from "../config/env.js";

type Tx = PrismaClient | Prisma.TransactionClient;

export interface PostPartTransactionInput {
  partId: string;
  type: PartTransactionType;
  /** Signed quantity: positive = stock in, negative = stock out. Never zero. */
  quantity: number;
  userId: string;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  reason?: string;
  remarks?: string;
  allowNegative?: boolean;
}

// The ONLY place inventory quantities are allowed to change. Every call
// appends an immutable ledger row and updates the Part.systemStock cache in
// the same transaction — see PRD sections 44/45 ("do not store only the
// current quantity; maintain transaction history").
export async function postPartTransaction(tx: Tx, input: PostPartTransactionInput) {
  if (input.quantity === 0) {
    throw new AppError(400, "Transaction quantity must not be zero", "ZERO_QUANTITY");
  }

  const part = await tx.part.findUnique({ where: { id: input.partId }, select: { partNumber: true } });
  if (!part) throw new AppError(404, "Part could not be found", "PART_NOT_FOUND");

  const allowNegative = input.allowNegative ?? env.allowNegativeInventory;

  // The balance must never be computed in JavaScript from a stale read: two
  // concurrent issues would both see the same stock and both succeed
  // (overselling, and a lost update on the cache). Instead the change is a
  // single atomic UPDATE. Postgres takes a row lock, so concurrent postings
  // for one part serialise, and the guard in the WHERE clause is re-checked
  // against the *current* value once the lock is acquired.
  let newBalance: number;
  if (input.quantity < 0 && !allowNegative) {
    const guarded = await tx.part.updateMany({
      where: { id: input.partId, systemStock: { gte: -input.quantity } },
      data: { systemStock: { increment: input.quantity } },
    });
    if (guarded.count === 0) {
      const current = await tx.part.findUniqueOrThrow({ where: { id: input.partId }, select: { systemStock: true } });
      throw new AppError(
        422,
        `Insufficient stock for part ${part.partNumber}: available ${current.systemStock}, requested ${-input.quantity}`,
        "NEGATIVE_INVENTORY",
      );
    }
    // We still hold the row lock from the UPDATE, so this read is our own value.
    newBalance = (await tx.part.findUniqueOrThrow({ where: { id: input.partId }, select: { systemStock: true } })).systemStock;
  } else {
    const updated = await tx.part.update({
      where: { id: input.partId },
      data: { systemStock: { increment: input.quantity } },
      select: { systemStock: true },
    });
    newBalance = updated.systemStock;
  }

  const quantityIn = input.quantity > 0 ? input.quantity : 0;
  const quantityOut = input.quantity < 0 ? -input.quantity : 0;

  const transaction = await tx.partTransaction.create({
    data: {
      partId: input.partId,
      type: input.type,
      quantityIn,
      quantityOut,
      balanceAfter: newBalance,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      referenceNumber: input.referenceNumber,
      userId: input.userId,
      reason: input.reason,
      remarks: input.remarks,
    },
  });

  return transaction;
}

// Rebuilds a part's balance purely from the ledger — used to verify the
// Part.systemStock cache is trustworthy (PRD section 44).
export async function recomputeBalanceFromLedger(tx: Tx, partId: string): Promise<number> {
  const rows = await tx.partTransaction.findMany({
    where: { partId },
    orderBy: { occurredAt: "asc" },
    select: { quantityIn: true, quantityOut: true },
  });
  return rows.reduce((balance, row) => balance + row.quantityIn - row.quantityOut, 0);
}
