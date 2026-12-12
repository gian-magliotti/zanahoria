import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CIP68_REFERENCE_LABEL,
  CIP68_USER_LABEL,
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  VOUCHER_TOKEN_NAME,
} from "./index.js";

// Cross-component regression: the token-name constants must match the vectors
// the on-chain side asserts (spec/vectors/token-names.json, lib/carrot/cip68.ak).
type Vector = { name: string; value: number | string; hex: string };

const vectors: Vector[] = JSON.parse(
  readFileSync(new URL("../../../spec/vectors/token-names.json", import.meta.url), "utf8"),
).vectors;

const byName = (name: string): Vector => {
  const vector = vectors.find((v) => v.name === name);
  if (!vector) throw new Error(`missing vector ${name}`);
  return vector;
};

const asciiHex = (s: string): string => Buffer.from(s, "ascii").toString("hex");

describe("token names match spec/vectors/token-names.json", () => {
  it("fixed names", () => {
    expect(byName("event_token_name").hex).toBe(EVENT_TOKEN_NAME);
    expect(byName("lot_token_name").hex).toBe(LOT_TOKEN_NAME);
    expect(byName("voucher_token_name").hex).toBe(VOUCHER_TOKEN_NAME);
  });

  it.each(vectors.filter((v) => typeof v.value === "number"))(
    "$name = label ++ ascii(n)",
    (v) => {
      const label = v.name.startsWith("user_") ? CIP68_USER_LABEL : CIP68_REFERENCE_LABEL;
      expect(v.hex).toBe(label + asciiHex(String(v.value)));
    },
  );
});
