import { describe, expect, it } from "vitest";
import { bend, MAX_DRAG, type Mouse, REACH, RIPPLE_LIFE } from "@/lib/grid";

const still: Mouse = { x: 300, y: 300, dragX: 0, dragY: 0, force: 1 };

describe("bend", () => {
  it("leaves the grid flat away from the mouse, or without one", () => {
    expect(bend(300 + REACH, 300, still, [])).toEqual([300 + REACH, 300]);
    expect(bend(340, 300, { ...still, force: 0 }, [])).toEqual([340, 300]);
  });

  it("never folds: points keep their order along a line through the mouse", () => {
    const xs = Array.from({ length: 600 }, (_, i) => bend(i, 310, { ...still, dragX: MAX_DRAG * 1.4 }, [{ x: 100, y: 300, age: 0.3 }])[0]);
    xs.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(xs[i]!));
  });

  it("a click wave dies out", () => {
    const at = (age: number) => bend(300 + age * 560, 300, { ...still, force: 0 }, [{ x: 300, y: 300, age }])[0] - (300 + age * 560);
    expect(at(0.1)).toBeGreaterThan(at(1));
    expect(at(RIPPLE_LIFE)).toBeCloseTo(0);
  });
});
