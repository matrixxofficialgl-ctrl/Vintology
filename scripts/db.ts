/**
 * Local PostgreSQL for development without Docker or admin rights.
 * Uses the official Postgres binaries shipped by `embedded-postgres`.
 *
 *   npm run db:start   # starts (and on first run initialises) ./.data/pg on port 5433
 *
 * Keep it running in its own terminal. Production uses a managed PostgreSQL —
 * just point DATABASE_URL at it.
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dir = path.resolve(process.cwd(), ".data/pg");
const port = Number(process.env.VT_PG_PORT ?? 5433);

async function main() {
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "vintology", password: "vintology", port, persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  const fresh = !existsSync(path.join(dir, "PG_VERSION"));
  if (fresh) {
    console.log("Initialising database cluster in", dir);
    await pg.initialise();
  }
  await pg.start();
  if (fresh) {
    await pg.createDatabase("vintology");
    await pg.createDatabase("vintology_test");
  }
  console.log(`PostgreSQL ready on postgresql://vintology:vintology@localhost:${port}/vintology`);
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
