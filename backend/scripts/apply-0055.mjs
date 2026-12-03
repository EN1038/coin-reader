/**
 * Apply migration 0055_admin_dashboard_series.sql
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, "../migrations/0055_admin_dashboard_series.sql");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});
await client.connect();
console.log("running 0055_admin_dashboard_series.sql");
try {
  await client.query(fs.readFileSync(file, "utf8"));
  console.log("ok");
} catch (err) {
  console.error("FAIL", err.message);
  await client.end();
  process.exit(1);
}
await client.end();
