import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
    // PGlite queries slow under load. The default 5s timeout is marginal for
    // the metric-calculation views when several workers run in parallel.
    testTimeout: 30_000,
  },
});
