import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { settingsDatumToData } from "@contracts-library/meshjs";
import { mConStr0, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import type { PlatformConfig } from "zanahoria-shared/domain";

import { platformSettingsToData } from "./codec.js";
import { decodePlatformSettingsDatum } from "./platform.js";

const SAMPLE_CONFIG: PlatformConfig = {
  platformPkh: "05".repeat(28),
  feeBp: 250,
  feeFixed: 500_000n,
  resaleFeeBp: 100,
  paused: false,
};

describe("CarrotPlatform Settings datum codec (L3.4)", () => {
  it("decodes every SettingsDatum<PlatformSettings> vector in spec/vectors/platform-settings.json", () => {
    const raw = JSON.parse(
      readFileSync(
        resolve(process.cwd(), "..", "spec", "vectors", "platform-settings.json"),
        "utf-8",
      ),
    ) as { vectors: { name: string; type: string; cbor: string }[] };

    const currentOnly = raw.vectors.find((v) => v.name === "settings_datum_current_only")!;
    const pendingPause = raw.vectors.find((v) => v.name === "settings_datum_pending_pause")!;

    expect(decodePlatformSettingsDatum(currentOnly.cbor).state).toEqual({
      current: SAMPLE_CONFIG,
      pending: null,
    });

    expect(decodePlatformSettingsDatum(pendingPause.cbor).state).toEqual({
      current: SAMPLE_CONFIG,
      pending: {
        config: { ...SAMPLE_CONFIG, paused: true },
        applyAfter: 1798761600000,
      },
    });
  });

  it("round-trips a full PlatformConfig change (feeBp + paused)", () => {
    const nextConfig: PlatformConfig = {
      ...SAMPLE_CONFIG,
      feeBp: 500,
      paused: true,
    };
    const cbor = serializeData(
      settingsDatumToData({
        current: platformSettingsToData({ config: SAMPLE_CONFIG }),
        next: platformSettingsToData({ config: nextConfig }),
        nextApply: 1_800_000_000_000,
      }),
      "Mesh",
    );
    expect(decodePlatformSettingsDatum(cbor).state).toEqual({
      current: SAMPLE_CONFIG,
      pending: { config: nextConfig, applyAfter: 1_800_000_000_000 },
    });
  });

  it("rejects a SettingsDatum holding a non-PlatformSettings value", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: mConStr0([5]),
        next: null,
        nextApply: null,
      }),
      "Mesh",
    );
    expect(() => decodePlatformSettingsDatum(cbor)).toThrow();
  });
});
