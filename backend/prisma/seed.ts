import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_ROLES } from "../src/lib/permissions.js";
import { postPartTransaction } from "../src/lib/ledger.js";
import { generateReferenceNumber } from "../src/lib/refNumber.js";
import { runVehicleReconciliation } from "../src/modules/reconciliation/engine.js";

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

// ---------------------------------------------------------------------------
// Small RNG / formatting helpers (no external faker dependency)
// ---------------------------------------------------------------------------

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: readonly T[]): T {
  return arr[randInt(0, arr.length - 1)];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pad(n: number, len: number): string {
  return String(n).padStart(len, "0");
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86400000);
}

function makeVin(seq: number): string {
  return `MAT${pad(seq, 14)}`; // 17 chars total
}

function randomRegistrationNumber(): string {
  const states = ["MH", "KA", "DL", "GJ", "TN", "UP", "RJ", "MP"];
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const l1 = letters[randInt(0, letters.length - 1)];
  const l2 = letters[randInt(0, letters.length - 1)];
  return `${pick(states)}${pad(randInt(1, 60), 2)}${l1}${l2}${randInt(1000, 9999)}`;
}

const FIRST_NAMES = ["Rohan", "Priya", "Amit", "Sneha", "Vikram", "Anita", "Suresh", "Kavita", "Manoj", "Deepa", "Arjun", "Pooja"];
const LAST_NAMES = ["Sharma", "Patil", "Reddy", "Iyer", "Kulkarni", "Nair", "Gupta", "Mehta", "Chauhan", "Bose"];
function randomCustomerName(): string {
  return `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
}

async function main() {
  const now = new Date();

  // ---------------------------------------------------------------------
  // 1. CORE REFERENCE SEEDING (preserved from the original seed — do not
  //    remove or restructure; this section must stay upsert-safe).
  // ---------------------------------------------------------------------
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
  const admin = await prisma.user.upsert({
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

  // ---------------------------------------------------------------------
  // 2. DEMO USERS — one per remaining role, for realistic authorship
  //    spread across receipts/issues/adjustments/verifications.
  // ---------------------------------------------------------------------
  console.log("\nSeeding demo users...");

  const demoUserDefs: Array<{ email: string; name: string; role: string }> = [
    { email: "manager@dealership.local", name: "Priya Sharma", role: "DEALERSHIP_MANAGEMENT" },
    { email: "parts.manager@dealership.local", name: "Ramesh Kulkarni", role: "PARTS_MANAGER" },
    { email: "parts.exec1@dealership.local", name: "Sunil Yadav", role: "PARTS_EXECUTIVE" },
    { email: "parts.exec2@dealership.local", name: "Anita Desai", role: "PARTS_EXECUTIVE" },
    { email: "stockyard.manager@dealership.local", name: "Vikram Singh", role: "STOCKYARD_MANAGER" },
    { email: "sales.manager@dealership.local", name: "Neha Joshi", role: "SALES_MANAGER" },
    { email: "auditor@dealership.local", name: "Rajesh Iyer", role: "AUDITOR" },
  ];
  const demoPasswordHash = await bcrypt.hash("Demo@12345", 12);
  const roleIdByName = new Map<string, string>();
  for (const roleName of Object.keys(DEFAULT_ROLES)) {
    const r = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    roleIdByName.set(roleName, r.id);
  }

  const usersByEmail = new Map<string, { id: string; name: string; email: string }>();
  usersByEmail.set(admin.email, admin);
  for (const def of demoUserDefs) {
    const user = await prisma.user.create({
      data: {
        email: def.email,
        name: def.name,
        passwordHash: demoPasswordHash,
        roleId: roleIdByName.get(def.role)!,
        dealershipId: dealership.id,
      },
    });
    usersByEmail.set(def.email, user);
  }
  const manager = usersByEmail.get("manager@dealership.local")!;
  const partsManager = usersByEmail.get("parts.manager@dealership.local")!;
  const partsExec1 = usersByEmail.get("parts.exec1@dealership.local")!;
  const partsExec2 = usersByEmail.get("parts.exec2@dealership.local")!;
  const stockyardManager = usersByEmail.get("stockyard.manager@dealership.local")!;
  const auditor = usersByEmail.get("auditor@dealership.local")!;
  void manager;
  void auditor;

  console.log(`  Created ${demoUserDefs.length} demo users (password: Demo@12345)`);

  // ---------------------------------------------------------------------
  // 3. VEHICLE MODELS
  // ---------------------------------------------------------------------
  console.log("\nSeeding vehicle models...");

  const VEHICLE_MODEL_DEFS: Array<{
    name: string;
    vehicleClass: "CV" | "PV";
    variants: Array<{ variant: string; fuelType: string; transmission: string }>;
  }> = [
    {
      name: "Tata Prima",
      vehicleClass: "CV",
      variants: [
        { variant: "3530.K", fuelType: "Diesel", transmission: "Manual" },
        { variant: "4923.S", fuelType: "Diesel", transmission: "Manual" },
      ],
    },
    {
      name: "Tata Intra",
      vehicleClass: "CV",
      variants: [
        { variant: "V10", fuelType: "Diesel", transmission: "Manual" },
        { variant: "V30", fuelType: "Diesel", transmission: "Manual" },
      ],
    },
    {
      name: "Tata Ultra",
      vehicleClass: "CV",
      variants: [
        { variant: "T.16", fuelType: "Diesel", transmission: "Manual" },
        { variant: "T.14", fuelType: "Diesel", transmission: "Manual" },
      ],
    },
    {
      name: "Tata Ace",
      vehicleClass: "CV",
      variants: [
        { variant: "Gold Diesel", fuelType: "Diesel", transmission: "Manual" },
        { variant: "Gold Petrol", fuelType: "Petrol", transmission: "Manual" },
        { variant: "EV", fuelType: "EV", transmission: "Automatic" },
      ],
    },
    {
      name: "Tata Nexon",
      vehicleClass: "PV",
      variants: [
        { variant: "XZ+", fuelType: "Petrol", transmission: "Manual" },
        { variant: "XM", fuelType: "Diesel", transmission: "Manual" },
        { variant: "EV", fuelType: "EV", transmission: "Automatic" },
      ],
    },
    {
      name: "Tata Harrier",
      vehicleClass: "PV",
      variants: [
        { variant: "XZ", fuelType: "Diesel", transmission: "Manual" },
        { variant: "XT", fuelType: "Diesel", transmission: "Automatic" },
      ],
    },
    {
      name: "Tata Safari",
      vehicleClass: "PV",
      variants: [
        { variant: "XZA", fuelType: "Diesel", transmission: "Automatic" },
        { variant: "XT", fuelType: "Diesel", transmission: "Manual" },
      ],
    },
    {
      name: "Tata Punch",
      vehicleClass: "PV",
      variants: [
        { variant: "XZ+", fuelType: "Petrol", transmission: "Manual" },
        { variant: "XM", fuelType: "Petrol", transmission: "Automatic" },
      ],
    },
    {
      name: "Tata Tiago",
      vehicleClass: "PV",
      variants: [
        { variant: "XZ+", fuelType: "Petrol", transmission: "Manual" },
        { variant: "XM", fuelType: "Petrol", transmission: "Manual" },
        { variant: "EV", fuelType: "EV", transmission: "Automatic" },
      ],
    },
  ];

  interface ModelRow {
    id: string;
    name: string;
    variant: string;
    vehicleClass: "CV" | "PV";
    fuelType: string;
    transmission: string;
  }
  const modelRows: ModelRow[] = [];
  for (const def of VEHICLE_MODEL_DEFS) {
    for (const v of def.variants) {
      const created = await prisma.vehicleModel.create({
        data: {
          dealershipId: dealership.id,
          name: def.name,
          variant: v.variant,
          vehicleClass: def.vehicleClass,
          fuelType: v.fuelType,
        },
      });
      modelRows.push({ id: created.id, name: def.name, variant: v.variant, vehicleClass: def.vehicleClass, fuelType: v.fuelType, transmission: v.transmission });
    }
  }
  console.log(`  Created ${modelRows.length} model/variant combinations across ${VEHICLE_MODEL_DEFS.length} models`);

  // ---------------------------------------------------------------------
  // 4. STOCKYARD LOCATIONS — Stockyard -> Zone -> Slot
  // ---------------------------------------------------------------------
  console.log("\nSeeding stockyard locations...");

  const STOCKYARD_DEFS = [
    {
      code: "SY-A",
      name: "Main Stockyard",
      zones: [
        { code: "Z1", name: "CV Zone", slots: 40 },
        { code: "Z2", name: "PV Zone", slots: 40 },
        { code: "Z3", name: "Display Zone", slots: 20 },
      ],
    },
    {
      code: "SY-B",
      name: "Overflow Stockyard",
      zones: [
        { code: "Z1", name: "Overflow Zone 1", slots: 40 },
        { code: "Z2", name: "Overflow Zone 2", slots: 30 },
      ],
    },
  ];

  const allSlotIds: string[] = [];
  for (const syDef of STOCKYARD_DEFS) {
    const stockyard = await prisma.stockyardLocation.create({
      data: { dealershipId: dealership.id, type: "STOCKYARD", code: syDef.code, name: syDef.name },
    });
    for (const zoneDef of syDef.zones) {
      const zoneCode = `${syDef.code}-${zoneDef.code}`;
      const zone = await prisma.stockyardLocation.create({
        data: { dealershipId: dealership.id, type: "ZONE", code: zoneCode, name: zoneDef.name, parentId: stockyard.id },
      });
      for (let s = 1; s <= zoneDef.slots; s++) {
        const slot = await prisma.stockyardLocation.create({
          data: { dealershipId: dealership.id, type: "SLOT", code: `${zoneCode}-S${pad(s, 3)}`, parentId: zone.id },
        });
        allSlotIds.push(slot.id);
      }
    }
  }
  console.log(`  Created ${STOCKYARD_DEFS.length} stockyards, ${STOCKYARD_DEFS.reduce((n, s) => n + s.zones.length, 0)} zones, ${allSlotIds.length} slots`);

  // ---------------------------------------------------------------------
  // 5. VEHICLES — 130 vehicles distributed across models/locations, with
  //    deliberately varied physical/CDMS state to drive a realistic mix of
  //    reconciliation results once runVehicleReconciliation() is called.
  // ---------------------------------------------------------------------
  console.log("\nSeeding vehicles...");

  const VEHICLE_COUNT = 130;
  type VehicleGroup = "UNVERIFIED" | "MATCH_PLAIN" | "MATCH_VARIANT" | "UNEXPECTED" | "STATUS_MISMATCH" | "INVESTIGATE";
  const groupPlan: VehicleGroup[] = shuffle([
    ...Array(20).fill("UNVERIFIED" as VehicleGroup),
    ...Array(87).fill("MATCH_PLAIN" as VehicleGroup),
    ...Array(8).fill("MATCH_VARIANT" as VehicleGroup),
    ...Array(5).fill("UNEXPECTED" as VehicleGroup),
    ...Array(5).fill("STATUS_MISMATCH" as VehicleGroup),
    ...Array(5).fill("INVESTIGATE" as VehicleGroup),
  ]);

  // Round-robin model assignment (shuffled) so every model/variant gets a
  // realistic share of the 130 vehicles.
  const modelCycle: ModelRow[] = [];
  while (modelCycle.length < VEHICLE_COUNT) {
    modelCycle.push(...shuffle([...modelRows]));
  }
  modelCycle.length = VEHICLE_COUNT;

  const slotCycle = shuffle([...allSlotIds]).slice(0, VEHICLE_COUNT);

  const AGE_BUCKET_MIDPOINTS = [15, 45, 75, 105, 150, 200];
  const ageGroupPlan = shuffle(Array.from({ length: VEHICLE_COUNT }, (_, i) => i % 6));

  const COLOURS = ["Pristine White", "Flame Red", "Daytona Grey", "Arizona Blue", "Meteor Bronze", "Calm White", "Opal Green", "Autumn Orange"];
  const MATCH_STATUS_POOL = ["IN_STOCK", "IN_STOCK", "IN_STOCK", "BOOKED", "ALLOCATED", "READY_FOR_DELIVERY", "DEMO", "DISPLAY", "HOLD"];
  const VARIANCE_PHYSICAL = ["FOUND_WRONG_LOCATION", "DAMAGED", "ON_HOLD"] as const;

  interface VehicleRow {
    vin: string;
    chassisNumber: string;
    engineNumber: string;
    registrationNumber: string | undefined;
    dealershipId: string;
    modelId: string;
    variant: string;
    vehicleClass: "CV" | "PV";
    fuelType: string;
    transmission: string;
    colour: string;
    dateReceived: Date;
    source: string;
    invoiceNumber: string | undefined;
    invoiceDate: Date | undefined;
    locationId: string;
    status: string;
    bookingStatus: string | undefined;
    deliveryStatus: string | undefined;
    cdmsVehicleId: string | undefined;
    cdmsStatus: string | undefined;
    cdmsLastUpdated: Date | undefined;
    cdmsMatchStatus: "MATCHED" | "UNMATCHED" | "PENDING" | undefined;
    lastVerifiedDate: Date | undefined;
    verifiedById: string | undefined;
    physicalStatus:
      | "FOUND"
      | "NOT_FOUND"
      | "FOUND_WRONG_LOCATION"
      | "UNEXPECTED_VEHICLE"
      | "DAMAGED"
      | "ON_HOLD"
      | "UNVERIFIED"
      | undefined;
    verificationNotes: string | undefined;
  }

  const vehicleRows: VehicleRow[] = [];
  const vinBySeq: string[] = [];

  for (let i = 0; i < VEHICLE_COUNT; i++) {
    const seq = i + 1;
    const model = modelCycle[i];
    const group = groupPlan[i];
    const ageDays = Math.max(0, AGE_BUCKET_MIDPOINTS[ageGroupPlan[i]] + randInt(-8, 8));
    const dateReceived = daysAgo(ageDays);
    const hasInvoice = Math.random() < 0.9;
    const vin = makeVin(seq);
    vinBySeq.push(vin);

    const row: VehicleRow = {
      vin,
      chassisNumber: `CHS${pad(seq, 10)}`,
      engineNumber: `ENGNO${pad(seq, 8)}`,
      registrationNumber: Math.random() < 0.15 ? randomRegistrationNumber() : undefined,
      dealershipId: dealership.id,
      modelId: model.id,
      variant: model.variant,
      vehicleClass: model.vehicleClass,
      fuelType: model.fuelType,
      transmission: model.transmission,
      colour: pick(COLOURS),
      dateReceived,
      source: Math.random() < 0.85 ? "Factory Dispatch" : Math.random() < 0.5 ? "Stock Transfer - Sister Dealership" : "Auction Purchase",
      invoiceNumber: hasInvoice ? `INV-${pad(seq, 6)}` : undefined,
      invoiceDate: hasInvoice ? new Date(dateReceived.getTime() + randInt(0, 2) * 86400000) : undefined,
      locationId: slotCycle[i],
      status: "IN_STOCK",
      bookingStatus: undefined,
      deliveryStatus: undefined,
      cdmsVehicleId: undefined,
      cdmsStatus: undefined,
      cdmsLastUpdated: undefined,
      cdmsMatchStatus: undefined,
      lastVerifiedDate: undefined,
      verifiedById: undefined,
      physicalStatus: undefined,
      verificationNotes: undefined,
    };

    const verifiedRecently = new Date(Math.max(dateReceived.getTime(), now.getTime() - randInt(0, 10) * 86400000));

    if (group === "UNVERIFIED") {
      row.status = Math.random() < 0.85 ? "IN_STOCK" : "IN_TRANSIT";
      row.bookingStatus = "NOT_BOOKED";
      // physicalStatus / cdmsMatchStatus / verifiedById / lastVerifiedDate left
      // untouched so Prisma's schema defaults (UNVERIFIED / PENDING / null)
      // apply exactly as they would for a freshly-received, never-verified unit.
    } else if (group === "MATCH_PLAIN") {
      const status = pick(MATCH_STATUS_POOL);
      row.status = status;
      row.bookingStatus = status === "BOOKED" ? "BOOKED" : status === "ALLOCATED" || status === "READY_FOR_DELIVERY" ? "ALLOCATED" : "NOT_BOOKED";
      row.deliveryStatus = status === "READY_FOR_DELIVERY" ? "READY" : status === "BOOKED" || status === "ALLOCATED" ? "PENDING" : undefined;
      row.physicalStatus = "FOUND";
      row.cdmsMatchStatus = "MATCHED";
      row.cdmsStatus = status;
      row.cdmsVehicleId = `CDMS-${pad(seq, 6)}`;
      row.cdmsLastUpdated = daysAgo(randInt(0, 5));
      row.verifiedById = stockyardManager.id;
      row.lastVerifiedDate = verifiedRecently;
      row.verificationNotes = "Verified during routine stockyard check";
    } else if (group === "MATCH_VARIANT") {
      const physical = pick(VARIANCE_PHYSICAL);
      row.physicalStatus = physical;
      row.status = physical === "ON_HOLD" ? "HOLD" : "IN_STOCK";
      row.bookingStatus = "NOT_BOOKED";
      row.cdmsMatchStatus = "MATCHED";
      row.cdmsStatus = row.status;
      row.cdmsVehicleId = `CDMS-${pad(seq, 6)}`;
      row.cdmsLastUpdated = daysAgo(randInt(0, 5));
      row.verifiedById = stockyardManager.id;
      row.lastVerifiedDate = verifiedRecently;
      row.verificationNotes =
        physical === "FOUND_WRONG_LOCATION"
          ? "Found parked outside its designated zone - relocation pending"
          : physical === "DAMAGED"
            ? "Minor body damage noted during inspection - logged for repair"
            : "Held for quality check before release";
    } else if (group === "UNEXPECTED") {
      row.physicalStatus = "FOUND";
      row.status = "HOLD";
      row.bookingStatus = "NOT_BOOKED";
      row.cdmsMatchStatus = "UNMATCHED";
      row.cdmsStatus = undefined;
      row.cdmsVehicleId = undefined;
      row.verifiedById = stockyardManager.id;
      row.lastVerifiedDate = verifiedRecently;
      row.verificationNotes = "Physically present but no matching record in the latest CDMS import - flagged for investigation";
    } else if (group === "STATUS_MISMATCH") {
      row.physicalStatus = "FOUND";
      row.status = "READY_FOR_DELIVERY";
      row.bookingStatus = "ALLOCATED";
      row.deliveryStatus = "PENDING";
      row.cdmsMatchStatus = "MATCHED";
      row.cdmsStatus = pick(["DELIVERED", "TRANSFERRED"]);
      row.cdmsVehicleId = `CDMS-${pad(seq, 6)}`;
      row.cdmsLastUpdated = daysAgo(randInt(0, 5));
      row.verifiedById = stockyardManager.id;
      row.lastVerifiedDate = verifiedRecently;
      row.verificationNotes = "CDMS shows this unit as dispatched but it is still physically present in the yard";
    } else if (group === "INVESTIGATE") {
      row.physicalStatus = "NOT_FOUND";
      row.status = "MISSING";
      row.bookingStatus = "NOT_BOOKED";
      row.cdmsMatchStatus = "MATCHED";
      row.cdmsStatus = "IN_STOCK";
      row.cdmsVehicleId = `CDMS-${pad(seq, 6)}`;
      row.cdmsLastUpdated = daysAgo(randInt(0, 5));
      row.verifiedById = stockyardManager.id;
      row.lastVerifiedDate = verifiedRecently;
      row.verificationNotes = "Not located during the physical verification sweep - possible misplacement or unrecorded movement";
    }

    vehicleRows.push(row);
  }

  await prisma.vehicle.createMany({ data: vehicleRows });
  console.log(`  Created ${vehicleRows.length} vehicles across ${modelRows.length} model/variant combinations`);

  // ---------------------------------------------------------------------
  // 5b. Run the reconciliation engine now, exactly like the real
  //     verification-completion / CDMS-import code paths do, so it derives
  //     Exception rows from the vehicle state we just seeded.
  // ---------------------------------------------------------------------
  console.log("\nRunning vehicle reconciliation...");
  const reconSummary = await runVehicleReconciliation(admin.id);
  console.log(
    `  Checked ${reconSummary.totalChecked} vehicles: ${reconSummary.matchCount} matched, ${reconSummary.exceptionCount} exceptions opened (${reconSummary.opened} new, ${reconSummary.autoResolved} auto-resolved)`,
  );

  // ---------------------------------------------------------------------
  // 6. PART CATEGORIES (PRD section 17) — with two parents demonstrating
  //    the category/sub-category hierarchy.
  // ---------------------------------------------------------------------
  console.log("\nSeeding part categories...");

  const TOP_CATEGORY_NAMES = [
    "Engine",
    "Transmission",
    "Brake",
    "Suspension",
    "Electrical",
    "Body",
    "Filters",
    "Lubricants",
    "Accessories",
    "Tyres",
    "Consumables",
    "Other",
  ];
  const categoryIdByName = new Map<string, string>();
  for (const name of TOP_CATEGORY_NAMES) {
    const cat = await prisma.partCategory.create({ data: { dealershipId: dealership.id, name } });
    categoryIdByName.set(name, cat.id);
  }
  const SUBCATEGORY_DEFS: Array<{ parent: string; name: string }> = [
    { parent: "Engine", name: "Gaskets & Seals" },
    { parent: "Filters", name: "Oil Filters" },
    { parent: "Filters", name: "Air Filters" },
  ];
  const subCategoryId = new Map<string, string>(); // key: "Parent::Sub"
  for (const sub of SUBCATEGORY_DEFS) {
    const cat = await prisma.partCategory.create({
      data: { dealershipId: dealership.id, name: sub.name, parentId: categoryIdByName.get(sub.parent)! },
    });
    subCategoryId.set(`${sub.parent}::${sub.name}`, cat.id);
  }
  console.log(`  Created ${TOP_CATEGORY_NAMES.length} categories + ${SUBCATEGORY_DEFS.length} sub-categories`);

  // ---------------------------------------------------------------------
  // 7. PARTS — 74 parts across the categories above.
  // ---------------------------------------------------------------------
  console.log("\nSeeding parts...");

  interface PartTemplateItem {
    description: string;
    uom?: string;
    min: number;
    reorder: number;
    cost: number;
    applicability: string;
  }
  const PART_CATALOG: Array<{ category: string; sub?: string; prefix: string; items: PartTemplateItem[] }> = [
    {
      category: "Engine",
      prefix: "ENG",
      items: [
        { description: "Piston Ring Set - Standard Bore", min: 10, reorder: 20, cost: 1450, applicability: "All Models" },
        { description: "Timing Belt Kit", min: 8, reorder: 15, cost: 2200, applicability: "Nexon, Punch, Tiago" },
        { description: "Fuel Injector - Diesel CRDi", min: 6, reorder: 12, cost: 4800, applicability: "Prima, Ultra, Intra, Harrier, Safari" },
        { description: "Radiator Assembly", min: 5, reorder: 10, cost: 6200, applicability: "All Models" },
        { description: "Water Pump Assembly", min: 8, reorder: 16, cost: 1850, applicability: "All Models" },
        { description: "Engine Mounting Bush", min: 12, reorder: 25, cost: 950, applicability: "All Models" },
      ],
    },
    {
      category: "Engine",
      sub: "Gaskets & Seals",
      prefix: "ENGGSK",
      items: [
        { description: "Cylinder Head Gasket Set - Petrol", min: 10, reorder: 20, cost: 1350, applicability: "Nexon, Punch, Tiago" },
        { description: "Cylinder Head Gasket Set - Diesel", min: 10, reorder: 20, cost: 1650, applicability: "Prima, Ultra, Intra, Harrier, Safari" },
        { description: "Crankshaft Oil Seal", min: 15, reorder: 30, cost: 320, applicability: "All Models" },
        { description: "Valve Cover Gasket", min: 15, reorder: 30, cost: 410, applicability: "All Models" },
      ],
    },
    {
      category: "Transmission",
      prefix: "TRM",
      items: [
        { description: "Clutch Plate Assembly - LCV", min: 8, reorder: 16, cost: 3200, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Clutch Plate Assembly - PV", min: 8, reorder: 16, cost: 2800, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Gearbox Oil Seal Kit", min: 12, reorder: 24, cost: 480, applicability: "All Models" },
        { description: "Propeller Shaft Assembly - CV", min: 4, reorder: 8, cost: 5400, applicability: "Prima, Ultra, Intra" },
        { description: "Gear Shifter Cable", min: 10, reorder: 20, cost: 620, applicability: "All Models" },
        { description: "Transmission Oil 75W90 (1L)", uom: "LTR", min: 20, reorder: 40, cost: 480, applicability: "All Models" },
      ],
    },
    {
      category: "Brake",
      prefix: "BRK",
      items: [
        { description: "Front Brake Pad Set - PV", min: 15, reorder: 30, cost: 950, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Rear Brake Pad Set - PV", min: 15, reorder: 30, cost: 850, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Front Brake Shoe Set - CV", min: 10, reorder: 20, cost: 1250, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Rear Brake Shoe Set - CV", min: 10, reorder: 20, cost: 1150, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Brake Disc Rotor - Front", min: 8, reorder: 16, cost: 1850, applicability: "All Models" },
        { description: "Brake Master Cylinder Assembly", min: 6, reorder: 12, cost: 2100, applicability: "All Models" },
        { description: "Brake Fluid DOT4 (500ml)", min: 25, reorder: 50, cost: 210, applicability: "All Models" },
        { description: "ABS Wheel Speed Sensor", min: 10, reorder: 20, cost: 1350, applicability: "All Models" },
      ],
    },
    {
      category: "Suspension",
      prefix: "SUS",
      items: [
        { description: "Front Shock Absorber - PV", min: 10, reorder: 20, cost: 1650, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Rear Shock Absorber - PV", min: 10, reorder: 20, cost: 1450, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Leaf Spring Assembly - CV", min: 6, reorder: 12, cost: 3800, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Front Lower Arm Bushing", min: 20, reorder: 40, cost: 380, applicability: "All Models" },
        { description: "Coil Spring - Front", min: 8, reorder: 16, cost: 1250, applicability: "All Models" },
        { description: "Stabilizer Link", min: 15, reorder: 30, cost: 520, applicability: "All Models" },
      ],
    },
    {
      category: "Electrical",
      prefix: "ELE",
      items: [
        { description: "Battery 12V 65Ah - PV", min: 8, reorder: 16, cost: 6200, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Battery 12V 100Ah - CV", min: 6, reorder: 12, cost: 8500, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Alternator Assembly", min: 6, reorder: 12, cost: 4200, applicability: "All Models" },
        { description: "Starter Motor Assembly", min: 6, reorder: 12, cost: 3800, applicability: "All Models" },
        { description: "Headlamp Assembly - LH", min: 8, reorder: 16, cost: 2600, applicability: "All Models" },
        { description: "Headlamp Assembly - RH", min: 8, reorder: 16, cost: 2600, applicability: "All Models" },
        { description: "Wiring Harness - Engine Bay", min: 6, reorder: 12, cost: 1850, applicability: "All Models" },
        { description: "Horn Assembly (Twin Tone)", min: 15, reorder: 30, cost: 480, applicability: "All Models" },
      ],
    },
    {
      category: "Body",
      prefix: "BOD",
      items: [
        { description: "Front Bumper Assembly - PV", min: 5, reorder: 10, cost: 4800, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Rear Bumper Assembly - PV", min: 5, reorder: 10, cost: 4200, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Door Handle Assembly - Outer", min: 12, reorder: 24, cost: 650, applicability: "All Models" },
        { description: "Wing Mirror Assembly - LH", min: 8, reorder: 16, cost: 1450, applicability: "All Models" },
        { description: "Windshield Glass - Front", min: 4, reorder: 8, cost: 5600, applicability: "All Models" },
        { description: "Bonnet Assembly", min: 4, reorder: 8, cost: 6800, applicability: "All Models" },
      ],
    },
    {
      category: "Filters",
      prefix: "FIL",
      items: [
        { description: "Fuel Filter - Diesel", min: 20, reorder: 40, cost: 380, applicability: "Prima, Ultra, Intra, Harrier, Safari" },
        { description: "Cabin Air Filter (AC)", min: 20, reorder: 40, cost: 320, applicability: "All Models" },
      ],
    },
    {
      category: "Filters",
      sub: "Oil Filters",
      prefix: "FILOIL",
      items: [
        { description: "Oil Filter - Petrol Engine", min: 25, reorder: 50, cost: 220, applicability: "Nexon, Punch, Tiago" },
        { description: "Oil Filter - Diesel Engine", min: 25, reorder: 50, cost: 260, applicability: "Prima, Ultra, Intra, Harrier, Safari" },
      ],
    },
    {
      category: "Filters",
      sub: "Air Filters",
      prefix: "FILAIR",
      items: [
        { description: "Air Filter - PV", min: 20, reorder: 40, cost: 340, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Air Filter - CV", min: 20, reorder: 40, cost: 420, applicability: "Prima, Ultra, Intra, Ace" },
      ],
    },
    {
      category: "Lubricants",
      prefix: "LUB",
      items: [
        { description: "Engine Oil 5W30 Synthetic (1L)", uom: "LTR", min: 30, reorder: 60, cost: 620, applicability: "Nexon, Punch, Tiago" },
        { description: "Engine Oil 15W40 (1L)", uom: "LTR", min: 30, reorder: 60, cost: 420, applicability: "Prima, Ultra, Intra, Harrier, Safari" },
        { description: "Coolant (1L)", uom: "LTR", min: 25, reorder: 50, cost: 280, applicability: "All Models" },
        { description: "Grease Cartridge (400g)", min: 20, reorder: 40, cost: 180, applicability: "All Models" },
        { description: "Gear Oil 85W90 (1L)", uom: "LTR", min: 20, reorder: 40, cost: 460, applicability: "All Models" },
      ],
    },
    {
      category: "Accessories",
      prefix: "ACC",
      items: [
        { description: "Floor Mat Set - PV", min: 10, reorder: 20, cost: 1450, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Seat Cover Set - PV", min: 8, reorder: 16, cost: 3200, applicability: "Nexon, Harrier, Safari, Punch, Tiago" },
        { description: "Mobile Charger USB (12V)", min: 20, reorder: 40, cost: 380, applicability: "All Models" },
        { description: "Mud Flap Set - CV", min: 12, reorder: 24, cost: 620, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Body Cover (Universal)", min: 10, reorder: 20, cost: 950, applicability: "All Models" },
        { description: "Alloy Wheel Cap", min: 20, reorder: 40, cost: 280, applicability: "All Models" },
      ],
    },
    {
      category: "Tyres",
      prefix: "TYR",
      items: [
        { description: "Tyre 185/65 R15 - PV", min: 12, reorder: 24, cost: 4200, applicability: "Nexon, Punch, Tiago" },
        { description: "Tyre 195/60 R16 - PV", min: 12, reorder: 24, cost: 4800, applicability: "Harrier, Safari" },
        { description: "Tyre 7.50 R16 - CV", min: 10, reorder: 20, cost: 6200, applicability: "Prima, Ultra, Intra" },
        { description: "Tube - CV Tyre", min: 15, reorder: 30, cost: 650, applicability: "Prima, Ultra, Intra, Ace" },
        { description: "Wheel Balancing Weight Set", min: 25, reorder: 50, cost: 220, applicability: "All Models" },
      ],
    },
    {
      category: "Consumables",
      prefix: "CON",
      items: [
        { description: "Wheel Nut Set (Set of 4)", min: 20, reorder: 40, cost: 420, applicability: "All Models" },
        { description: "Fuse Assortment Kit", min: 25, reorder: 50, cost: 180, applicability: "All Models" },
        { description: "Cable Ties Pack (100pcs)", min: 30, reorder: 60, cost: 120, applicability: "All Models" },
        { description: "Silicone Sealant Tube", min: 25, reorder: 50, cost: 210, applicability: "All Models" },
        { description: "Brake Cleaner Spray (400ml)", min: 20, reorder: 40, cost: 260, applicability: "All Models" },
      ],
    },
    {
      category: "Other",
      prefix: "OTH",
      items: [
        { description: "Tool Kit - Standard", min: 10, reorder: 20, cost: 1250, applicability: "All Models" },
        { description: "First Aid Kit", min: 15, reorder: 30, cost: 480, applicability: "All Models" },
        { description: "Warning Triangle", min: 15, reorder: 30, cost: 320, applicability: "All Models" },
      ],
    },
  ];

  let partSeq = 0;
  let binCounter = 0;
  const partCreateData: Array<{
    partNumber: string;
    description: string;
    categoryId: string;
    unitOfMeasure: string;
    tataMotorsPartNumber: string;
    minimumStock: number;
    maximumStock: number;
    reorderLevel: number;
    binLocation: string;
    unitCost: number;
    vehicleApplicability: string;
  }> = [];

  for (const group of PART_CATALOG) {
    const categoryId = group.sub ? subCategoryId.get(`${group.category}::${group.sub}`)! : categoryIdByName.get(group.category)!;
    for (const item of group.items) {
      partSeq++;
      binCounter++;
      partCreateData.push({
        partNumber: `${group.prefix}-${pad(partSeq, 4)}`,
        description: item.description,
        categoryId,
        unitOfMeasure: item.uom ?? "NOS",
        tataMotorsPartNumber: `TM${group.prefix}${pad(partSeq, 5)}`,
        minimumStock: item.min,
        maximumStock: item.reorder * 4,
        reorderLevel: item.reorder,
        binLocation: `RACK-${pad(binCounter, 3)}`,
        unitCost: item.cost,
        vehicleApplicability: item.applicability,
      });
    }
  }

  await prisma.part.createMany({
    data: partCreateData.map((p) => ({
      dealershipId: dealership.id,
      partNumber: p.partNumber,
      description: p.description,
      categoryId: p.categoryId,
      unitOfMeasure: p.unitOfMeasure,
      tataMotorsPartNumber: p.tataMotorsPartNumber,
      minimumStock: p.minimumStock,
      maximumStock: p.maximumStock,
      reorderLevel: p.reorderLevel,
      binLocation: p.binLocation,
      unitCost: p.unitCost,
      vehicleApplicability: p.vehicleApplicability,
    })),
  });

  const createdParts = await prisma.part.findMany({ select: { id: true, partNumber: true, categoryId: true, unitCost: true } });
  const partIdByNumber = new Map(createdParts.map((p) => [p.partNumber, p.id]));

  interface PartRow {
    id: string;
    partNumber: string;
    categoryId: string;
    unitCost: number;
  }
  const partsList: PartRow[] = partCreateData.map((p) => ({
    id: partIdByNumber.get(p.partNumber)!,
    partNumber: p.partNumber,
    categoryId: p.categoryId,
    unitCost: p.unitCost,
  }));

  console.log(`  Created ${partsList.length} parts across ${PART_CATALOG.length} category groups`);

  // ---------------------------------------------------------------------
  // 8. LEDGER — opening stock, receipts, issues, returns, adjustments and
  //    stock counts, all posted exclusively through postPartTransaction().
  // ---------------------------------------------------------------------
  console.log("\nPosting ledger transactions...");

  // In-memory mirror of Part.systemStock so we never propose a transaction
  // that would drive the ledger negative (postPartTransaction would reject it).
  const stock = new Map<string, number>();
  const applyStock = (partId: string, delta: number) => stock.set(partId, (stock.get(partId) ?? 0) + delta);
  const currentStock = (partId: string) => stock.get(partId) ?? 0;

  let txnCount = 0;

  // -- 8a. Opening stock (one per part) --------------------------------
  await Promise.all(
    partsList.map(async (part) => {
      const qty = randInt(80, 250);
      await postPartTransaction(prisma, {
        partId: part.id,
        type: "OPENING",
        quantity: qty,
        userId: partsManager.id,
        referenceType: "SeedOpeningBalance",
        referenceNumber: `OPEN-${part.partNumber}`,
        reason: "Initial opening balance loaded during system setup",
      });
      applyStock(part.id, qty);
    }),
  );
  txnCount += partsList.length;
  console.log(`  Posted ${partsList.length} OPENING transactions`);

  // -- 8b. Receipts (GRNs) — 25 receipts, approved immediately ---------
  const receiptStaff = [partsExec1, partsExec2];
  let receiptCount = 0;
  let receiptItemTxnCount = 0;
  for (let r = 0; r < 25; r++) {
    const itemCount = randInt(3, 6);
    const chosenParts = shuffle([...partsList]).slice(0, itemCount);
    const receiptDate = daysAgo(randInt(5, 150));
    const receivedBy = pick(receiptStaff);
    const grnNumber = generateReferenceNumber("GRN");

    await prisma.$transaction(async (tx) => {
      const receipt = await tx.partReceipt.create({
        data: {
          grnNumber,
          receiptDate,
          supplier: Math.random() < 0.85 ? "Tata Motors" : "Tata Motors - Regional Distribution Center",
          tataMotorsInvoiceNumber: `TMINV-${pad(r + 1, 5)}`,
          deliveryChallan: `DC-${pad(r + 1, 5)}`,
          receivedById: receivedBy.id,
          status: "APPROVED",
          approvedById: partsManager.id,
          approvedAt: new Date(receiptDate.getTime() + randInt(0, 3) * 86400000),
          items: {
            create: chosenParts.map((p) => {
              const quantityReceived = randInt(10, 60);
              return {
                partId: p.id,
                quantityOrdered: quantityReceived + randInt(0, 3),
                quantityReceived,
                damagedQuantity: Math.random() < 0.1 ? randInt(1, 3) : 0,
                shortQuantity: Math.random() < 0.1 ? randInt(1, 2) : 0,
                unitCost: p.unitCost,
                totalCost: p.unitCost * quantityReceived,
                batchNumber: `BATCH-${pad(r + 1, 3)}-${p.partNumber}`,
              };
            }),
          },
        },
        include: { items: true },
      });

      for (const item of receipt.items) {
        if (item.quantityReceived > 0) {
          await postPartTransaction(tx, {
            partId: item.partId,
            type: "RECEIPT",
            quantity: item.quantityReceived,
            userId: partsManager.id,
            referenceType: "PartReceipt",
            referenceId: receipt.id,
            referenceNumber: receipt.grnNumber,
            reason: "GRN approved",
          });
          applyStock(item.partId, item.quantityReceived);
          receiptItemTxnCount++;
        }
      }
    });
    receiptCount++;
  }
  txnCount += receiptItemTxnCount;
  console.log(`  Created ${receiptCount} approved receipts (${receiptItemTxnCount} RECEIPT transactions)`);

  // -- 8c. Issues — 80 issues, mix RETAIL / WORKSHOP_ISSUE -------------
  const issueStaff = [partsExec1, partsExec2, partsManager];
  const TECH_DEPTS = ["General Service", "Body Shop", "PDI Bay", "Accessories Fitment"];
  let issueCount = 0;
  for (let i = 0; i < 80; i++) {
    const eligible = partsList.filter((p) => currentStock(p.id) >= 1);
    if (eligible.length === 0) break;
    const part = pick(eligible);
    const quantity = Math.min(randInt(1, 8), currentStock(part.id));
    const isRetail = Math.random() < 0.6;
    const date = daysAgo(randInt(0, 90));
    const issuedBy = pick(issueStaff);

    await prisma.$transaction(async (tx) => {
      const unitPrice = isRetail ? Math.round(part.unitCost * 1.15) : undefined;
      const tax = isRetail && unitPrice ? Math.round(unitPrice * quantity * 0.18) : undefined;
      const total = isRetail && unitPrice ? unitPrice * quantity + (tax ?? 0) : undefined;

      const created = await tx.partIssue.create({
        data: {
          issueNumber: generateReferenceNumber("ISS"),
          type: isRetail ? "RETAIL" : "WORKSHOP_ISSUE",
          date,
          partId: part.id,
          quantity,
          unitPrice,
          tax,
          total,
          salesInvoiceNumber: isRetail ? `INV-RET-${pad(i + 1, 5)}` : undefined,
          customerName: isRetail ? randomCustomerName() : undefined,
          jobCardNumber: isRetail ? undefined : `JC-${pad(i + 1, 5)}`,
          vehicleReference: isRetail ? undefined : pick(vinBySeq),
          technicianDept: isRetail ? undefined : pick(TECH_DEPTS),
          issuedById: issuedBy.id,
        },
      });

      await postPartTransaction(tx, {
        partId: part.id,
        type: isRetail ? "RETAIL" : "WORKSHOP_ISSUE",
        quantity: -quantity,
        userId: issuedBy.id,
        referenceType: "PartIssue",
        referenceId: created.id,
        referenceNumber: created.issueNumber,
        reason: isRetail ? "RETAIL" : "WORKSHOP_ISSUE",
      });
    });
    applyStock(part.id, -quantity);
    issueCount++;
  }
  txnCount += issueCount;
  console.log(`  Created ${issueCount} issues (RETAIL/WORKSHOP_ISSUE transactions)`);

  // -- 8d. Returns — 15 returns, mix CUSTOMER / WORKSHOP / SUPPLIER ----
  const RETURN_TYPE_TO_TXN: Record<string, string> = { CUSTOMER: "RETURN_CUSTOMER", WORKSHOP: "RETURN_WORKSHOP", SUPPLIER: "RETURN_SUPPLIER" };
  const RETURN_PLAN: Array<"CUSTOMER" | "WORKSHOP" | "SUPPLIER"> = [
    ...Array(8).fill("CUSTOMER" as const),
    ...Array(5).fill("WORKSHOP" as const),
    ...Array(2).fill("SUPPLIER" as const),
  ];
  let returnCount = 0;
  for (const type of shuffle(RETURN_PLAN)) {
    const outbound = type === "SUPPLIER";
    const eligible = outbound ? partsList.filter((p) => currentStock(p.id) >= 1) : partsList;
    if (eligible.length === 0) continue;
    const part = pick(eligible);
    const quantity = outbound ? Math.min(randInt(1, 5), currentStock(part.id)) : randInt(1, 5);
    const signedQuantity = outbound ? -quantity : quantity;
    const receivedBy = pick(issueStaff);
    const date = daysAgo(randInt(0, 80));
    const reason =
      type === "CUSTOMER"
        ? "Customer returned unused part"
        : type === "WORKSHOP"
          ? "Excess material returned by workshop after job completion"
          : "Defective batch returned to supplier";

    await prisma.$transaction(async (tx) => {
      const created = await tx.partReturn.create({
        data: {
          returnNumber: generateReferenceNumber("RET"),
          type,
          date,
          partId: part.id,
          quantity,
          reason,
          receivedById: receivedBy.id,
        },
      });
      await postPartTransaction(tx, {
        partId: part.id,
        type: RETURN_TYPE_TO_TXN[type] as never,
        quantity: signedQuantity,
        userId: receivedBy.id,
        referenceType: "PartReturn",
        referenceId: created.id,
        referenceNumber: created.returnNumber,
        reason,
      });
    });
    applyStock(part.id, signedQuantity);
    returnCount++;
  }
  txnCount += returnCount;
  console.log(`  Created ${returnCount} returns (CUSTOMER/WORKSHOP/SUPPLIER transactions)`);

  // -- 8e. Standalone adjustments — 25 requested, most approved --------
  const ADJUSTMENT_REASONS: Array<{ reason: string; sign: 1 | -1 | 0 }> = [
    { reason: "DAMAGE", sign: -1 },
    { reason: "LOSS", sign: -1 },
    { reason: "FOUND_STOCK", sign: 1 },
    { reason: "DATA_CORRECTION", sign: 0 },
    { reason: "SYSTEM_ERROR", sign: 0 },
    { reason: "OTHER", sign: 0 },
  ];
  let adjApprovedCount = 0;
  let adjPendingCount = 0;
  let adjRejectedCount = 0;
  for (let a = 0; a < 25; a++) {
    const reasonDef = pick(ADJUSTMENT_REASONS);
    const magnitude = randInt(1, 6);
    const sign = reasonDef.sign === 0 ? pick([1, -1]) : reasonDef.sign;
    const part = sign < 0 ? partsList.filter((p) => currentStock(p.id) >= magnitude)[0] ?? pick(partsList) : pick(partsList);
    const previousQuantity = currentStock(part.id);
    const difference = sign < 0 ? -Math.min(magnitude, previousQuantity) : magnitude;
    if (difference === 0) continue;
    const newQuantity = previousQuantity + difference;
    const requestedBy = pick(issueStaff);

    const outcome = a < 22 ? "APPROVED" : a < 24 ? "PENDING" : "REJECTED";

    const adjustment = await prisma.partAdjustment.create({
      data: {
        partId: part.id,
        previousQuantity,
        newQuantity,
        difference,
        reason: reasonDef.reason as never,
        supportingReference: `ADJ-REQ-${pad(a + 1, 4)}`,
        requestedById: requestedBy.id,
      },
    });

    if (outcome === "APPROVED") {
      await prisma.$transaction(async (tx) => {
        await postPartTransaction(tx, {
          partId: part.id,
          type: "ADJUSTMENT",
          quantity: difference,
          userId: partsManager.id,
          referenceType: "PartAdjustment",
          referenceId: adjustment.id,
          reason: reasonDef.reason,
        });
        await tx.partAdjustment.update({
          where: { id: adjustment.id },
          data: { status: "APPROVED", approvedById: partsManager.id, approvedAt: new Date() },
        });
      });
      applyStock(part.id, difference);
      adjApprovedCount++;
    } else if (outcome === "REJECTED") {
      await prisma.partAdjustment.update({
        where: { id: adjustment.id },
        data: { status: "REJECTED", approvedById: partsManager.id, approvedAt: new Date() },
      });
      adjRejectedCount++;
    } else {
      adjPendingCount++;
    }
  }
  txnCount += adjApprovedCount;
  console.log(`  Created ${adjApprovedCount + adjPendingCount + adjRejectedCount} standalone adjustments (${adjApprovedCount} approved, ${adjPendingCount} pending, ${adjRejectedCount} rejected)`);

  // -- 8f. Stock counts — 3 completed sessions with variances ----------
  const VARIANCE_REASONS = [
    "Physical recount confirmed shortage",
    "Shelf miscount corrected",
    "Found additional stock during count",
    "Suspected pilferage - reported to management",
    "Data entry error during last GRN",
  ];

  interface CountPlan {
    categoryName: string;
    matchCount: number;
    variances: Array<{ diff: number; approve: boolean }>;
  }
  const COUNT_PLANS: CountPlan[] = [
    {
      categoryName: "Brake",
      matchCount: 4,
      variances: [
        { diff: -2, approve: true },
        { diff: 3, approve: true },
        { diff: -1, approve: true },
        { diff: 4, approve: true },
      ],
    },
    {
      categoryName: "Electrical",
      matchCount: 4,
      variances: [
        { diff: -2, approve: true },
        { diff: 3, approve: true },
        { diff: -3, approve: false },
        { diff: 2, approve: false },
      ],
    },
    {
      categoryName: "Suspension",
      matchCount: 4,
      variances: [
        { diff: -2, approve: false },
        { diff: 4, approve: false },
      ],
    },
  ];

  let countSessionCount = 0;
  let countAdjApproved = 0;
  let countAdjPending = 0;
  for (const plan of COUNT_PLANS) {
    const categoryId = categoryIdByName.get(plan.categoryName)!;
    const catParts = partsList.filter((p) => p.categoryId === categoryId);
    const matchParts = catParts.slice(0, plan.matchCount);
    const varianceParts = catParts.slice(plan.matchCount, plan.matchCount + plan.variances.length);
    const startedBy = pick([partsExec1, partsExec2, partsManager]);
    const countNumber = generateReferenceNumber("CNT");
    const startedAt = daysAgo(randInt(3, 20));
    const completedAt = daysAgo(randInt(0, 2));

    interface ItemPlan {
      partId: string;
      systemQuantity: number;
      physicalQuantity: number;
      difference: number;
      reason?: string;
      approve?: boolean;
    }
    const itemPlans: ItemPlan[] = [
      ...matchParts.map((p): ItemPlan => {
        const sysQty = currentStock(p.id);
        return { partId: p.id, systemQuantity: sysQty, physicalQuantity: sysQty, difference: 0 };
      }),
      ...varianceParts.map((p, idx): ItemPlan => {
        const sysQty = currentStock(p.id);
        const target = plan.variances[idx];
        const physQty = Math.max(0, sysQty + target.diff);
        return {
          partId: p.id,
          systemQuantity: sysQty,
          physicalQuantity: physQty,
          difference: physQty - sysQty,
          reason: pick(VARIANCE_REASONS),
          approve: target.approve,
        };
      }),
    ];

    const count = await prisma.partStockCount.create({
      data: {
        countNumber,
        categoryScope: categoryId,
        startedById: startedBy.id,
        startedAt,
        completedAt,
        status: "SUBMITTED",
        items: {
          create: itemPlans.map((ip) => ({
            partId: ip.partId,
            systemQuantity: ip.systemQuantity,
            physicalQuantity: ip.physicalQuantity,
            difference: ip.difference,
            reason: ip.reason,
          })),
        },
      },
      include: { items: true },
    });
    countSessionCount++;

    for (const row of count.items) {
      if (!row.difference) continue;
      const meta = itemPlans.find((ip) => ip.partId === row.partId)!;
      const adjustment = await prisma.partAdjustment.create({
        data: {
          partId: row.partId,
          previousQuantity: row.systemQuantity,
          newQuantity: row.systemQuantity + row.difference,
          difference: row.difference,
          reason: "PHYSICAL_COUNT",
          supportingReference: countNumber,
          requestedById: startedBy.id,
        },
      });
      await prisma.partStockCountItem.update({ where: { id: row.id }, data: { adjustmentId: adjustment.id } });

      if (meta.approve) {
        await prisma.$transaction(async (tx) => {
          await postPartTransaction(tx, {
            partId: row.partId,
            type: "ADJUSTMENT",
            quantity: row.difference!,
            userId: partsManager.id,
            referenceType: "PartAdjustment",
            referenceId: adjustment.id,
            reason: "PHYSICAL_COUNT",
          });
          await tx.partAdjustment.update({
            where: { id: adjustment.id },
            data: { status: "APPROVED", approvedById: partsManager.id, approvedAt: new Date() },
          });
        });
        applyStock(row.partId, row.difference!);
        countAdjApproved++;
      } else {
        countAdjPending++;
      }
    }
  }
  txnCount += countAdjApproved;
  console.log(
    `  Created ${countSessionCount} completed stock counts (${countAdjApproved} linked adjustments approved, ${countAdjPending} left pending)`,
  );

  // -- 8f. Low-stock scenarios -------------------------------------------
  // The random issues above never exhaust a part, so on their own the
  // low-stock report and dashboard alert would be empty. Drive six parts down
  // to (or below) their reorder level via ordinary workshop issues. Parts that
  // were included in a stock count are skipped so their reconciliation status
  // is not disturbed.
  const countedPartIds = new Set((await prisma.partStockCountItem.findMany({ select: { partId: true } })).map((i) => i.partId));
  const lowStockPartIds = partsList.filter((p) => !countedPartIds.has(p.id)).slice(0, 6).map((p) => p.id);
  const lowStockParts = await prisma.part.findMany({
    where: { id: { in: lowStockPartIds } },
    select: { id: true, minimumStock: true, reorderLevel: true },
    orderBy: { partNumber: "asc" },
  });
  // Three parts at their reorder level, two below minimum, one out of stock.
  const lowStockTarget = (p: { minimumStock: number; reorderLevel: number }, i: number): number =>
    i < 3 ? p.reorderLevel : i < 5 ? Math.max(0, Math.floor(p.minimumStock / 2)) : 0;

  let lowStockIssues = 0;
  for (const [i, p] of lowStockParts.entries()) {
    const quantity = currentStock(p.id) - lowStockTarget(p, i);
    if (quantity <= 0) continue;
    await prisma.$transaction(async (tx) => {
      const created = await tx.partIssue.create({
        data: {
          issueNumber: generateReferenceNumber("ISS"),
          type: "WORKSHOP_ISSUE",
          date: daysAgo(randInt(0, 5)),
          partId: p.id,
          quantity,
          jobCardNumber: `JC-LOW-${pad(i + 1, 3)}`,
          technicianDept: pick(TECH_DEPTS),
          issuedById: partsExec1.id,
          remarks: "Bulk workshop consumption",
        },
      });
      await postPartTransaction(tx, {
        partId: p.id,
        type: "WORKSHOP_ISSUE",
        quantity: -quantity,
        userId: partsExec1.id,
        referenceType: "PartIssue",
        referenceId: created.id,
        referenceNumber: created.issueNumber,
        reason: "WORKSHOP_ISSUE",
      });
    });
    applyStock(p.id, -quantity);
    lowStockIssues++;
  }
  txnCount += lowStockIssues;
  console.log(`  Drove ${lowStockIssues} parts to low / zero stock for the low-stock report`);

  // ---------------------------------------------------------------------
  // 9. SUMMARY
  // ---------------------------------------------------------------------
  console.log("\n================ IMPORT SUMMARY ================");

  const [vehicleCount, partCount, receiptRowCount, issueRowCount, returnRowCount, adjustmentRowCount, transactionRowCount, stockCountRowCount] =
    await Promise.all([
      prisma.vehicle.count(),
      prisma.part.count(),
      prisma.partReceipt.count(),
      prisma.partIssue.count(),
      prisma.partReturn.count(),
      prisma.partAdjustment.count(),
      prisma.partTransaction.count(),
      prisma.partStockCount.count(),
    ]);

  const exceptionsByType = await prisma.exception.groupBy({ by: ["type"], _count: true });
  const exceptionsByStatus = await prisma.exception.groupBy({ by: ["status"], _count: true });
  const totalExceptions = await prisma.exception.count();

  const partReconByStatusRaw = await prisma.partStockCountItem.findMany({
    where: { physicalQuantity: { not: null } },
    select: { partId: true },
  });
  void partReconByStatusRaw;

  console.log(`Vehicles:            ${vehicleCount}`);
  console.log(`Vehicle models:      ${modelRows.length}`);
  console.log(`Stockyard slots:     ${allSlotIds.length}`);
  console.log(`Parts:               ${partCount}`);
  console.log(`Part categories:     ${TOP_CATEGORY_NAMES.length} (+ ${SUBCATEGORY_DEFS.length} sub-categories)`);
  console.log(`Ledger transactions: ${transactionRowCount} (script posted ~${txnCount})`);
  console.log(`  Receipts:          ${receiptRowCount} (approved, ${receiptItemTxnCount} line-item postings)`);
  console.log(`  Issues:            ${issueRowCount}`);
  console.log(`  Returns:           ${returnRowCount}`);
  console.log(`  Adjustments:       ${adjustmentRowCount} (standalone ${adjApprovedCount + adjPendingCount + adjRejectedCount}, count-linked ${countAdjApproved + countAdjPending})`);
  console.log(`Stock count sessions:${stockCountRowCount}`);
  console.log(`\nVehicle reconciliation exceptions: ${totalExceptions}`);
  for (const row of exceptionsByType) {
    console.log(`  ${row.type}: ${row._count}`);
  }
  console.log(`Exception status breakdown:`);
  for (const row of exceptionsByStatus) {
    console.log(`  ${row.status}: ${row._count}`);
  }
  console.log("==================================================");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
