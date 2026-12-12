import type { Currency } from "./types.js";

/** Basis points denominator (10_000 = 100%). */
export const BP = 10_000;

/** Minimum ticket price in lovelace (2 ADA, spec §5 / §7.0). */
export const MIN_TICKET_PRICE = 2_000_000n;

/** Maximum number of staff members per event (spec §7.0). */
export const MAX_STAFF = 10;

/** Maximum number of lots per event (spec §7.0). */
export const MAX_LOTS = 20;

/** Upper bound for default lot count: `min(10, max_tickets)` (spec §8). */
export const DEFAULT_MAX_LOTS = 10;

/** Length of a 28-byte hex-encoded blake2b-224 hash (PKH / PolicyId / ScriptHash). */
export const HASH_28_HEX_LENGTH = 56;

/** ADA currency representation (empty policy and asset name, spec §5). */
export const ADA_CURRENCY = { policy: "", name: "" } as const satisfies Currency;

/** Hex-encoded token names under an event policy `E` (spec §4.1). */
export const EVENT_TOKEN_NAME = "4556454e54"; // "EVENT"
export const LOT_TOKEN_NAME = "4c4f54"; // "LOT"
export const VOUCHER_TOKEN_NAME = "564f5543484552"; // "VOUCHER"

/** CIP-68 asset name prefixes (spec §4.1 / §8). */
export const CIP68_REFERENCE_LABEL = "000643b0"; // (100)
export const CIP68_USER_LABEL = "000de140"; // (222)
