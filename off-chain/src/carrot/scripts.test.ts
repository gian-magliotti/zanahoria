import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import { applyParamsToScript, builtinByteString, deserializeAddress, resolveScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { BlueprintMissingError } from "zanahoria-shared/domain";

import {
  type Blueprint,
  bundledBlueprint,
  findValidator,
  hasBundledBlueprint,
  LANGUAGE_VERSION,
} from "./blueprint.js";
import { type CarrotDeployment } from "./deployment.js";
import {
  assertBlueprintContract,
  BLUEPRINT_CONTRACT,
  resolveBundledScripts,
  resolveScripts,
} from "./scripts.js";

// Use a real precompiled Plutus V3 script from @contracts-library/meshjs so
// applyParamsToScript, resolveScriptHash, and serializePlutusScript run on
// genuine UPLC bytes even when ../blueprint/plutus.json has not been built yet.
const SAMPLE_V3_CODE = settingsTypedScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: { kind: "key", hash: "11".repeat(28) },
  applyAuth: { kind: "key", hash: "11".repeat(28) },
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
}).code;

function makeMockBlueprint(): Blueprint {
  return {
    validators: BLUEPRINT_CONTRACT.map((spec) => ({
      title: spec.title,
      compiledCode: SAMPLE_V3_CODE,
      parameters: spec.params.map((name) => ({ title: name })),
    })),
  };
}

function makeDeployment(networkId: 0 | 1 = 0): CarrotDeployment {
  return {
    network: networkId === 1 ? "mainnet" : "preview",
    networkId,
    settings: {
      seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
      authKeyHash: "11".repeat(28),
      applyDelay: 0,
    },
    referenceScripts: {},
    escrowStakeRegistered: false,
  };
}

