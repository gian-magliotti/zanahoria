// L4.12 seam: the one place the API gets the real CarrotClient from L3
// (`createCarrotClient`, plan step L3.14). The API only reads the chain
// (queries, verifyTicketQr): it needs a provider and the deployment, never a
// signing wallet.
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";

/** Options handed to L3's factory. */
export interface RealClientOptions {
  network: AppConfig["network"];
  /** Local devnet indexer (Yaci) when INDEXER_URL is set (the .env seam). */
  indexerUrl: string | null;
  /** Hosted Blockfrost-compatible endpoint when CHAIN_PROVIDER_URL is set. */
  providerUrl: string | null;
  /** Optional Koios API key (JWT); blank uses the public tier (Golden rule 3). */
  koiosApiKey: string | null;
  /** Path to `carrot.deployment.json` (defaults to `../off-chain/carrot.deployment.json`). */
  deploymentPath: string;
}

export function realClientOptions(env: NodeJS.ProcessEnv, network: AppConfig["network"]): RealClientOptions {
  return {
    network,
    indexerUrl: env.INDEXER_URL?.trim() || null,
    providerUrl: env.CHAIN_PROVIDER_URL?.trim() || null,
    koiosApiKey: env.KOIOS_API_KEY?.trim() || null,
    deploymentPath: env.CARROT_DEPLOYMENT_FILE?.trim() || "../off-chain/carrot.deployment.json",
  };
}

export async function createRealClient(opts: RealClientOptions): Promise<CarrotClient> {
  const [offChain, node] = await Promise.all([
    import("zanahoria-off-chain"),
    import("zanahoria-off-chain/node"),
  ]);

  const deployment =
    node.loadCarrotDeployment(opts.deploymentPath) ?? node.loadCarrotDeployment();
  if (!deployment) {
    throw new Error(
      `CARROT_CHAIN=real needs a Carrot deployment file at "${opts.deploymentPath}". ` +
        "Run `just -f off-chain/Justfile deploy` first.",
    );
  }

  const providerConfig = opts.indexerUrl
    ? { kind: "yaci" as const, url: opts.indexerUrl }
    : opts.providerUrl
      ? { kind: "blockfrost" as const, url: opts.providerUrl }
      : offChain.resolveProviderConfig({
          CARDANO_NETWORK: opts.network,
          KOIOS_API_KEY: opts.koiosApiKey ?? "",
        });

  const provider = node.createProvider(providerConfig);
  const network = opts.indexerUrl
    ? await node.resolveNetwork(
        {
          network: opts.network,
          networkId: opts.network === "mainnet" ? 1 : 0,
          provider: providerConfig,
          mnemonic: [],
        },
        provider,
      )
    : opts.network;
  return offChain.createCarrotClient({
    provider,
    network,
    deployment,
  });
}
