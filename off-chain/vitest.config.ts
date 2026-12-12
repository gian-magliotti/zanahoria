import { defineConfig } from "vitest/config";

const hasDevnet = (process.env.INDEXER_URL ?? "").trim().length > 0;

export default defineConfig({
  test: {
    // Yaci DevKit's faucet spends a single genesis UTxO; running multiple
    // integration files concurrently can deadlock its synchronous topup API.
    fileParallelism: !hasDevnet,
  },
});
