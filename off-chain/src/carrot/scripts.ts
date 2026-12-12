import {
  applyParamsToScript,
  builtinByteString,
  core,
  outputReference,
  resolveScriptHash,
  serializePlutusScript,
} from "@meshsdk/core";
import { BlueprintMissingError } from "zanahoria-shared/domain";

import { settingsRefFor } from "../settings.js";
import {
  type Blueprint,
  bundledBlueprint,
  findValidator,
  LANGUAGE_VERSION,
  type SettingsRef,
} from "./blueprint.js";
import type { CarrotDeployment, OutRef } from "./deployment.js";

/**
 * Expected blueprint titles and parameter names in exact declaration order
 * (spec/carrot.md §6).
 */
export const BLUEPRINT_CONTRACT = [
  { title: "ticket_reference.ticket_reference.spend", params: [] },
  { title: "escrow.escrow.spend", params: [] },
  { title: "escrow.escrow.withdraw", params: [] },
  { title: "escrow.escrow.publish", params: [] },
  { title: "tickets.tickets.spend", params: ["settings_policy", "settings_name"] },
  {
    title: "lot.lot.spend",
    params: [
      "settings_policy",
      "settings_name",
      "tickets_script",
      "reference_script",
      "escrow_script",
    ],
  },
  { title: "event.event.spend", params: [] },
  {
    title: "event_policy.event_policy.mint",
    params: ["seed", "event_script", "lot_script"],
  },
] as const;

type BlueprintValidator = Blueprint["validators"][number] & {
  parameters?: { title?: string }[];
};

/**
 * Assert that a CIP-57 blueprint matches the Carrot §6 contract: every
 * required validator title is present and its parameters match in count and
 * order (EC-L3-03).
 */
export function assertBlueprintContract(blueprint: Blueprint): void {
  const byTitle = new Map<string, BlueprintValidator>();
  for (const v of blueprint.validators) {
    byTitle.set(v.title, v as BlueprintValidator);
  }

  for (const expected of BLUEPRINT_CONTRACT) {
    const found = byTitle.get(expected.title);
    if (!found) {
      throw new Error(
        `Missing required validator "${expected.title}" in blueprint. ` +
          `Available: ${blueprint.validators.map((v) => v.title).join(", ")}`,
      );
    }

    const actualParams = (found.parameters ?? []).map((p) => p.title ?? "");
    if (actualParams.length !== expected.params.length) {
      throw new Error(
        `Validator "${expected.title}" parameter count mismatch: ` +
          `expected ${expected.params.length} (${expected.params.join(", ")}), ` +
          `got ${actualParams.length} (${actualParams.join(", ")})`,
      );
    }
    for (let i = 0; i < expected.params.length; i++) {
      if (actualParams[i] !== expected.params[i]) {
        throw new Error(
          `Validator "${expected.title}" parameter #${i} mismatch: ` +
            `expected "${expected.params[i]}", got "${actualParams[i]}"`,
        );
      }
    }
  }
}

export type ResolvedScript = {
  code: string;
  hash: string;
  /** Canonical enterprise script address (no stake credential, spec §6). */
  address: string;
};

export type ResolvedPolicy = {
  code: string;
  policyId: string;
};

export type ResolvedScripts = {
  networkId: 0 | 1;
  settingsRef: SettingsRef;
  ticketReference: ResolvedScript;
  escrow: ResolvedScript;
  tickets: ResolvedScript;
  lot: ResolvedScript;
  event: ResolvedScript;
  /** Derive the per-event minting policy `E` for a given seed UTxO (§4.1, §6). */
  eventPolicyFor(seed: OutRef): ResolvedPolicy;
};

/**
 * A blueprint's `compiledCode` is single-CBOR, while its `hash` (and the hash
 * the ledger checks for a script witness, reference script or certificate) is
 * over the double-CBOR form, which `applyParamsToScript` already returns.
 * Bring a parameterless validator's code to that same form so its hash and
 * address match the blueprint. Normalizing (rather than wrapping once more)
 * leaves code that is already double-CBOR as it is.
 */
function parameterlessCode(blueprint: Blueprint, suffix: string): string {
  return core.normalizePlutusScript(findValidator(blueprint, suffix), "DoubleCBOR");
}

function resolveSpendScript(code: string, networkId: 0 | 1): ResolvedScript {
  const hash = resolveScriptHash(code, LANGUAGE_VERSION);
  const { address } = serializePlutusScript(
    { code, version: LANGUAGE_VERSION },
    undefined,
    networkId,
  );
  return { code, hash, address };
}

/**
 * Resolve all global Carrot scripts from a blueprint and deployment in the
 * exact §6 dependency order:
 *   ticket_reference → escrow → tickets → lot → event → event_policy(seed).
 */
export function resolveScripts(
  blueprint: Blueprint | null,
  deployment: Pick<CarrotDeployment, "networkId" | "settings">,
): ResolvedScripts {
  if (blueprint === null) {
    throw new BlueprintMissingError();
  }

  const { networkId } = deployment;
  const settingsRef = settingsRefFor(deployment.settings, networkId);

  // 1. ticket_reference (no parameters)
  const ticketReferenceCode = parameterlessCode(blueprint, "ticket_reference.spend");
  const ticketReference = resolveSpendScript(ticketReferenceCode, networkId);

  // 2. escrow (no parameters)
  const escrowCode = parameterlessCode(blueprint, "escrow.spend");
  const escrow = resolveSpendScript(escrowCode, networkId);

  // 3. tickets(settings_policy, settings_name)
  const ticketsBase = findValidator(blueprint, "tickets.spend");
  const ticketsCode = applyParamsToScript(
    ticketsBase,
    [
      builtinByteString(settingsRef.policyId),
      builtinByteString(settingsRef.tokenName),
    ],
    "JSON",
  );
  const tickets = resolveSpendScript(ticketsCode, networkId);

  // 4. lot(settings_policy, settings_name, tickets_script, reference_script, escrow_script)
  const lotBase = findValidator(blueprint, "lot.spend");
  const lotCode = applyParamsToScript(
    lotBase,
    [
      builtinByteString(settingsRef.policyId),
      builtinByteString(settingsRef.tokenName),
      builtinByteString(tickets.hash),
      builtinByteString(ticketReference.hash),
      builtinByteString(escrow.hash),
    ],
    "JSON",
  );
  const lot = resolveSpendScript(lotCode, networkId);

  // 5. event (no parameters)
  const eventCode = parameterlessCode(blueprint, "event.spend");
  const event = resolveSpendScript(eventCode, networkId);

  // 6. event_policy(seed, event_script, lot_script)
  const eventPolicyBase = findValidator(blueprint, "event_policy.mint");
  const eventPolicyFor = (seed: OutRef): ResolvedPolicy => {
    const code = applyParamsToScript(
      eventPolicyBase,
      [
        outputReference(seed.txHash, seed.outputIndex),
        builtinByteString(event.hash),
        builtinByteString(lot.hash),
      ],
      "JSON",
    );
    return {
      code,
      policyId: resolveScriptHash(code, LANGUAGE_VERSION),
    };
  };

  return {
    networkId,
    settingsRef,
    ticketReference,
    escrow,
    tickets,
    lot,
    event,
    eventPolicyFor,
  };
}

/** Resolve all Carrot scripts from the build-time bundled blueprint. */
export function resolveBundledScripts(
  deployment: Pick<CarrotDeployment, "networkId" | "settings">,
): ResolvedScripts {
  return resolveScripts(bundledBlueprint, deployment);
}
