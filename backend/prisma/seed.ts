import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_ROLES } from "../src/lib/permissions.js";

const prisma = new PrismaClient();

const DEFAULT_VEHICLE_STATUSES = [
  "IN_STOCK",
  "BOOKED",
  "ALLOCATED",
  "READY_FOR_DELIVERY",
  "DELIVERED",
  "DEMO",
  "DISPLAY",
  "TRANSFER_PENDING",
  "TRANSFERRED",
  "IN_TRANSIT",
  "HOLD",
  "MISSING",
];

async function main() {
  console.log("Seeding core reference data...");

  const dealership = await prisma.dealership.upsert({
    where: { code: "DLR-001" },
    create: { code: "DLR-001", name: "Tata Motors Authorised Dealership" },
    update: {},
  });

  for (const [name, config] of Object.entries(DEFAULT_ROLES)) {
    const role = await prisma.role.upsert({
      where: { name },
      create: { name, description: config.description, isSystem: true },
      update: { description: config.description },
    });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: config.permissions.map((permission) => ({ roleId: role.id, permission })),
    });
  }

  for (const code of DEFAULT_VEHICLE_STATUSES) {
    await prisma.vehicleStatusOption.upsert({
      where: { code },
      create: { code, label: code.replace(/_/g, " "), isSystem: true },
      update: {},
    });
  }

  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  const adminPasswordHash = await bcrypt.hash("Admin@12345", 12);
  await prisma.user.upsert({
    where: { email: "admin@dealership.local" },
    create: {
      email: "admin@dealership.local",
      name: "System Administrator",
      passwordHash: adminPasswordHash,
      roleId: superAdminRole.id,
      dealershipId: dealership.id,
    },
    update: {},
  });

  console.log("Core seed complete.");
  console.log("  Login: admin@dealership.local / Admin@12345");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
