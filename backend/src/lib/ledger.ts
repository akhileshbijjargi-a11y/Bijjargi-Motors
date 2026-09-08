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

  const part = await tx.part.findUnique({ where: { id: input.partId } });
  if (!part) throw new AppError(404, "Part could not be found", "PART_NOT_FOUND");

  const newBalance = part.systemStock + input.quantity;
  const allowNegative = input.allowNegative ?? env.allowNegativeInventory;
  if (newBalance < 0 && !allowNegative) {
    throw new AppError(
      422,
      `Insufficient stock for part ${part.partNumber}: available ${part.systemStock}, requested ${-input.quantity}`,
      "NEGATIVE_INVENTORY",
    );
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

  await tx.part.update({
    where: { id: input.partId },
    data: { systemStock: newBalance },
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
