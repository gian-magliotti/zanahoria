// L4.12 seam: the one place the API gets the real CarrotClient from L3
// (`createCarrotClient`, plan step L3.14). Until L3 ships it, CARROT_CHAIN=real
// fails at boot with a clear message; the rest of the API only sees the
// CarrotClient interface, so nothing else changes when it lands.
//
// The API only reads the chain (queries, verifyTicketQr): it needs a provider
// and the deployment, never a signing wallet.
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";

/** Options handed to L3's factory. Adjust here if its final signature differs. */
export interface RealClientOptions {
  network: AppConfig["network"];
  /** Local devnet indexer (Yaci) when INDEXER_URL is set (the .env seam). */
  indexerUrl: string | null;
  /** Hosted provider endpoint (Blockfrost-compatible, e.g. Demeter) otherwise. */
  providerUrl: string | null;
}

type Factory = (opts: Record<string, unknown>) => CarrotClient | Promise<CarrotClient>;

export function realClientOptions(env: NodeJS.ProcessEnv, network: AppConfig["network"]): RealClientOptions {
  return {
    network,
    indexerUrl: env.INDEXER_URL?.trim() || null,
    providerUrl: env.CHAIN_PROVIDER_URL?.trim() || null,
  };
}

export async function createRealClient(opts: RealClientOptions): Promise<CarrotClient> {
  const offChain = (await import("zanahoria-off-chain")) as Record<string, unknown>;
  const factory = offChain.createCarrotClient as Factory | undefined;
  if (typeof factory !== "function") {
    throw new Error(
      "CARROT_CHAIN=real needs createCarrotClient from zanahoria-off-chain (L3.14), which is not merged yet. Use CARROT_CHAIN=mock.",
    );
  }
  if (!opts.indexerUrl && !opts.providerUrl) {
    throw new Error("CARROT_CHAIN=real needs INDEXER_URL (local devnet) or CHAIN_PROVIDER_URL (hosted provider).");
  }
  const node = await import("zanahoria-off-chain/node");
  const provider = node.createProvider(
    opts.indexerUrl ? { kind: "yaci", url: opts.indexerUrl } : { kind: "blockfrost", url: opts.providerUrl! },
  );
  return factory({ provider, network: opts.network, deployment: node.loadDeployment() });
}
