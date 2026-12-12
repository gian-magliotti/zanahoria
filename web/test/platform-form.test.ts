// Platform config form: blank keeps the current value; bad input is reported per
// field (percentages as "%"), and nothing is applied while there are errors.
import { describe, expect, it } from "vitest";
import { platformPatch } from "@/lib/platform-form";

describe("platform config form", () => {
  it("builds the patch from the filled fields only", () => {
    expect(platformPatch({ feePct: "2.5", feeFixed: "", resalePct: "" })).toEqual({ patch: { feeBp: 250 }, errors: {} });
    expect(platformPatch({ feePct: "", feeFixed: "1.5", resalePct: "3" })).toEqual({
      patch: { feeFixed: 1_500_000n, resaleFeeBp: 300 },
      errors: {},
    });
  });

  it("reports bad values and applies nothing", () => {
    const r = platformPatch({ feePct: "abc", feeFixed: "-1", resalePct: "120" });
    expect(r.patch).toBeNull();
    expect(r.errors).toEqual({
      feePct: "Enter a percentage, e.g. 5 or 2.5",
      feeFixed: "Enter an amount in ADA, e.g. 1 or 0.5",
      resalePct: "Must be between 0% and 100%",
    });
  });

  it("an empty form has nothing to apply", () => {
    expect(platformPatch({ feePct: "", feeFixed: "", resalePct: "" })).toEqual({ patch: null, errors: {} });
  });
});
