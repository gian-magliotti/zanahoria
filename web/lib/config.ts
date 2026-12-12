// Public runtime config (NEXT_PUBLIC_* are inlined at build time).
export const NETWORK = (process.env.NEXT_PUBLIC_CARDANO_NETWORK ?? "preprod") as "preprod" | "preview" | "mainnet";
/** CIP-30 network id the wallet must report: 0 for testnets, 1 for mainnet. */
export const NETWORK_ID = NETWORK === "mainnet" ? 1 : 0;
export const CHAIN_MODE = (process.env.NEXT_PUBLIC_CARROT_CHAIN === "real" ? "real" : "mock") as "mock" | "real";
/** UTXOS project id (social login + on-ramp). Blank hides "Continue with Google". */
export const UTXOS_PROJECT_ID = process.env.NEXT_PUBLIC_UTXOS_PROJECT_ID ?? "";

export const CHAIN_PROVIDER = (process.env.NEXT_PUBLIC_CHAIN_PROVIDER ?? "koios") as "koios" | "blockfrost";
/** Optional Koios API key (JWT). Blank uses Koios public tier. */
export const KOIOS_API_KEY = (process.env.NEXT_PUBLIC_KOIOS_API_KEY ?? "").trim();
/** Required only when NEXT_PUBLIC_CHAIN_PROVIDER=blockfrost. */
export const BLOCKFROST_PROJECT_ID = (process.env.NEXT_PUBLIC_BLOCKFROST_PROJECT_ID ?? "").trim();
/** Optional local Yaci devnet indexer URL (e.g. http://localhost:8080/api/v1/). */
export const INDEXER_URL = (process.env.NEXT_PUBLIC_INDEXER_URL ?? "").trim();
/** Optional inline carrot.deployment.json (blank fetches /api/chain/deployment). */
export const CARROT_DEPLOYMENT_JSON = (process.env.NEXT_PUBLIC_CARROT_DEPLOYMENT ?? "").trim();
