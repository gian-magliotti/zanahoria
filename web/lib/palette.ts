// Main color of a picture and the text color that reads on it, so a ticket
// matches the art its organizer uploaded.
export type Rgb = [number, number, number];
export interface PassColors {
  background: string;
  text: string;
}

const INK: Rgb = [26, 26, 26];
const PAPER: Rgb = [255, 253, 247];
const HUES = 12;
const css = (c: Rgb) => `rgb(${c.map(Math.round).join(" ")})`;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The hue that covers most of the picture; its overall average when it is nearly black and white. */
export function mainColor(pixels: ArrayLike<number>): Rgb {
  const groups = Array.from({ length: HUES }, () => ({ weight: 0, sum: [0, 0, 0] as Rgb }));
  const all = { weight: 0, sum: [0, 0, 0] as Rgb };
  const add = (g: typeof all, c: Rgb, w: number) => {
    g.weight += w;
    c.forEach((v, i) => (g.sum[i]! += v * w));
  };
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const c: Rgb = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    const max = Math.max(...c);
    const d = max - Math.min(...c);
    add(all, c, 1);
    const saturation = max === 0 ? 0 : d / max;
    if (saturation < 0.3 || max < 50) continue;
    const [r, g, b] = c;
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    // Groups are centered on the pure hues, so red is not split in two.
    add(groups[Math.round((hue / 6) * HUES) % HUES]!, c, saturation);
  }
  const top = groups.reduce((a, g) => (g.weight > a.weight ? g : a));
  const chosen = top.weight > all.weight * 0.05 ? top : all;
  return chosen.weight === 0 ? INK : (chosen.sum.map((v) => Math.round(v / chosen.weight)) as Rgb);
}

/** Dark or light text, whichever reads better; the background darkens if neither reaches WCAG AA. */
export function passColors(main: Rgb): PassColors {
  let bg = main;
  while (Math.max(contrast(bg, INK), contrast(bg, PAPER)) < 4.6) bg = bg.map((v) => v * 0.95) as Rgb;
  return { background: css(bg), text: css(contrast(bg, INK) >= contrast(bg, PAPER) ? INK : PAPER) };
}

const SIDE = 48;

/** Reads an image that already loaded; null when the browser does not allow it. */
export function colorsOf(img: HTMLImageElement): PassColors | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, SIDE, SIDE);
    return passColors(mainColor(ctx.getImageData(0, 0, SIDE, SIDE).data));
  } catch {
    return null;
  }
}
