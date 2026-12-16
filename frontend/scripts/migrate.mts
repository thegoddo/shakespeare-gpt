// Applies db/migrations/*.sql in order, each once, inside the shakespeare_chat schema.
//
//   npm run db:migrate
//
// Uses DATABASE_URL_UNPOOLED (Neon's direct connection), falling back to DATABASE_URL.
// Migrations should run over a direct connection, not the -pooler one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const SCHEMA = "shakespeare_chat";
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL_UNPOOLED (or DATABASE_URL), e.g. in .env.local.");
  process.exit(2);
}

const dir = join(import.meta.dirname, "..", "db", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${SCHEMA}.schema_migrations (
       name       text        PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const done = new Set(
    (await client.query<{ name: string }>(`SELECT name FROM ${SCHEMA}.schema_migrations`)).rows.map((r) => r.name),
  );
  const pending = files.filter((f) => !done.has(f));
  if (pending.length === 0) console.log("Database is up to date.");
  for (const file of pending) {
    await client.query("BEGIN");
    try {
      await client.query(readFileSync(join(dir, file), "utf-8"));
      await client.query(`INSERT INTO ${SCHEMA}.schema_migrations (name) VALUES ($1)`, [file]);
      await client.query("COMMIT");
      console.log(`Applied ${file}`);
    } catch (e) {
      await client.query("ROLLBACK");
      throw new Error(`${file} failed: ${(e as Error).message}`);
    }
  }
} finally {
  await client.end();
}
