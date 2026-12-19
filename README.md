# Tata Motors Dealership — Inventory, Spare Parts & Stockyard Management

An internal web application for a Tata Motors CV & PV dealership. It is an **inventory ledger + physical verification + reconciliation system**: it never assumes the three sources of truth agree, it compares them.

| Concept | Meaning |
| --- | --- |
| **System ledger** | What this application believes is in stock (an append-only transaction ledger for parts; the vehicle register for vehicles) |
| **CDMS import** | What Tata's Dealer Management System says, imported from CSV / Excel |
| **Physical count** | What staff actually found in the stockyard or on the parts shelves |

Differences between them are surfaced as **exceptions** that a person resolves; the system never silently overwrites stock.

## Features

- **Vehicles** — register, ageing, status, stockyard hierarchy (Stockyard → Zone → Row → Slot), movement trail, physical verification sessions (scan VINs, find missing / unexpected vehicles).
- **Vehicle reconciliation** — CDMS vs physical: `MATCH`, `INVESTIGATE`, `UNEXPECTED`, `STATUS_MISMATCH`, `UNVERIFIED`.
- **Spare parts** — parts master & categories, goods receipts (GRN) with an **approval gate**, retail / workshop issues, returns, adjustments (requested → approved), physical stock counts.
- **Parts reconciliation** — system stock vs latest physical count: `MATCH`, `SHORT`, `EXCESS`, `NOT_COUNTED`.
- **Imports** — CDMS vehicle extract and parts stock files (CSV / XLSX) with row-level validation, preview-then-confirm, and idempotency (the same file can't be imported twice).
- **Exceptions / open variances** work queue, **audit trail**, **reports** (7, with CSV / XLSX / PDF export), **dashboard**, **global search**.
- **RBAC** with seven roles, enforced on the server.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Recharts |
| Backend | Node.js, Express 4, TypeScript (ESM), Zod validation, JWT auth, Helmet, rate limiting |
| Database | PostgreSQL via Prisma 6 |
| Files | multer, csv-parse, ExcelJS (import / export), PDFKit (PDF export) |
| Tests | Vitest + Supertest |

## Quick start

Requirements: **Node.js 22 or newer** (developed on Node 24). PostgreSQL is provided by an embedded server, so no separate install is needed for local development — or point `DATABASE_URL` at your own PostgreSQL.

```bash
# 1. Install dependencies
cd backend  && npm install
cd ../frontend && npm install

# 2. Configure the backend
cd ../backend
cp .env.example .env          # then edit JWT_SECRET

# 3. Start the embedded PostgreSQL (leave this running in its own terminal)
npm run dev:db

# 4. Create the schema and load demo data (in a second terminal)
npx prisma migrate deploy
npm run seed

# 5. Run the API (http://localhost:4000)
npm run dev

# 6. Run the web app (http://localhost:5173) in a third terminal
cd ../frontend && npm run dev
```

The Vite dev server proxies `/api` to `localhost:4000`.

### Demo logins (created by the seed)

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | `admin@dealership.local` | `Admin@12345` |
| Dealership Management | `manager@dealership.local` | `Demo@12345` |
| Parts Manager | `parts.manager@dealership.local` | `Demo@12345` |
| Parts Executive | `parts.exec1@dealership.local` | `Demo@12345` |
| Stockyard Manager | `stockyard.manager@dealership.local` | `Demo@12345` |
| Sales Manager | `sales.manager@dealership.local` | `Demo@12345` |
| Auditor | `auditor@dealership.local` | `Demo@12345` |

> These are demo credentials for local development only. **Change them, and set a strong `JWT_SECRET`, before any real deployment.**

The seed creates ~130 vehicles across the Prima / Intra / Ultra / Ace / Nexon / Harrier / Safari / Punch / Tiago lines, 170 stockyard slots, 74 parts in 12 categories, and ~300 ledger transactions (receipts, issues, returns, approved / pending / rejected adjustments, completed stock counts), including deliberate variances so every reconciliation screen has something to show. The seed is **not idempotent** — run it once against an empty database.

## Configuration (`backend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | — | PostgreSQL connection string |
| `JWT_SECRET` | — | Signing key for auth tokens (required) |
| `JWT_EXPIRES_IN` | `8h` | Token lifetime |
| `PORT` | `4000` | API port |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed browser origin |
| `ALLOW_NEGATIVE_INVENTORY` | `false` | Allow stock to go below zero (not recommended) |
| `LOGIN_RATE_LIMIT` | `10` | Max login attempts per IP per 15 minutes |
| `TRUST_PROXY` | `false` | Set `true` behind a reverse proxy / load balancer so the rate limiter sees real client IPs |

## Testing

```bash
cd backend
npm run dev:db        # the embedded Postgres must be running
npm test
npx tsc -p tsconfig.test.json   # typecheck source + tests
```

The test run **drops and recreates a separate `dealership_test` database**, applies the real migration, and runs the real seed, so it never touches development data and doubles as a clean-install check. Coverage:

- **Unit** — ageing buckets, the vehicle reconciliation decision table, the permission matrix and RBAC middleware.
- **Integration** — the inventory ledger (including a concurrency test: parallel issues can never oversell), the full parts lifecycle over HTTP (GRN approval gate, issues, returns, adjustments, stock counts, reconciliation, audit trail), CDMS and parts imports (validation, idempotency), physical verification → reconciliation → exceptions, authentication, per-role authorization, login rate limiting, and the seed data itself.

## Key design rules

1. **Stock only changes through `postPartTransaction`** (`backend/src/lib/ledger.ts`). It appends an immutable ledger row and updates the `Part.systemStock` cache in one transaction, using an atomic row-locked `UPDATE` so concurrent postings serialise. Negative stock is rejected (`NEGATIVE_INVENTORY`, 422) unless explicitly enabled.
2. **Receipts and adjustments post only on approval.** Creating a GRN or requesting an adjustment never touches the ledger. Submitting a stock count creates *pending* adjustments; it never overwrites stock.
3. **Imports are previewed, then confirmed, and are idempotent** (sha256 of the file; re-uploading the same file returns the original batch). Each CDMS import is treated as a full extract: vehicles absent from the file become `UNMATCHED`. Imports never overwrite a vehicle's operational status or location.
4. **Vehicle location changes go through the movements endpoint** so every relocation leaves a trail.
5. **Authorization is enforced on the server.** Roles and permissions live in the database; the UI hiding a button is a convenience, never the security boundary.
6. **Everything of consequence is audited** (who, what, before / after, when).
7. **The reconciliation engine is a pure function** and never mutates source data.

## Project layout

```
backend/
  prisma/            schema.prisma, migrations/, seed.ts
  scripts/           db.mjs (embedded Postgres), generate-api-docs.mjs
  src/
    app.ts           Express app and router mounting
    config/          environment
    lib/             ledger, audit, permissions, ageing, import parsing, exports…
    middleware/      auth, RBAC, error handling
    modules/         auth, admin, vehicles, parts, reconciliation, imports, reports, dashboard, search
  tests/             unit/ and integration/
frontend/
  src/
    pages/           one folder per area (vehicles, parts, reconciliation, reports, imports, admin)
    components/      layout shell and shared UI
    context/ lib/ config/
docs/API.md          endpoint reference (generated)
```

### Data model (26 tables)

- **Core:** `Dealership`, `User`, `Role`, `RolePermission`, `Setting`, `VehicleStatusOption`, `AuditLog`
- **Vehicles:** `StockyardLocation`, `VehicleModel`, `Vehicle`, `VehicleMovement`, `VehicleVerificationSession`, `VehicleVerificationItem`
- **Parts:** `PartCategory`, `Part`, `PartTransaction` (the ledger), `PartReceipt` + `PartReceiptItem`, `PartIssue`, `PartReturn`, `PartAdjustment`, `PartStockCount` + `PartStockCountItem`
- **Cross-cutting:** `ImportBatch`, `ImportRow`, `Exception`

See `backend/prisma/schema.prisma` for the full definition.

## API

See [docs/API.md](docs/API.md) for all 75 endpoints with the permission each requires. Regenerate it with `npm run docs:api` (in `backend/`).

## Deployment

- **Database:** a managed PostgreSQL 14+. Set `DATABASE_URL` and run `npx prisma migrate deploy` (never `db push` against real data).
- **API:** `npm run build && npm start` in `backend/` (compiles to `dist/`). Set `JWT_SECRET` and `CORS_ORIGIN` (the web app's origin). Do **not** run the seed against production data — create the first admin user deliberately.
- **Web app:** `npm run build` in `frontend/` produces static files in `dist/`. The app calls the API at the relative path `/api`, so serve the static files and reverse-proxy `/api` to the API from the same origin (nginx, Caddy, a cloud load balancer, etc.).
- **Behind a proxy:** set `TRUST_PROXY=true`. Without it every request appears to come from the proxy's IP, so the login rate limiter would count all users together and lock everyone out after 10 attempts.

## Known limitations

- **Single dealership.** The schema is multi-dealership ready (every record carries a `dealershipId`), but the MVP resolves one default dealership.
- **Adjustment / receipt approval is permission-based, not requester-based:** a user who holds both the request and approve permissions (e.g. Parts Manager) can approve their own request. Segregation of duties between two people is not enforced.
- **No transaction-import page:** the PRD's transaction import is not implemented; parts stock and CDMS vehicle imports are.
- **Auth token is kept in `localStorage`** (simple, but exposed to XSS); consider an httpOnly cookie for a hardened deployment.
- The front-end bundle is a single ~880 kB chunk (244 kB gzipped); route-level code splitting would reduce first load.
