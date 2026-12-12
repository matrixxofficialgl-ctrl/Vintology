import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Pages here are rendered per request (cacheComponents + per-user data), so the
// default in-memory incremental cache is enough; no R2/KV cache bucket needed.
export default defineCloudflareConfig({});