describe("Carrot script registry (L3.3)", () => {
  it("throws BlueprintMissingError when blueprint is null", () => {
    expect(() => resolveScripts(null, makeDeployment(0))).toThrow(BlueprintMissingError);
    if (!hasBundledBlueprint()) {
      expect(() => resolveBundledScripts(makeDeployment(0))).toThrow(BlueprintMissingError);
    }
  });

  it("validates blueprint contract (titles and parameter order from §6)", () => {
    const bp = makeMockBlueprint();
    expect(() => assertBlueprintContract(bp)).not.toThrow();

    // Missing a validator fails
    expect(() =>
      assertBlueprintContract({ validators: bp.validators.slice(1) }),
    ).toThrow(/Missing required validator/);

    // Wrong parameter order fails (EC-L3-03)
    const swappedLot: Blueprint = {
      validators: bp.validators.map((v) =>
        v.title === "lot.lot.spend"
          ? {
              ...v,
              parameters: [
                { title: "settings_name" },
                { title: "settings_policy" },
                { title: "tickets_script" },
                { title: "reference_script" },
                { title: "escrow_script" },
              ],
            }
          : v,
      ),
    };
    expect(() => assertBlueprintContract(swappedLot)).toThrow(/parameter/i);
  });

  it("resolves all global scripts deterministically in §6 order", () => {
    const bp = makeMockBlueprint();
    const dep = makeDeployment(0);

    const a = resolveScripts(bp, dep);
    const b = resolveScripts(bp, dep);

    expect(a.ticketReference.hash).toMatch(/^[0-9a-f]{56}$/);
    expect(a.escrow.hash).toMatch(/^[0-9a-f]{56}$/);
    expect(a.tickets.hash).toMatch(/^[0-9a-f]{56}$/);
    expect(a.lot.hash).toMatch(/^[0-9a-f]{56}$/);
    expect(a.event.hash).toMatch(/^[0-9a-f]{56}$/);

    // Deterministic: same input -> identical hashes and addresses
    expect(a.tickets.hash).toBe(b.tickets.hash);
    expect(a.lot.hash).toBe(b.lot.hash);
    expect(a.lot.address).toBe(b.lot.address);

    // Changing settings seed changes tickets and lot hashes (settings is a param)
    const otherDep: CarrotDeployment = {
      ...dep,
      settings: { ...dep.settings, seedUtxo: { txHash: "bb".repeat(32), outputIndex: 1 } },
    };
    const c = resolveScripts(bp, otherDep);
    expect(c.tickets.hash).not.toBe(a.tickets.hash);
    expect(c.lot.hash).not.toBe(a.lot.hash);
    expect(c.event.hash).toBe(a.event.hash);
  });

  it("derives canonical script addresses without stake credential and with correct networkId", () => {
    const bp = makeMockBlueprint();

    const testnet = resolveScripts(bp, makeDeployment(0));
    const mainnet = resolveScripts(bp, makeDeployment(1));

    for (const s of [
      testnet.ticketReference,
      testnet.escrow,
      testnet.tickets,
      testnet.lot,
      testnet.event,
    ]) {
      expect(s.address.startsWith("addr_test1w")).toBe(true);
      const parsed = deserializeAddress(s.address);
      expect(parsed.scriptHash).toBe(s.hash);
      expect(parsed.stakeCredentialHash).toBe("");
      expect(parsed.stakeScriptCredentialHash).toBe("");
    }

    for (const s of [
      mainnet.ticketReference,
      mainnet.escrow,
      mainnet.tickets,
      mainnet.lot,
      mainnet.event,
    ]) {
      expect(s.address.startsWith("addr1w")).toBe(true);
      const parsed = deserializeAddress(s.address);
      expect(parsed.scriptHash).toBe(s.hash);
      expect(parsed.stakeCredentialHash).toBe("");
      expect(parsed.stakeScriptCredentialHash).toBe("");
    }
  });

  it("eventPolicyFor(seed) produces a valid 28-byte policyId that changes with seed", () => {
    const scripts = resolveScripts(makeMockBlueprint(), makeDeployment(0));

    const p1 = scripts.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 0 });
    const p2 = scripts.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 1 });
    const p3 = scripts.eventPolicyFor({ txHash: "dd".repeat(32), outputIndex: 0 });

    expect(p1.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(p2.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(p1.policyId).not.toBe(p2.policyId);
    expect(p1.policyId).not.toBe(p3.policyId);
    // Deterministic for same seed
    expect(scripts.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 0 }).policyId).toBe(
      p1.policyId,
    );
  });

  it.runIf(hasBundledBlueprint())(
    "bundled blueprint satisfies the §6 contract and parameterless hashes match plutus.json",
    () => {
      assertBlueprintContract(bundledBlueprint!);
      const resolved = resolveBundledScripts(makeDeployment(0));
      expect(resolved.lot.hash).toMatch(/^[0-9a-f]{56}$/);

      // Parameterless validators must match Aiken's exact blueprint hash
      // (catches single-CBOR vs double-CBOR mismatches before devnet).
      const byTitle = new Map(
        bundledBlueprint!.validators.map((v) => [
          v.title,
          (v as { hash?: string }).hash,
        ]),
      );
      if (byTitle.get("event.event.spend")) {
        expect(resolved.event.hash).toBe(byTitle.get("event.event.spend"));
      }
      if (byTitle.get("escrow.escrow.spend")) {
        expect(resolved.escrow.hash).toBe(byTitle.get("escrow.escrow.spend"));
      }
      if (byTitle.get("ticket_reference.ticket_reference.spend")) {
        expect(resolved.ticketReference.hash).toBe(
          byTitle.get("ticket_reference.ticket_reference.spend"),
        );
      }
    },
  );

  describe.runIf(hasBundledBlueprint())("hashes against the real blueprint", () => {
    const blueprintHash = (title: string): string => {
      const v = bundledBlueprint!.validators.find((x) => x.title === title);
      if (!v || typeof v.hash !== "string") throw new Error(`no hash for ${title}`);
      return v.hash;
    };

    it.each([
      ["escrow", "escrow.escrow.spend"],
      ["ticketReference", "ticket_reference.ticket_reference.spend"],
      ["event", "event.event.spend"],
    ] as const)(
      "parameterless %s resolves to the blueprint hash and its address",
      (key, title) => {
        for (const networkId of [0, 1] as const) {
          const resolved = resolveBundledScripts(makeDeployment(networkId))[key];
          expect(resolved.hash).toBe(blueprintHash(title));
          // The code witnesses, reference scripts and certificates carry
          // hashes to the same script.
          expect(resolveScriptHash(resolved.code, LANGUAGE_VERSION)).toBe(resolved.hash);
          expect(deserializeAddress(resolved.address).scriptHash).toBe(resolved.hash);
        }
      },
    );

    it("parameterizes lot with the blueprint hashes of ticket_reference and escrow", () => {
      const dep = makeDeployment(0);
      const scripts = resolveBundledScripts(dep);
      const expectedLot = applyParamsToScript(
        findValidator(bundledBlueprint!, "lot.spend"),
        [
          builtinByteString(scripts.settingsRef.policyId),
          builtinByteString(scripts.settingsRef.tokenName),
          builtinByteString(scripts.tickets.hash),
          builtinByteString(blueprintHash("ticket_reference.ticket_reference.spend")),
          builtinByteString(blueprintHash("escrow.escrow.spend")),
        ],
        "JSON",
      );
      expect(scripts.lot.hash).toBe(resolveScriptHash(expectedLot, LANGUAGE_VERSION));
      expect(resolveScriptHash(scripts.lot.code, LANGUAGE_VERSION)).toBe(scripts.lot.hash);
    });

    it("parameterizes event_policy with the blueprint hash of event", () => {
      const scripts = resolveBundledScripts(makeDeployment(0));
      const seed = { txHash: "cc".repeat(32), outputIndex: 0 };
      const expected = applyParamsToScript(
        findValidator(bundledBlueprint!, "event_policy.mint"),
        [
          { constructor: 0, fields: [{ bytes: seed.txHash }, { int: seed.outputIndex }] },
          builtinByteString(blueprintHash("event.event.spend")),
          builtinByteString(scripts.lot.hash),
        ],
        "JSON",
      );
      expect(scripts.eventPolicyFor(seed).policyId).toBe(
        resolveScriptHash(expected, LANGUAGE_VERSION),
      );
    });
  });
});
