import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { postPartTransaction, recomputeBalanceFromLedger } from "../../src/lib/ledger.js";
import { AppError } from "../../src/lib/errors.js";
import { uid } from "../helpers/http.js";

let userId: string;
let dealershipId: string;

async function newPart(opening = 0) {
  const part = await prisma.part.create({
    data: { partNumber: uid("LED-"), description: "Ledger test part", dealershipId },
  });
  if (opening > 0) {
    await postPartTransaction(prisma, { partId: part.id, type: "OPENING", quantity: opening, userId });
  }
  return part;
}

const stockOf = async (partId: string) => (await prisma.part.findUniqueOrThrow({ where: { id: partId } })).systemStock;

async function expectAppError(promise: Promise<unknown>, status: number, code: string) {
  const err = await promise.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
  expect((err as AppError).code).toBe(code);
}

beforeAll(async () => {
  userId = (await prisma.user.findUniqueOrThrow({ where: { email: "admin@dealership.local" } })).id;
  dealershipId = (await prisma.dealership.findFirstOrThrow()).id;
});

describe("inventory ledger (PRD sections 44-45)", () => {
  it("reproduces the PRD worked example: 420 opening + 100 receipt - 32 retail = 488", async () => {
    const part = await newPart(420);
    await postPartTransaction(prisma, { partId: part.id, type: "RECEIPT", quantity: 100, userId });
    await postPartTransaction(prisma, { partId: part.id, type: "RETAIL", quantity: -32, userId });

    expect(await stockOf(part.id)).toBe(488);

    const rows = await prisma.partTransaction.findMany({ where: { partId: part.id }, orderBy: { occurredAt: "asc" } });
    expect(rows.map((r) => r.type)).toEqual(["OPENING", "RECEIPT", "RETAIL"]);
    expect(rows.map((r) => r.balanceAfter)).toEqual([420, 520, 488]);
    expect(rows.map((r) => [r.quantityIn, r.quantityOut])).toEqual([
      [420, 0],
      [100, 0],
      [0, 32],
    ]);
  });

  it("keeps the Part.systemStock cache equal to the balance rebuilt from the ledger", async () => {
    const part = await newPart(50);
    for (const q of [10, -5, 20, -30, 7]) {
      await postPartTransaction(prisma, { partId: part.id, type: q > 0 ? "RECEIPT" : "WORKSHOP_ISSUE", quantity: q, userId });
    }
    expect(await recomputeBalanceFromLedger(prisma, part.id)).toBe(52);
    expect(await stockOf(part.id)).toBe(52);
  });

  it("blocks negative inventory with 422 NEGATIVE_INVENTORY and records nothing", async () => {
    const part = await newPart(10);
    await expectAppError(
      postPartTransaction(prisma, { partId: part.id, type: "RETAIL", quantity: -11, userId }),
      422,
      "NEGATIVE_INVENTORY",
    );
    expect(await stockOf(part.id)).toBe(10);
    expect(await prisma.partTransaction.count({ where: { partId: part.id } })).toBe(1);
  });

  it("allows issuing exactly the available stock down to zero", async () => {
    const part = await newPart(10);
    await postPartTransaction(prisma, { partId: part.id, type: "RETAIL", quantity: -10, userId });
    expect(await stockOf(part.id)).toBe(0);
  });

  it("permits negative stock only when explicitly overridden", async () => {
    const part = await newPart(5);
    await postPartTransaction(prisma, { partId: part.id, type: "ADJUSTMENT", quantity: -8, userId, allowNegative: true });
    expect(await stockOf(part.id)).toBe(-3);
  });

  it("rejects a zero-quantity transaction", async () => {
    const part = await newPart(5);
    await expectAppError(postPartTransaction(prisma, { partId: part.id, type: "ADJUSTMENT", quantity: 0, userId }), 400, "ZERO_QUANTITY");
  });

  it("rejects a transaction for an unknown part", async () => {
    await expectAppError(
      postPartTransaction(prisma, { partId: "does-not-exist", type: "RECEIPT", quantity: 1, userId }),
      404,
      "PART_NOT_FOUND",
    );
  });

  it("rolls the ledger row and the stock change back together when the surrounding transaction fails", async () => {
    const part = await newPart(20);
    await expect(
      prisma.$transaction(async (tx) => {
        await postPartTransaction(tx, { partId: part.id, type: "RECEIPT", quantity: 15, userId });
        throw new Error("simulated failure after posting");
      }),
    ).rejects.toThrow("simulated failure");

    expect(await stockOf(part.id)).toBe(20);
    expect(await prisma.partTransaction.count({ where: { partId: part.id } })).toBe(1);
  });

  it("never lets concurrent issues oversell stock or lose updates", async () => {
    const part = await newPart(100);
    // 10 parallel issues of 20 against a stock of 100: exactly 5 can succeed.
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        prisma.$transaction((tx) => postPartTransaction(tx, { partId: part.id, type: "RETAIL", quantity: -20, userId })),
      ),
    );

    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];

    expect(succeeded).toBe(5);
    expect(failed).toHaveLength(5);
    for (const f of failed) expect((f.reason as AppError).code).toBe("NEGATIVE_INVENTORY");

    expect(await stockOf(part.id)).toBe(0);
    expect(await recomputeBalanceFromLedger(prisma, part.id)).toBe(0);

    // Every ledger row's running balance must be consistent with its predecessor.
    const rows = await prisma.partTransaction.findMany({ where: { partId: part.id }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] });
    expect(rows.map((r) => r.balanceAfter).sort((a, b) => b - a)).toEqual([100, 80, 60, 40, 20, 0]);
  });
});
