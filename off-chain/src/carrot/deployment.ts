import { ValidationError } from "zanahoria-shared/domain";

import type { SettingsDeployment } from "../settings.js";

/** Default filename for the persisted Carrot deployment (L3.3). */
export const CARROT_DEPLOYMENT_FILE = "carrot.deployment.json";

export type OutRef = {
  txHash: string;
  outputIndex: number;
};

export type DeploymentNetwork = "devnet" | "preview" | "preprod" | "mainnet";

export type GlobalScriptKey =
  | "ticketReference"
  | "escrow"
  | "tickets"
  | "lot"
  | "event";

/**
 * Public chain state describing a deployed Carrot protocol instance:
 * network, Settings parameters, deployed reference script UTxOs, and whether
 * the escrow stake credential has been registered.
 */
export type CarrotDeployment = {
  network: DeploymentNetwork;
  networkId: 0 | 1;
  settings: SettingsDeployment;
  referenceScripts: Partial<Record<GlobalScriptKey, OutRef>>;
  escrowStakeRegistered: boolean;
};

const VALID_NETWORKS = new Set<DeploymentNetwork>([
  "devnet",
  "preview",
  "preprod",
  "mainnet",
]);

const VALID_SCRIPT_KEYS = new Set<GlobalScriptKey>([
  "ticketReference",
  "escrow",
  "tickets",
  "lot",
  "event",
]);

const TX_HASH_RE = /^[0-9a-f]{64}$/;
const PKH_RE = /^[0-9a-f]{56}$/;

function assertOutRef(value: unknown, label: string): OutRef {
  if (!value || typeof value !== "object") {
    throw new ValidationError(`${label}: expected OutRef object`);
  }
  const { txHash, outputIndex } = value as Record<string, unknown>;
  if (typeof txHash !== "string" || !TX_HASH_RE.test(txHash)) {
    throw new ValidationError(`${label}.txHash: expected 64 lowercase hex chars`);
  }
  if (typeof outputIndex !== "number" || !Number.isInteger(outputIndex) || outputIndex < 0) {
    throw new ValidationError(`${label}.outputIndex: expected non-negative integer`);
  }
  return { txHash, outputIndex };
}

/** Validate and parse a JSON string into a `CarrotDeployment`. */
export function parseCarrotDeployment(raw: string): CarrotDeployment {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    throw new ValidationError(
      `Invalid deployment JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!obj || typeof obj !== "object") {
    throw new ValidationError("Deployment JSON must be an object");
  }
  const data = obj as Record<string, unknown>;

  if (
    typeof data.network !== "string" ||
    !VALID_NETWORKS.has(data.network as DeploymentNetwork)
  ) {
    throw new ValidationError(
      `deployment.network must be one of devnet|preview|preprod|mainnet`,
    );
  }

  if (data.networkId !== 0 && data.networkId !== 1) {
    throw new ValidationError("deployment.networkId must be 0 or 1");
  }

  if (!data.settings || typeof data.settings !== "object") {
    throw new ValidationError("deployment.settings is required");
  }
  const s = data.settings as Record<string, unknown>;
  const seedUtxo = assertOutRef(s.seedUtxo, "deployment.settings.seedUtxo");
  if (typeof s.authKeyHash !== "string" || !PKH_RE.test(s.authKeyHash)) {
    throw new ValidationError("deployment.settings.authKeyHash must be 56 hex chars");
  }
  if (typeof s.applyDelay !== "number" || !Number.isSafeInteger(s.applyDelay) || s.applyDelay < 0) {
    throw new ValidationError("deployment.settings.applyDelay must be a non-negative integer");
  }

  if (!data.referenceScripts || typeof data.referenceScripts !== "object") {
    throw new ValidationError("deployment.referenceScripts must be an object");
  }
  const referenceScripts: Partial<Record<GlobalScriptKey, OutRef>> = {};
  for (const [k, v] of Object.entries(data.referenceScripts as Record<string, unknown>)) {
    if (!VALID_SCRIPT_KEYS.has(k as GlobalScriptKey)) {
      throw new ValidationError(`Unknown referenceScripts key: ${k}`);
    }
    if (v !== undefined) {
      referenceScripts[k as GlobalScriptKey] = assertOutRef(
        v,
        `deployment.referenceScripts.${k}`,
      );
    }
  }

  if (typeof data.escrowStakeRegistered !== "boolean") {
    throw new ValidationError("deployment.escrowStakeRegistered must be a boolean");
  }

  return {
    network: data.network as DeploymentNetwork,
    networkId: data.networkId,
    settings: {
      seedUtxo,
      authKeyHash: s.authKeyHash,
      applyDelay: s.applyDelay,
    },
    referenceScripts,
    escrowStakeRegistered: data.escrowStakeRegistered,
  };
}

/** Serialize a `CarrotDeployment` to pretty-printed JSON with trailing newline. */
export function serializeCarrotDeployment(deployment: CarrotDeployment): string {
  return `${JSON.stringify(deployment, null, 2)}\n`;
}
