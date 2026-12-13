import { mConStr0, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  chainTime,
  decodeSettings,
  protocolSettingsData,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

describe("ProtocolSettings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(
      settingsRefFor(DEPLOYMENT, 0).policyId,
    );
  });

  it.each([true, false])("round-trips pause_protocol = %s through the datum", (paused) => {
    const cbor = serializeData(
      settingsDatumToData({
        current: protocolSettingsData(paused),
        next: protocolSettingsData(!paused),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({
      paused,
      pending: { paused: !paused, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: protocolSettingsData(false),
        next: null,
        nextApply: null,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({ paused: false, pending: null });
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: mConStr0([5]), next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeSettings(cbor)).toThrow(/not a ProtocolSettings record/);
  });
});

describe("chainTime", () => {
  const fetcher = (routes: Record<string, unknown>) =>
    ({
      get: async (url: string) => {
        if (!(url in routes)) throw { status: 404, data: "Query not Found!" };
        return routes[url];
      },
    }) as unknown as Parameters<typeof chainTime>[0];

  it("reads a Blockfrost-style provider's latest block (Yaci, Blockfrost)", async () => {
    expect(await chainTime(fetcher({ "blocks/latest": { time: 1_700_000_000 } }))).toBe(
      1_700_000_000_000,
    );
  });

  it("falls back to Koios /tip, which has no blocks/latest (L2.11 preprod)", async () => {
    expect(
      await chainTime(fetcher({ "/tip": [{ block_time: 1_700_000_020, abs_slot: 1 }] })),
    ).toBe(1_700_000_020_000);
  });

  it("rethrows the provider error when neither route answers", async () => {
    await expect(chainTime(fetcher({}))).rejects.toMatchObject({ status: 404 });
  });
});
