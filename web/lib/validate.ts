// Field parsers for the forms. Messages are for end users: percentages as "12.5%",
// never basis points or SDK field names.
import { BP } from "zanahoria-shared";
import { pct } from "./format";

export type Parsed<T> = T | { error: string };

/** "12.5" → 1250 bp (percent with up to 2 decimals, "," accepted). */
export function parsePercent(text: string, opts: { max?: number } = {}): Parsed<{ bp: number }> {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return { error: "Enter a percentage, e.g. 5 or 2.5" };
  if (/\.\d{3,}$/.test(t)) return { error: "Use at most 2 decimals (e.g. 1.25%)" };
  const bp = Math.round(Number(t) * 100);
  if (opts.max !== undefined && bp > opts.max) return { error: `Must be between 0% and ${pct(opts.max)}` };
  return { bp };
}

/** Whole number within [min, max]. */
export function parseWhole(text: string, opts: { min: number; max?: number }): Parsed<{ value: number }> {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return { error: "Enter a whole number" };
  const value = Number(t);
  if (opts.max !== undefined && (value < opts.min || value > opts.max)) return { error: `Must be between ${opts.min} and ${opts.max}` };
  if (value < opts.min) return { error: `Must be at least ${opts.min}` };
  return { value };
}

export const isError = <T>(p: Parsed<T>): p is { error: string } => "error" in (p as object);

export const PERCENT_MAX = BP;
