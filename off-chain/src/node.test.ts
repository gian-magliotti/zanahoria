import { BlockfrostProvider, KoiosProvider, YaciProvider } from "@meshsdk/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createProvider, loadEnv } from "./node.js";

// loadEnv reads process.env (dotenv never overrides it); passing no env files
// keeps the test hermetic and offline.
const KEYS = [
  "CARDANO_NETWORK",
  "INDEXER_URL",
  "YACI_ADMIN_URL",
  "KOIOS_API_KEY",
  "DEMETER_API_KEY",
  "MNEMONIC",
] as const;
const MNEMONIC = "test ".repeat(23) + "sauce";

describe("loadEnv provider selection (Golden rule 3)", () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
    process.env.MNEMONIC = MNEMONIC;
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("uses Koios preprod when INDEXER_URL is blank and CARDANO_NETWORK=preprod", () => {
    process.env.CARDANO_NETWORK = "preprod";
    process.env.INDEXER_URL = "";
    const result = loadEnv([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.network).toBe("preprod");
    expect(result.env.networkId).toBe(0);
    expect(result.env.provider).toEqual({ kind: "koios", network: "preprod", token: "" });
    expect(createProvider(result.env.provider)).toBeInstanceOf(KoiosProvider);
  });

  it("passes KOIOS_API_KEY through as the Koios token", () => {
    process.env.CARDANO_NETWORK = "preprod";
    process.env.KOIOS_API_KEY = "  free-tier-token  ";
    const result = loadEnv([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.provider).toEqual({
      kind: "koios",
      network: "preprod",
      token: "free-tier-token",
    });
  });

  it("does not require KOIOS_API_KEY nor DEMETER_API_KEY", () => {
    process.env.CARDANO_NETWORK = "preprod";
    const result = loadEnv([]);
    expect(result).toMatchObject({ ok: true });
  });

  it("maps mainnet to Koios 'api' with networkId 1", () => {
    process.env.CARDANO_NETWORK = "mainnet";
    const result = loadEnv([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.networkId).toBe(1);
    expect(result.env.provider).toEqual({ kind: "koios", network: "api", token: "" });
  });

  it("uses Yaci when INDEXER_URL is set, even with a KOIOS_API_KEY", () => {
    process.env.CARDANO_NETWORK = "preview";
    process.env.INDEXER_URL = "http://localhost:8080/api/v1/";
    process.env.YACI_ADMIN_URL = "http://localhost:10000";
    process.env.KOIOS_API_KEY = "ignored";
    const result = loadEnv([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.provider).toEqual({
      kind: "yaci",
      url: "http://localhost:8080/api/v1/",
      adminUrl: "http://localhost:10000",
    });
    expect(createProvider(result.env.provider)).toBeInstanceOf(YaciProvider);
  });

  it("reports a missing MNEMONIC and an invalid CARDANO_NETWORK", () => {
    delete process.env.MNEMONIC;
    process.env.CARDANO_NETWORK = "testnet";
    const result = loadEnv([]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing).toEqual([
      "CARDANO_NETWORK (one of preview|preprod|mainnet)",
      "MNEMONIC",
    ]);
  });

  it("still builds a custom Blockfrost-compatible provider for library consumers", () => {
    expect(createProvider({ kind: "blockfrost", url: "http://localhost:3000/api/v0" })).toBeInstanceOf(
      BlockfrostProvider,
    );
  });
});
