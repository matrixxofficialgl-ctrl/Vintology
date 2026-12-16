// Production build for Cloudflare Workers.
//  1. generate the Prisma client for the workerd runtime, with its WebAssembly
//     module supplied by the worker entry (cf/worker.mjs) instead of a bundled import
//  2. build with OpenNext
//  3. place the query-compiler .wasm where cf/worker.mjs imports it, and drop
//     local-only files (dev uploads, demo images) from the static assets
//  4. always regenerate the Node.js Prisma client for local development
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const run = (cmd, env = {}) => execSync(cmd, { stdio: "inherit", env: { ...process.env, ...env } });
const schema = "prisma/schema.prisma";
const workerdSchema = "prisma/.schema.workerd.prisma";
const generated = "src/generated/prisma/internal";
const wasmStash = "prisma/.query_compiler_fast_bg.wasm";

const src = readFileSync(schema, "utf8");
const patched = src.replace(/provider = "prisma-client"\r?\n(\s*)output\s*=\s*"..\/src\/generated\/prisma"/, (m, ws) => `${m}\n${ws}runtime  = "workerd"`);
if (patched === src) throw new Error("Could not find the prisma-client generator block to patch");
writeFileSync(workerdSchema, patched);

try {
  run(`npx prisma generate --schema ${workerdSchema}`);

  // Hand the wasm module to Prisma via globalThis (set in cf/worker.mjs).
  const classFile = `${generated}/class.ts`;
  const original = readFileSync(classFile, "utf8");
  const wasmImport = 'await import("./query_compiler_fast_bg.wasm?module")';
  if (!original.includes(wasmImport)) throw new Error("Prisma client wasm import not found; update scripts/cf-build.mjs");
  writeFileSync(classFile, original.replace(wasmImport, "{ default: (globalThis as unknown as { __VT_PRISMA_QC_WASM: WebAssembly.Module }).__VT_PRISMA_QC_WASM }"));
  copyFileSync(`${generated}/query_compiler_fast_bg.wasm`, wasmStash);
  rmSync(`${generated}/query_compiler_fast_bg.wasm`);

  const shim = fileURLToPath(new URL("./win-symlink-shim.cjs", import.meta.url));
  const nodeOptions = process.platform === "win32" ? `${process.env.NODE_OPTIONS ?? ""} --require "${shim.replaceAll("\\", "/")}"`.trim() : process.env.NODE_OPTIONS ?? "";
  run("npx opennextjs-cloudflare build", { VT_RUNTIME: "cloudflare", NEXT_TELEMETRY_DISABLED: "1", NODE_OPTIONS: nodeOptions });

  mkdirSync(".open-next/vt", { recursive: true });
  copyFileSync(wasmStash, ".open-next/vt/query_compiler_fast_bg.wasm");
  for (const dir of ["uploads", "demo"]) rmSync(`.open-next/assets/${dir}`, { recursive: true, force: true });
} finally {
  rmSync(workerdSchema, { force: true });
  rmSync(wasmStash, { force: true });
  run("npx prisma generate");
}
