import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "../blueprint.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("buyTicket devnet integration (L3.8 / M1)", () => {
  it.skip("executes primary sale, sold-out, parallel contention, pause, and adulterated rejections on devnet", () => {
    // Enabled in M1 once L1.5 (lot.Buy) + L2.2 (MintTicket) + Yaci devnet are active.
    expect(canRun).toBe(true);
  });
});
