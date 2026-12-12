// Drawings for events without a picture. The event id picks the drawing, as it
// picks the colors (lib/brand-colors.ts), so two events rarely look the same.
// All fade out to the left, where the ticket has its text.
const INK = "#1a1a1a";
const CREAM = "#f6f3eb";
const BAND = "var(--band)";
const MARK = "var(--mark)";
const POP = "var(--pop)";

const DRAWINGS = [Mosaic, Sunrise, Stripes, Halftone] as const;

const byte = (seed: string, i: number) => parseInt(seed.slice((i * 2) % 54, ((i * 2) % 54) + 2) || "0", 16) || 0;

/** One in five events keeps the board's own ticket design instead of a drawing. */
export const usesBoardDesign = (eventPolicy: string) => byte(eventPolicy, 4) % 5 === 0;

export function BrandArt({ eventPolicy }: { eventPolicy: string }) {
  const Drawing = DRAWINGS[byte(eventPolicy, 9) % DRAWINGS.length]!;
  return (
    <svg className="brand-art" viewBox="0 0 480 240" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <Drawing seed={eventPolicy} />
    </svg>
  );
}

/** Squares, quarter circles and triangles, arranged by the event id. */
function Mosaic({ seed }: { seed: string }) {
  const S = 60;
  const shapes = [
    "M0 0H60A60 60 0 0 1 0 60Z",
    "M0 0L60 60H0Z",
    "M0 0H60V60H0Z",
    "M30 4A26 26 0 1 1 29.9 4Z",
    "M0 0H60A30 30 0 0 1 0 0ZM0 30H60A30 30 0 0 1 0 30Z",
  ];
  const fills = [BAND, MARK, CREAM, INK, BAND];
  return Array.from({ length: 32 }, (_, i) => {
    const [col, row] = [Math.floor(i / 4), i % 4];
    const n = byte(seed, i + 5) + i * 7;
    // Fewer pieces on the left.
    if (col < 5 && n % 6 > col) return null;
    return (
      <g key={i} transform={`translate(${col * S} ${row * S})`}>
        <path d={shapes[n % shapes.length]} fill={fills[(n >> 2) % fills.length]} transform={`rotate(${(n % 4) * 90} 30 30)`} />
      </g>
    );
  });
}

/** Rings around a sun; the corner it rises from changes. */
function Sunrise({ seed }: { seed: string }) {
  const y = byte(seed, 6) % 2 ? 240 : 0;
  const rings: [number, string][] = [[250, BAND], [205, CREAM], [165, MARK], [125, INK], [85, CREAM], [48, POP]];
  return rings.map(([r, fill]) => <circle key={r} cx="400" cy={y} r={r} fill={fill} />);
}

/** Slanted bars of different widths. */
function Stripes({ seed }: { seed: string }) {
  const flip = byte(seed, 7) % 2 === 1;
  const bars: [number, number, string][] = [[215, 14, INK], [245, 60, BAND], [318, 34, CREAM], [352, 52, MARK], [418, 16, INK], [446, 180, BAND]];
  return (
    <g transform={flip ? "translate(0 240) scale(1 -1)" : undefined}>
      {bars.map(([x, w, fill]) => (
        <path key={x} d={`M${x + 70} 0h${w}l-140 240h-${w}Z`} fill={fill} />
      ))}
    </g>
  );
}

/** Dots that grow to the right, with a disc on top. */
function Halftone({ seed }: { seed: string }) {
  const y = 70 + (byte(seed, 8) % 100);
  return (
    <>
      {Array.from({ length: 80 }, (_, i) => {
        const [col, row] = [Math.floor(i / 8), i % 8];
        return <circle key={i} cx={195 + col * 30} cy={15 + row * 30} r={3 + col * 1.5} fill={BAND} />;
      })}
      <circle cx="372" cy={y} r="58" fill={MARK} />
      <path d={`M314 ${y}a58 58 0 0 0 116 0Z`} fill={INK} />
    </>
  );
}
