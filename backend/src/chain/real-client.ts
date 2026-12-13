// L4.12 seam: the one place the API gets the real CarrotClient from L3
// (`createCarrotClient`, plan step L3.14). The API only reads the chain
// (queries, verifyTicketQr): it needs a provider and the deployment, never a
// signing wallet.
import { derive, honest } from "./honest-provider.js";
import { SharedReads, SharingTime } from "./shared-reads.js";
import { fileURLToPath } from "node:url";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";

/** The deployment in the repo, whatever folder the API is started from (Render starts it at the root). */
const DEPLOYMENT_FILE = fileURLToPath(new URL("../../../off-chain/carrot.deployment.json", import.meta.url));

/** Options handed to L3's factory. */
export interface RealClientOptions {
  network: AppConfig["network"];
  /** Local devnet indexer (Yaci) when INDEXER_URL is set (the .env seam). */
  indexerUrl: string | null;
  /** Hosted Blockfrost-compatible endpoint when CHAIN_PROVIDER_URL is set. */
  providerUrl: string | null;
  /** Blockfrost project id (BLOCKFROST_PROJECT_ID). */
  blockfrostProjectId: string | null;
  /** Key of a Demeter Blockfrost port (DEMETER_API_KEY). */
  demeterApiKey: string | null;
  /** Optional Koios API key (JWT); blank uses the public tier (Golden rule 3). */
  koiosApiKey: string | null;
  /** Path to `carrot.deployment.json` (defaults to the one in `off-chain/`). */
  deploymentPath: string;
}

export function realClientOptions(env: NodeJS.ProcessEnv, network: AppConfig["network"]): RealClientOptions {
  return {
    network,
    indexerUrl: env.INDEXER_URL?.trim() || null,
    providerUrl: env.CHAIN_PROVIDER_URL?.trim() || null,
    blockfrostProjectId: env.BLOCKFROST_PROJECT_ID?.trim() || null,
    demeterApiKey: env.DEMETER_API_KEY?.trim() || null,
    koiosApiKey: env.KOIOS_API_KEY?.trim() || null,
    deploymentPath: env.CARROT_DEPLOYMENT_FILE?.trim() || DEPLOYMENT_FILE,
  };
}

export interface ProviderUpstream {
  name: string;
  kind: "koios" | "blockfrost";
  url: string;
  headers: Record<string, string>;
  /** What Mesh's Blockfrost provider takes: a project id or a URL, without headers. */
  mesh?: string;
}

const host = (u: ProviderUpstream) => new URL(u.url).host;

/**
 * The public providers to try, in order: a Blockfrost-compatible URL, Blockfrost,
 * Demeter and Koios, if configured. Koios without a key is always the last one.
 */
export function providerCandidates(opts: RealClientOptions): ProviderUpstream[] {
  const { network, providerUrl, blockfrostProjectId, demeterApiKey } = opts;
  const koios = { kind: "koios" as const, url: `https://${network === "mainnet" ? "api" : network}.koios.rest/api/v1` };
  const koiosKey = opts.koiosApiKey?.replace(/^Bearer\s+/i, "");
  const list: ProviderUpstream[] = [];
  if (providerUrl) {
    list.push({ name: "CHAIN_PROVIDER_URL", kind: "blockfrost", url: providerUrl.replace(/\/+$/, ""), headers: {}, mesh: providerUrl });
  }
  if (blockfrostProjectId) {
    list.push({
      name: "Blockfrost",
      kind: "blockfrost",
      url: `https://cardano-${network}.blockfrost.io/api/v0`,
      headers: { project_id: blockfrostProjectId },
      mesh: blockfrostProjectId,
    });
  }
  if (demeterApiKey) {
    list.push({
      name: "Demeter",
      kind: "blockfrost",
      url: `https://cardano-${network}.blockfrost-m1.dmtr.host/api/v0`,
      headers: { project_id: demeterApiKey },
      mesh: `https://${demeterApiKey}.cardano-${network}.blockfrost-m1.dmtr.host/api/v0`,
    });
  }
  if (koiosKey) list.push({ name: "Koios", ...koios, headers: { authorization: `Bearer ${koiosKey}` } });
  list.push({ name: "Koios without a key", ...koios, headers: {} });
  return list;
}

