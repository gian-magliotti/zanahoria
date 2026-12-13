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
const CHAIN_DOWN = "Can't reach Cardano right now. Please try again in a minute.";
const NO_FUNDS = "You don't have enough ADA in your wallet for this. Add funds and try again.";
const CHANGED = "The event or your wallet changed a moment ago. Please try again.";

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
  SIGN_DATA_UNSUPPORTED: "Your wallet can't sign this message. Try another wallet or Continue with Google.",
  BLUEPRINT_MISSING: "Carrot isn't available right now. Please try again later.",
  INSUFFICIENT_FUNDS: NO_FUNDS,
  INSUFFICIENT_COLLATERAL: NO_FUNDS,
  TX_TOO_LARGE: "That's too much for one transaction. Use fewer staff members or voucher types.",
};

/**
 * Messages of the API, the SDK, the wallets and Cardano → plain language. The first
 * match wins. Real answers from preprod are in error-text.test.ts.
 */
const BY_MESSAGE: [RegExp, string][] = [
  // API
  [/validation failed \((policy|token|number): /i, "This link isn't valid. Check that you copied all of it."],
  [/sign in first/i, "Your session expired. Please sign in again."],
  [/nonce expired/i, "The sign-in request expired. Please try again."],
  [/invalid signature/i, "We couldn't verify your wallet's signature. Please try again."],
  [/unsupported wallet address/i, "This wallet address isn't supported. Try another wallet."],
  [/key hash is not in the on-chain staff/i, "That person is not on this event's staff."],
  [/does not exist on-chain/i, "The event isn't on the blockchain yet. Wait a few seconds and try again."],
  [/register the event metadata first/i, "Save the event details first."],
  [/email already linked/i, "That email is already linked to another wallet."],
  [/user no longer exists/i, "Your account no longer exists. Please sign in again."],
  [/transaction changed between signatures/i, "The request changed. Please scan again."],
  [/changed concurrently/i, "Someone else just updated this. Please try again."],
  [/^request is (taken|submitted)/i, "This request is already being confirmed."],
  [/^request is /i, "This request is no longer open. Scan the guest's code again."],
  // Cardano, when the transaction is sent
  [/MissingVKeyWitnesses|does not have the secret key/i, "That was signed with another account. Switch your wallet to the one you signed in with and try again."],
  [/OutsideValidityInterval/, "It took too long to sign. Please try again."],
  [/BadInputsUTxO|unknown transaction input|already spent|inputs are spent|ConflictingInputs|just sold/i, CHANGED],
  [/no eligible ADA-only|no UTxOs found in wallet|insufficient|ValueNotConserved/i, NO_FUNDS],
  [/settings utxo not found|ECONN|failed to fetch|network ?error|timed? ?out|rate limit|too many requests|\b(429|50[234])\b/i, CHAIN_DOWN],
  // Wallets
  [/signing wallet is required/i, "Your wallet isn't connected. Connect it and try again."],
  [/popup blocked/i, "Your browser blocked the wallet's window. Allow pop-ups for this site and try again."],
  [/declined|refused|rejected by|window was closed|user (cancel|reject|abort)/i, "Cancelled in your wallet. Nothing was sent."],
  // Rules of the event
  [/not OnSale|when event (is|status)/i, "The event's status changed, so this is no longer possible. Reload the page."],
  [/at or after distributionDate/i, "It's too late: the payout date has passed."],
  [/before distributionDate/i, "Everyone can be paid from the payout date on."],
  [/at or after eventDate/i, "It's too late: the event has already started."],
  [/eventDate must be in the future/i, "The event date must be in the future."],
  [/at\/after withdrawFrom/i, "You can move this ticket to your wallet once the event is over."],
  [/is not active on event|active staff member .* not found/i, "That person isn't active staff of this event."],
  [/voucher\(s\) but only|holds no vouchers/i, "There aren't enough vouchers left on this ticket."],
  [/redemption of their own ticket/i, "Staff can't redeem vouchers from their own ticket."],
  [/no lots are eligible/i, "There is nothing to recover yet."],
  [/not found in wallet|requires either lockedTicket/i, "This ticket isn't in the wallet you connected."],
  [/exceeds safe limit/i, "That's too much for one transaction. Use fewer staff members or voucher types."],
];

/** Hex ids, code names or ledger jargon: never shown as is. */
const TECHNICAL =
  /[0-9a-f]{16,}|\b(utxo|datum|redeemer|lovelace|validator|cbor|bp|networkid|blueprint)\b|\((EC|D|X|L\d)[-.]|L\d\.\d|\b[a-z]+[A-Z]\w*|[{}[\]]/;
const isTechnical = (m: string) => TECHNICAL.test(m) || /\b(utxo|cbor)\b/i.test(m) || m.length > 200;

const sentence = (m: string): string => {
  const t = m.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : ".");
};

/** Not everything thrown is an Error: wallets throw `{ code, info }` and the chain provider plain text. */
function rawMessage(e: unknown): string {
  if (typeof e === "string") return e;
  const o = (e ?? {}) as { message?: unknown; info?: unknown };
  return typeof o.message === "string" ? o.message : typeof o.info === "string" ? o.info : "";
}

/** Someone else used the same piece of the event first: building the transaction again fixes it. */
export const isContention = (e: unknown): boolean =>
  ["LOT_CONTENTION", "STALE_REFERENCE"].includes((e as { code?: string } | null)?.code ?? "") ||
  /just sold|retry|BadInputsUTxO|unknown transaction input|already spent|inputs are spent|ConflictingInputs/i.test(rawMessage(e));

export function errorText(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  const message = rawMessage(e);
  if (/chain provider did not answer/i.test(message)) return CHAIN_DOWN;
  if (code === "NETWORK") return API_DOWN;
  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code]!;
  const hit = BY_MESSAGE.find(([re]) => re.test(message));
  if (hit) return hit[1];
  if (code === "PROVIDER_FAILED") return CHAIN_DOWN;
  if (code === "WALLET_FAILED") return "Your wallet didn't answer. Unlock it and try again.";
  if (/^[a-z]+(_[a-z]+)+$/.test(message)) return sentence(message.replace(/_/g, " "));
  if (!message || isTechnical(message)) return GENERIC;
  if (e instanceof CarrotError) {
    return ["VALIDATION_ERROR", "INVALID_EVENT_STATE", "UNAUTHORIZED"].includes(e.code) ? sentence(message) : GENERIC;
  }
  if (e instanceof ApiError) return e.status === 503 ? CHAIN_DOWN : e.status >= 500 ? GENERIC : sentence(message);
  return e instanceof Error ? message : GENERIC;
}
