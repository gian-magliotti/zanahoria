import { KoiosProvider, YaciProvider } from "@meshsdk/core";

import type { ChainProvider } from "./blueprint.js";

export type KoiosNetwork = "api" | "preview" | "preprod";

export type CarrotProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "koios"; network: KoiosNetwork; token: string };

function koiosNetworkFor(cardanoNetwork: string): KoiosNetwork {
  switch (cardanoNetwork) {
    case "mainnet":
      return "api";
    case "preprod":
      return "preprod";
    default:
      return "preview";
  }
}

/**
 * Resolve the chain provider from `.env` vars per Golden rule 3:
 *   - `INDEXER_URL` set -> local Yaci Blockfrost-compatible indexer.
 *   - `INDEXER_URL` blank -> public `KoiosProvider` for `CARDANO_NETWORK`.
 */
export function resolveProviderConfig(
  env: Record<string, string | undefined>,
): CarrotProviderConfig {
  const indexerUrl = (env.INDEXER_URL ?? "").trim();
  if (indexerUrl) {
    const adminUrl = (env.YACI_ADMIN_URL ?? "").trim();
    return {
      kind: "yaci",
      url: indexerUrl,
      adminUrl: adminUrl || undefined,
    };
  }

  const cardanoNetwork = (env.CARDANO_NETWORK ?? "preview").trim().toLowerCase();
  const token = (env.KOIOS_API_KEY ?? "").trim().replace(/^Bearer\s+/i, "");
  return {
    kind: "koios",
    network: koiosNetworkFor(cardanoNetwork),
    token,
  };
}

/** Construct a Mesh `ChainProvider` (`YaciProvider` or `KoiosProvider`). */
export function createCarrotProvider(config: CarrotProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  // Mesh's KoiosProvider sets `Authorization: Bearer <arg1>` whenever arg1 is
  // any string (even ""), which Koios rejects with 401 on the public tier.
  // Only pass the token when non-empty.
  return config.token
    ? new KoiosProvider(config.network, config.token)
    : new KoiosProvider(config.network, undefined as unknown as string);
}

export type RetryOptions = {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { status?: number; response?: { status?: number }; message?: string };
  if (obj.status === 429 || obj.response?.status === 429) return true;
  if (typeof obj.message === "string") {
    return /\b429\b|rate[- ]?limit|too many requests/i.test(obj.message);
  }
  return false;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Execute `fn` with exponential backoff when the provider responds with HTTP
 * 429 / rate-limit errors (EC-L3-11).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const sleep = options.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await fn();
    } catch (err) {
      if (!isRateLimitError(err) || attempt >= maxAttempts) {
        throw err;
      }
      const delay = baseDelayMs * 2 ** (attempt - 1);
      await sleep(delay);
    }
  }
}

/**
 * Paginate an offset/limit endpoint until a page returns fewer than `pageSize`
 * items (EC-L3-11).
 */
export async function fetchAllPages<T>(
  fetchPage: (offset: number, limit: number) => Promise<T[]>,
  pageSize = 100,
): Promise<T[]> {
  const results: T[] = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage(offset, pageSize);
    results.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return results;
}
