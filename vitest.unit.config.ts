import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import path from "node:path";

// Unit tests only: no embedded-Postgres global setup, so they run anywhere
// (including root containers where embedded postgres cannot start).
export default defineConfig({
  plugins: [tsconfigPaths()],
  resolve: { alias: { "server-only": path.resolve(__dirname, "tests/support/empty.ts") } },
  test: { setupFiles: ["tests/support/env.ts"], include: ["tests/unit/**/*.test.ts"], testTimeout: 30_000 },
});
