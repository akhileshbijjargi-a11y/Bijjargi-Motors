import EmbeddedPostgres from "embedded-postgres";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databaseDir = path.join(__dirname, "..", ".pgdata");

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: "postgres",
  port: 55432,
  persistent: true,
});

const alreadyInitialised = fs.existsSync(path.join(databaseDir, "PG_VERSION"));

if (!alreadyInitialised) {
  await pg.initialise();
}
await pg.start();
console.log("Embedded PostgreSQL running on port 55432 (data: backend/.pgdata)");

// Ensure the application database exists.
const client = await pg.getPgClient();
await client.connect();
const { rowCount } = await client.query(
  "SELECT 1 FROM pg_database WHERE datname = 'dealership'"
);
if (rowCount === 0) {
  await client.query("CREATE DATABASE dealership");
  console.log('Created database "dealership"');
}
await client.end();

process.on("SIGINT", async () => {
  await pg.stop();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await pg.stop();
  process.exit(0);
});

// Keep the process alive so the cluster stays up for local dev.
setInterval(() => {}, 1 << 30);
