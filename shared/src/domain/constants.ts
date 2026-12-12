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

/**
 * Voucher names (L2.12): `"VOUCHER_" ++ code`, one token per voucher type. A
 * code is 1 to 16 bytes; an event lists at most 10 of them (repeats allowed).
 */
export const VOUCHER_PREFIX = "564f55434845525f"; // "VOUCHER_"
export const MAX_VOUCHER_CODES = 10;
export const MAX_VOUCHER_CODE_BYTES = 16;

/**
 * Code used when a `CreateEventInput` with `vouchersPerTicket > 0` names no
 * codes: "GENERAL". Provisional, until the organizer UI lets them be chosen
 * (L3/L4).
 */
export const DEFAULT_VOUCHER_CODE = "47454e4552414c";

/** `"VOUCHER_" ++ code`, both hex. */
export function voucherTokenName(codeHex: string): string {
  return VOUCHER_PREFIX + codeHex;
}

/** The hex code of a voucher name, or `null` if `nameHex` is not one. */
export function voucherCodeOf(nameHex: string): string | null {
  if (!nameHex.startsWith(VOUCHER_PREFIX)) return null;
  const code = nameHex.slice(VOUCHER_PREFIX.length);
  const bytes = code.length / 2;
  return bytes >= 1 && bytes <= MAX_VOUCHER_CODE_BYTES && code.length % 2 === 0 ? code : null;
}

/**
 * The vouchers ticket `n ≥ 1` receives (spec §7.3, L2.12): for `i` in
 * `0..perTicket-1`, one of `vouchers[((n-1)·perTicket + i) mod len]`, repeats
 * summed. Keyed by hex code, in first-seen order.
 */
export function ticketVouchers(
  vouchers: readonly string[],
  perTicket: number,
  n: number,
): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const len = vouchers.length;
  if (len === 0 || perTicket <= 0) return out;
  const full = BigInt(Math.floor(perTicket / len));
  const rest = perTicket % len;
  const start = Number(((BigInt(n) - 1n) * BigInt(perTicket)) % BigInt(len));
  vouchers.forEach((code, j) => {
    const q = full + (((j - start + len) % len) < rest ? 1n : 0n);
    if (q > 0n) out.set(code, (out.get(code) ?? 0n) + q);
  });
  return out;
}

/** CIP-68 asset name prefixes (spec §4.1 / §8). */
export const CIP68_REFERENCE_LABEL = "000643b0"; // (100)
export const CIP68_USER_LABEL = "000de140"; // (222)
