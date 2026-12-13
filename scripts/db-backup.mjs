/**
 * Point-in-time backup of the production database as a Neon branch, plus a
 * verification that the copy is readable and matches production row counts.
 *
 *   NEON_PROJECT_ID=ancient-pond-22925736 node scripts/db-backup.mjs [label]
 *   node scripts/db-backup.mjs --verify <backup-branch-name>
 *
 * Needs `neonctl` auth (npx neonctl auth). Creating a branch is instant and
 * copy-on-write; it does not touch production. Connection strings are only
 * held in memory, never printed.
 */
import { execFileSync } from "node:child_process";
import pg from "pg";

const project = process.env.NEON_PROJECT_ID ?? "ancient-pond-22925736";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const neon = (...a) => execFileSync(npx, ["--yes", "neonctl", ...a, "--project-id", project, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });

const TABLES = ["users", "vendors", "listings", "orders", "vendor_orders", "payments", "ledger_entries", "offers", "reviews", "audit_logs"];

async function counts(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const out = {};
    for (const t of TABLES) out[t] = Number((await client.query(`SELECT count(*)::bigint AS n FROM "${t}"`)).rows[0].n);
    return out;
  } finally {
    await client.end();
  }
}

// neonctl prints the connection string as plain text
const connectionString = (branch) => execFileSync(npx, ["--yes", "neonctl", "connection-string", branch, "--project-id", project], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" }).trim();

async function verify(branch) {
  let lastErr;
  for (let i = 0; i < 5; i++) {
    try {
      const [prod, copy] = [await counts(connectionString("main")), await counts(connectionString(branch))];
      let same = true;
      for (const t of TABLES) {
        const mark = copy[t] <= prod[t] ? "✓" : "✗";
        if (copy[t] > prod[t]) same = false;
        console.log(`  ${mark} ${t.padEnd(16)} backup ${String(copy[t]).padStart(7)}   production now ${String(prod[t]).padStart(7)}`);
      }
      console.log(same ? "Backup is readable; counts are consistent (production may have grown since)." : "Backup has MORE rows than production: investigate before relying on it.");
      return same;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 4000)); // Neon compute wake-up
    }
  }
  throw lastErr;
}

const args = process.argv.slice(2);
if (args[0] === "--verify") {
  if (!args[1]) throw new Error("Usage: db-backup.mjs --verify <branch-name>");
  process.exit((await verify(args[1])) ? 0 : 1);
}
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").replace(/(\d{8})(\d{4})/, "$1-$2");
const name = `backup-${args[0] ? `${args[0].replace(/[^a-z0-9-]/gi, "-").toLowerCase()}-` : ""}${stamp}`;
const created = JSON.parse(neon("branches", "create", "--name", name, "--parent", "main"));
console.log(`Created ${name} (${created.branch?.id ?? created.id ?? "?"})`);
process.exit((await verify(name)) ? 0 : 1);
