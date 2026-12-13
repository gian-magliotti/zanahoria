// Public runtime config (NEXT_PUBLIC_* are inlined at build time).
export const NETWORK = (process.env.NEXT_PUBLIC_CARDANO_NETWORK ?? "preprod") as "preprod" | "preview" | "mainnet";
/** CIP-30 network id the wallet must report: 0 for testnets, 1 for mainnet. */
export const NETWORK_ID = NETWORK === "mainnet" ? 1 : 0;
export const CHAIN_MODE = (process.env.NEXT_PUBLIC_CARROT_CHAIN === "real" ? "real" : "mock") as "mock" | "real";
/** UTXOS project id (social login + on-ramp). Blank hides "Continue with Google". */
export const UTXOS_PROJECT_ID = process.env.NEXT_PUBLIC_UTXOS_PROJECT_ID ?? "";

/** Optional local Yaci devnet indexer URL (e.g. http://localhost:8080/api/v1/). */
export const INDEXER_URL = (process.env.NEXT_PUBLIC_INDEXER_URL ?? "").trim();
