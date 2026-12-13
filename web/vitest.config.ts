import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": here } },
  test: {
    environment: "jsdom",
    // Loading the Cardano library alone takes 3 s, more on a busy machine.
    testTimeout: 20_000,
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
  },
});
