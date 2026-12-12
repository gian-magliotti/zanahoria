import { describe, expect, it } from "vitest";
import { BlueprintMissingError } from "zanahoria-shared/domain";

import {
  type Blueprint,
  findValidator,
  findValidatorOptional,
  hasBundledBlueprint,
  requireBundledBlueprint,
} from "./blueprint.js";

const SAMPLE_BLUEPRINT: Blueprint = {
  validators: [
    { title: "event.event.spend", compiledCode: "aabbcc" },
    { title: "lot.lot.spend", compiledCode: "ddeeff" },
  ],
};

describe("blueprint helpers (X-2, X-3)", () => {
  it("tolerates missing validators via findValidatorOptional", () => {
    expect(findValidatorOptional(SAMPLE_BLUEPRINT, "event.spend")).toBe("aabbcc");
    expect(findValidatorOptional(SAMPLE_BLUEPRINT, "gift_card.mint")).toBeNull();
    expect(findValidatorOptional({ validators: [] }, "lot.spend")).toBeNull();
  });

  it("throws a clear error from findValidator when a required validator is absent", () => {
    expect(() => findValidator(SAMPLE_BLUEPRINT, "missing.spend")).toThrow(
      /Validator "missing.spend" not found/,
    );
  });

  it("throws BlueprintMissingError when no blueprint is bundled", () => {
    if (!hasBundledBlueprint()) {
      expect(() => requireBundledBlueprint()).toThrow(BlueprintMissingError);
    } else {
      expect(requireBundledBlueprint().validators).toBeDefined();
    }
  });
});
