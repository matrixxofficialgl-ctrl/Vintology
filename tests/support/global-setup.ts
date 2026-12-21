/**
 * Starts an isolated PostgreSQL for the test run (unless TEST_DATABASE_URL is
 * provided, e.g. in CI) and applies all migrations to a fresh database.
 */
import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";

const PORT = 5434;
let pg: EmbeddedPostgres | null = null;

export async function setup() {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const dir = path.resolve(__dirname, "../../.data/pg-test");
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    pg = new EmbeddedPostgres({ databaseDir: dir, user: "test", password: "test", port: PORT, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {} });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("vintology_test");
    url = `postgresql://test:test@localhost:${PORT}/vintology_test`;
  }
  process.env.TEST_DATABASE_URL = url;
  // Local binary directly: no npx/npm round-trip (faster, and avoids npm
  // cache/log writes in restricted CI/sandbox filesystems).
  execSync("./node_modules/.bin/prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}

export async function teardown() {
  if (pg) await pg.stop();
}