/** Wrong key, or a plan that ran out. */
const REFUSED = [401, 402, 403];

/**
 * The first provider that accepts its key. Checked at the start because Mesh's
 * Blockfrost provider hides a refused key, and the app would just look empty.
 * A provider that is down for a moment is kept.
 */
export async function pickProvider(
  opts: RealClientOptions,
  warn: (message: string) => void = console.warn,
  request: typeof fetch = fetch,
): Promise<ProviderUpstream> {
  const candidates = providerCandidates(opts);
  const last = candidates.pop()!;
  for (const c of candidates) {
    if (c.name === "Blockfrost" && !opts.blockfrostProjectId!.startsWith(opts.network)) {
      warn(`BLOCKFROST_PROJECT_ID isn't of a ${opts.network} project: trying the next provider`);
      continue;
    }
    const path = c.kind === "koios" ? "tip" : "blocks/latest";
    const res = await request(`${c.url}/${path}`, { headers: c.headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res || !REFUSED.includes(res.status)) return c;
    warn(`${c.name} (${host(c)}) refused the key: trying the next provider`);
  }
  return last;
}

async function loadDeployment(opts: RealClientOptions) {
  const node = await import("zanahoria-off-chain/node");
  return node.loadCarrotDeployment(opts.deploymentPath) ?? node.loadCarrotDeployment();
}

export type ContractAddresses = Record<"tickets" | "ticketReference" | "event" | "lot" | "escrow", string>;

/** Null without a deployment. */
export async function contractAddresses(opts: RealClientOptions): Promise<ContractAddresses | null> {
  const [{ resolveBundledScripts }, deployment] = await Promise.all([import("zanahoria-off-chain"), loadDeployment(opts)]);
  if (!deployment) return null;
  const s = resolveBundledScripts(deployment);
  return {
    tickets: s.tickets.address,
    ticketReference: s.ticketReference.address,
    event: s.event.address,
    lot: s.lot.address,
    escrow: s.escrow.address,
  };
}

/** `fresh` reads the chain every time; `recent` can answer what was read a moment ago. */
export async function createRealClients(
  opts: RealClientOptions,
  picked?: ProviderUpstream | null,
  sharing = new SharingTime(),
): Promise<{ fresh: CarrotClient; recent: CarrotClient }> {
  const [offChain, node] = await Promise.all([
    import("zanahoria-off-chain"),
    import("zanahoria-off-chain/node"),
  ]);

  const deployment = await loadDeployment(opts);
  if (!deployment) {
    throw new Error(
      `CARROT_CHAIN=real needs a Carrot deployment file at "${opts.deploymentPath}". ` +
        "Run `just -f off-chain/Justfile deploy` first.",
    );
  }

  const upstream = opts.indexerUrl ? null : (picked ?? (await pickProvider(opts)));
  const providerConfig = opts.indexerUrl
    ? { kind: "yaci" as const, url: opts.indexerUrl }
    : upstream?.mesh
      ? { kind: "blockfrost" as const, url: upstream.mesh }
      : offChain.resolveProviderConfig({
          CARDANO_NETWORK: opts.network,
          KOIOS_API_KEY: upstream?.headers.authorization ?? "",
        });

  const provider = honest(node.createProvider(providerConfig));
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
  const shared = new SharedReads<Awaited<ReturnType<typeof provider.fetchAddressUTxOs>>>(sharing.ms);
  const clientOf = (how: "get" | "refresh") =>
    offChain.createCarrotClient({
      provider: derive(provider, (address, asset) => shared[how](`${address} ${asset ?? ""}`, () => provider.fetchAddressUTxOs(address, asset))),
      network,
      deployment,
    });
  return { fresh: clientOf("refresh"), recent: clientOf("get") };
}

export const createRealClient = async (opts: RealClientOptions, picked?: ProviderUpstream | null): Promise<CarrotClient> =>
  (await createRealClients(opts, picked)).fresh;
