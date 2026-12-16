/**
 * One-off: copies every row of every public table from the old Neon database into the
 * Supabase one. Run AFTER `npx prisma migrate deploy` has built the schema on Supabase.
 *
 *   OLD_DATABASE_URL (default: DATABASE_URL_UNPOOLED from .env.local) = Neon connection string
 *   DIRECT_URL (or DATABASE_URL) = Supabase, session mode (port 5432)
 *
 *   npx tsx scripts/migrate-db-from-neon.ts            # copy
 *   npx tsx scripts/migrate-db-from-neon.ts --dry-run  # only compare row counts
 *
 * Refuses to copy into a table that already has rows, so re-running is safe.
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"] });
import { Client } from "pg";

const CHUNK = 500;
const dryRun = process.argv.includes("--dry-run");

async function main() {
  const oldUrl = process.env.OLD_DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;
  const newUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!oldUrl || !newUrl) throw new Error("Set OLD_DATABASE_URL (or DATABASE_URL_UNPOOLED) and DIRECT_URL (or DATABASE_URL)");
  if (oldUrl === newUrl) throw new Error("OLD_DATABASE_URL and the target URL are the same database");

  const src = new Client({ connectionString: oldUrl });
  const dst = new Client({ connectionString: newUrl });
  await Promise.all([src.connect(), dst.connect()]);

  const { rows: tables } = await src.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`,
  );

  // Skip FK enforcement while loading; every table is loaded before the commit, and the final
  // count comparison proves nothing was dropped.
  await dst.query("BEGIN");
  if (!dryRun) await dst.query("SET LOCAL session_replication_role = replica");

  let failed = false;
  for (const { tablename: t } of tables) {
    const q = `"${t.replace(/"/g, '""')}"`;
    const [{ count: n }] = (await src.query(`SELECT count(*)::int AS count FROM ${q}`)).rows;
    const [{ count: m }] = (await dst.query(`SELECT count(*)::int AS count FROM ${q}`)).rows;
    if (dryRun) {
      console.log(`${t}: neon=${n} supabase=${m}`);
      continue;
    }
    if (m > 0) {
      console.log(`${t}: target already has ${m} rows, skipped`);
      continue;
    }
    if (n === 0) continue;
    const { rows } = await src.query(`SELECT row_to_json(x) AS r FROM ${q} x`);
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows.slice(i, i + CHUNK).map((r) => r.r);
      await dst.query(`INSERT INTO ${q} SELECT * FROM json_populate_recordset(NULL::${q}, $1::json)`, [
        JSON.stringify(batch),
      ]);
    }
    const [{ count: after }] = (await dst.query(`SELECT count(*)::int AS count FROM ${q}`)).rows;
    const ok = after === n;
    if (!ok) failed = true;
    console.log(`${t}: ${n} -> ${after} ${ok ? "ok" : "MISMATCH"}`);
  }

  if (dryRun || failed) {
    await dst.query("ROLLBACK");
    if (failed) throw new Error("Row count mismatch, rolled back; nothing was written");
  } else {
    await dst.query("COMMIT");
    console.log("Committed.");
  }
  await Promise.all([src.end(), dst.end()]);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
