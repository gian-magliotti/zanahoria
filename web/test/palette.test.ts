import { describe, expect, it } from "vitest";
import { brandColors, SCHEMES } from "@/lib/brand-colors";
import { contrast, mainColor, passColors, type Rgb } from "@/lib/palette";

const pixels = (...runs: [Rgb, number][]) => runs.flatMap(([c, n]) => Array.from({ length: n }, () => [...c, 255]).flat());
const parse = (s: string) => s.match(/\d+/g)!.map(Number) as Rgb;

describe("ticket colors", () => {
  it("takes the hue that covers most of the picture, ignoring black and white", () => {
    expect(mainColor(pixels([[0, 0, 0], 50], [[255, 255, 255], 30], [[200, 40, 20], 15], [[30, 60, 160], 5]))).toEqual([200, 40, 20]);
  });

  it("uses the average of a picture without color", () => {
    expect(mainColor(pixels([[100, 100, 100], 10], [[200, 200, 200], 10]))).toEqual([150, 150, 150]);
    expect(mainColor([])).toEqual([26, 26, 26]);
  });

  it("the text always reads on the background (WCAG AA)", () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const c = passColors([r, g, b]);
          expect(contrast(parse(c.background), parse(c.text)), `${r} ${g} ${b}`).toBeGreaterThanOrEqual(4.5);
        }
  });
});

describe("brand colors of events without a picture", () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

  it("the text reads on every paper (WCAG AA)", () => {
    for (const s of SCHEMES) expect(contrast(rgb(s.paper), rgb(s.ink)), s.paper).toBeGreaterThanOrEqual(4.5);
  });

  it("an event always gets the same scheme, and different events use them all", () => {
    const id = (n: number) => n.toString(16).padStart(6, "0").padEnd(56, "0");
    expect(brandColors(id(3))).toEqual(brandColors(id(3)));
    expect(new Set(SCHEMES.map((_, i) => JSON.stringify(brandColors(id(i))))).size).toBe(SCHEMES.length);
    expect(brandColors("")).toEqual(brandColors(id(0)));
  });
});
