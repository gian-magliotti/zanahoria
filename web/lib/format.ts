import { BP } from "zanahoria-shared";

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
  ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

/** ADA text → lovelace; null when not a valid amount (max 6 decimals). */
export function parseAda(text: string): bigint | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,6})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
