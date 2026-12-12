import { describe, expect, it } from "vitest";
import { fitSize, photoProblem } from "@/lib/image";

describe("event photo helpers", () => {
  it("accepts common photo types and rejects the rest", () => {
    expect(photoProblem({ type: "image/jpeg", size: 2_000_000 })).toBeNull();
    expect(photoProblem({ type: "image/webp", size: 10 })).toBeNull();
    expect(photoProblem({ type: "image/svg+xml", size: 10 })).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem({ type: "application/pdf", size: 10 })).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem({ type: "image/png", size: 25_000_000 })).toMatch(/too big/);
  });

  it("fits big photos inside 1600 px and leaves small ones alone", () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(1000, 3000)).toEqual({ w: 533, h: 1600 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
  });
});
