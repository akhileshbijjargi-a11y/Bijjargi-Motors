import { prisma } from "./prisma.js";
import { AppError } from "./errors.js";

let cachedDealershipId: string | null = null;

// PRD section 63: the architecture is multi-dealership ready, but the MVP
// operates against a single seeded dealership. Every module that scopes
// records by dealership resolves it through here so a future multi-tenant
// mode only needs to change this one function (e.g. resolve from req.user).
export async function getDefaultDealershipId(): Promise<string> {
  if (cachedDealershipId) return cachedDealershipId;
  const dealership = await prisma.dealership.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" } });
  if (!dealership) {
    throw new AppError(500, "No dealership is configured. Run the database seed first.", "NO_DEALERSHIP");
  }
  cachedDealershipId = dealership.id;
  return cachedDealershipId;
}
