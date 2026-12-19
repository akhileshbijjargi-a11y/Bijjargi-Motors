import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ADMIN_URL = "postgresql://postgres:postgres@localhost:55432/postgres";
const TEST_DB_NAME = "dealership_test";
const TEST_DB_URL = `postgresql://postgres:postgres@localhost:55432/${TEST_DB_NAME}?schema=public`;

// Recreates the dedicated test database from scratch, applies the Prisma
// migrations (so the baseline migration is exercised on every run) and runs
// the real seed. Running the production seed against an empty database doubles
// as a smoke test that it works from a clean install.
export default async function setup() {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  try {
    await admin.connect();
  } catch {
    throw new Error(
      "Cannot reach the embedded PostgreSQL server on port 55432. Start it first with `npm run dev:db`.",
    );
  }
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB_NAME}`);
  await admin.end();

  const env = { ...process.env, DATABASE_URL: TEST_DB_URL, JWT_SECRET: "test-secret" };
  const run = (cmd: string) => execSync(cmd, { cwd: backendDir, env, stdio: "pipe" });

  run("npx prisma migrate deploy");
  run("npx tsx prisma/seed.ts");
}
