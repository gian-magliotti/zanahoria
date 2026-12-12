// Brand color schemes for events without a picture. The event id picks one, so
// an event keeps its colors on every screen and every visit.
import type { CSSProperties } from "react";

const INK = "#1a1a1a";
const PAPER = "#fffdf7";
const VERMILION = "#e84a27";
const BLUE = "#1a369c";
const MUSTARD = "#e3a814";
const GREEN = "#27804f";

/** Paper and its text, the diagonal band across it and the shapes on the band. */
export const SCHEMES = [
  { paper: VERMILION, ink: INK, band: BLUE, accent: MUSTARD, pop: VERMILION },
  { paper: MUSTARD, ink: INK, band: VERMILION, accent: BLUE, pop: MUSTARD },
  { paper: BLUE, ink: PAPER, band: MUSTARD, accent: VERMILION, pop: BLUE },
  { paper: GREEN, ink: PAPER, band: MUSTARD, accent: BLUE, pop: VERMILION },
  { paper: MUSTARD, ink: INK, band: GREEN, accent: VERMILION, pop: MUSTARD },
  { paper: BLUE, ink: PAPER, band: VERMILION, accent: MUSTARD, pop: BLUE },
] as const;

export function brandColors(eventPolicy: string): CSSProperties {
  const s = SCHEMES[(parseInt(eventPolicy.slice(0, 6), 16) || 0) % SCHEMES.length]!;
  return { "--pass": s.paper, "--pass-ink": s.ink, "--band": s.band, "--mark": s.accent, "--pop": s.pop } as CSSProperties;
}
