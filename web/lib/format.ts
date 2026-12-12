import { BP, CarrotError } from "zanahoria-shared";
import { API_DOWN, ApiError } from "./api";

/** 25000000n → "25", 2500000n → "2.5" (lovelace → ADA, no trailing zeros). */
export function formatAda(lovelace: bigint): string {
  const neg = lovelace < 0n;
  const v = neg ? -lovelace : lovelace;
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

export const ada = (lovelace: bigint | string | null | undefined): string =>
  lovelace === null || lovelace === undefined ? "—" : `₳ ${formatAda(BigInt(lovelace))}`;

export const pct = (bp: number | null | undefined): string =>
  bp === null || bp === undefined ? "—" : `${Number(((bp / BP) * 100).toFixed(2))}%`;

export const short = (hex: string, n = 8): string => (hex.length > 2 * n ? `${hex.slice(0, n)}…${hex.slice(-4)}` : hex);

export const date = (ms: number | null | undefined): string =>
  ms ? new Date(ms).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }) : "—";

export const day = (ms: number | null | undefined): string =>
  ms ? new Date(ms).toLocaleDateString("en-US", { dateStyle: "medium" }) : "—";

/** ADA text → lovelace; null when not a valid amount (max 6 decimals). */
export function parseAda(text: string): bigint | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,6})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}

const GENERIC = "Something went wrong. Please try again.";

/** SDK / chain error codes → what the user reads. */
const BY_CODE: Record<string, string> = {
  SOLD_OUT: "This event is sold out.",
  LOT_CONTENTION: "Many people are buying right now. Please try again in a few seconds.",
  STALE_REFERENCE: "The event changed a moment ago. Please try again.",
  PLATFORM_PAUSED: "Sales are paused by the platform for now. Please try again later.",
  RESALE_PRICE_EXCEEDS_CAP: "That price is above the resale limit for this ticket.",
  TICKET_LISTED: "This ticket is listed for resale. Unlist it first.",
  TICKET_NOT_LISTED: "This ticket is no longer for sale.",
  TICKET_NOT_FOUND: "Ticket not found.",
  EVENT_NOT_FOUND: "Event not found.",
  REFUND_PENDING: "Claim your refund first.",
  SIGN_DATA_UNSUPPORTED: "Your wallet can't sign the sign-in message. Try another wallet or Continue with Google.",
  BLUEPRINT_MISSING: "Carrot isn't available right now. Please try again later.",
};

/** Technical API messages → plain language (matched by substring). */
const BY_MESSAGE: [string, string][] = [
  ["nonce expired", "The sign-in request expired. Please try again."],
  ["invalid signature", "We couldn't verify your wallet's signature. Please try again."],
  ["unsupported wallet address", "This wallet address isn't supported. Try another wallet."],
  ["key hash is not in the on-chain staff", "That person is not on this event's staff."],
  ["does not exist on-chain", "The event isn't on the blockchain yet. Wait a few seconds and try again."],
  ["register the event metadata first", "Save the event details first."],
  ["email already linked", "That email is already linked to another wallet."],
  ["user no longer exists", "Your account no longer exists. Please sign in again."],
  ["transaction changed between signatures", "The request changed. Please scan again."],
  ["changed concurrently", "Someone else just updated this. Please try again."],
];

/** Hex ids, snake_case codes or ledger jargon: never shown as is. */
const TECHNICAL = /[0-9a-f]{16,}|\b(utxo|datum|redeemer|lovelace|validator|cbor|bp)\b|\(EC-|L\d\.\d/i;

const sentence = (m: string): string => {
  const t = m.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : ".");
};

export function errorText(e: unknown): string {
  if (e instanceof CarrotError) {
    if (e.code === "NETWORK") return API_DOWN;
    if (BY_CODE[e.code]) return BY_CODE[e.code]!;
    return TECHNICAL.test(e.message) || !["VALIDATION_ERROR", "INVALID_EVENT_STATE", "UNAUTHORIZED"].includes(e.code)
      ? GENERIC
      : sentence(e.message);
  }
  if (e instanceof ApiError) {
    const m = e.message.toLowerCase();
    const hit = BY_MESSAGE.find(([k]) => m.includes(k));
    if (hit) return hit[1];
    if (/^[a-z]+(_[a-z]+)+$/.test(e.message)) return sentence(e.message.replace(/_/g, " "));
    return TECHNICAL.test(e.message) ? GENERIC : sentence(e.message);
  }
  if (e instanceof Error) return TECHNICAL.test(e.message) ? GENERIC : e.message;
  return GENERIC;
}
