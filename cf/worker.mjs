// Cloudflare Worker entry (wrangler.jsonc "main").
// Wraps the OpenNext worker and provides Prisma's query-compiler WebAssembly as a
// natively imported module, so the Next.js bundle never has to load .wasm itself.
// Both imports are produced by `npm run cf:build`.
import queryCompiler from "../.open-next/vt/query_compiler_fast_bg.wasm";
import handler from "../.open-next/worker.js";

globalThis.__VT_PRISMA_QC_WASM = queryCompiler;

export default handler;
export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js";
