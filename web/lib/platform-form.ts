// Platform config form (admin): blank fields keep the current value.
import type { PlatformConfig } from "zanahoria-shared";
import { parseAda } from "./format";
import { isError, parsePercent, PERCENT_MAX } from "./validate";

export interface PlatformFormValues {
  feePct: string;
  feeFixed: string;
  resalePct: string;
}

export type PlatformFormErrors = Partial<Record<keyof PlatformFormValues, string>>;

export function platformPatch(v: PlatformFormValues): { patch: Partial<PlatformConfig> | null; errors: PlatformFormErrors } {
  const patch: Partial<PlatformConfig> = {};
  const errors: PlatformFormErrors = {};
  if (v.feePct.trim()) {
    const p = parsePercent(v.feePct, { max: PERCENT_MAX });
    if (isError(p)) errors.feePct = p.error;
    else patch.feeBp = p.bp;
  }
  if (v.feeFixed.trim()) {
    const lovelace = parseAda(v.feeFixed);
    if (lovelace === null) errors.feeFixed = "Enter an amount in ADA, e.g. 1 or 0.5";
    else patch.feeFixed = lovelace;
  }
  if (v.resalePct.trim()) {
    const p = parsePercent(v.resalePct, { max: PERCENT_MAX });
    if (isError(p)) errors.resalePct = p.error;
    else patch.resaleFeeBp = p.bp;
  }
  const ok = Object.keys(errors).length === 0 && Object.keys(patch).length > 0;
  return { patch: ok ? patch : null, errors };
}
