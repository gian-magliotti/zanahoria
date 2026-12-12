// Geometric marks from the identity board: the carrot brandmark, the ticket,
// and a per-event composition derived from its policy id.

export function CarrotMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" strokeWidth="3" />
      <polygon points="20,22 44,30 18,58" fill="#E84A27" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
      <polygon points="34,8 44,24 30,22" fill="#1A369C" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
      <polygon points="46,10 50,28 40,22" fill="#2F8F5B" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
      <line x1="2" y1="32" x2="62" y2="32" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const PALETTE = ["#E84A27", "#1A369C", "#E3A814", "#1A1A1A"];

/** Deterministic Bauhaus composition for an event (same policy → same art). */
export function EventArt({ seed, className }: { seed: string; className?: string }) {
  const n = (i: number) => parseInt(seed.slice(i * 2, i * 2 + 2) || "7f", 16);
  const c = (i: number) => PALETTE[n(i) % PALETTE.length]!;
  const bg = ["#F6F3EB", "#E3A814", "#F6F3EB", "#E84A27"][n(9) % 4]!;
  return (
    <svg className={className} viewBox="0 0 300 140" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true">
      <rect width="300" height="140" fill={bg} />
      <polygon points={`0,140 ${120 + (n(1) % 80)},0 300,0 300,${40 + (n(2) % 60)}`} fill={c(3)} />
      <circle cx={60 + (n(4) % 180)} cy={50 + (n(5) % 50)} r={28 + (n(6) % 26)} fill={c(7)} stroke="#1A1A1A" strokeWidth="3" />
      <polygon points={`${200 + (n(8) % 60)},140 ${260},${60 + (n(10) % 40)} 300,140`} fill={c(11)} stroke="#1A1A1A" strokeWidth="3" />
      <line x1="0" y1={20 + (n(12) % 100)} x2="300" y2={n(13) % 140} stroke="#1A1A1A" strokeWidth="3" />
      <circle cx={30 + (n(14) % 240)} cy={110} r="10" fill="none" stroke="#1A1A1A" strokeWidth="3" />
    </svg>
  );
}

export function HeroArt() {
  return (
    <svg viewBox="0 0 400 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="300" fill="#F6F3EB" />
      <polygon points="0,0 200,0 0,180" fill="#E84A27" />
      <polygon points="400,300 400,60 140,300" fill="#1A369C" />
      <circle cx="235" cy="135" r="78" fill="#E3A814" stroke="#1A1A1A" strokeWidth="5" />
      <circle cx="235" cy="135" r="40" fill="none" stroke="#1A1A1A" strokeWidth="4" />
      <line x1="0" y1="300" x2="400" y2="0" stroke="#1A1A1A" strokeWidth="5" />
      <rect x="40" y="200" width="120" height="56" fill="#E84A27" stroke="#1A1A1A" strokeWidth="5" />
      <circle cx="160" cy="228" r="12" fill="#F6F3EB" stroke="#1A1A1A" strokeWidth="4" />
    </svg>
  );
}

/** Icons of the four flows on the board. */
export function FlowIcon({ kind }: { kind: "mint" | "split" | "validator" | "credential" }) {
  const common = { width: 40, height: 40, viewBox: "0 0 48 48", "aria-hidden": true as const };
  switch (kind) {
    case "mint":
      return (
        <svg {...common}>
          <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="3" />
          <rect x="11" y="17" width="26" height="14" fill="#E84A27" stroke="currentColor" strokeWidth="3" />
          <line x1="24" y1="17" x2="24" y2="31" stroke="currentColor" strokeWidth="2" strokeDasharray="2 2" />
        </svg>
      );
    case "split":
      return (
        <svg {...common}>
          <circle cx="10" cy="24" r="6" fill="#E84A27" stroke="currentColor" strokeWidth="3" />
          {[10, 24, 38].map((y) => (
            <g key={y}>
              <line x1="16" y1="24" x2="34" y2={y} stroke="currentColor" strokeWidth="3" />
              <circle cx="39" cy={y} r="5" fill={y === 24 ? "#E3A814" : "#1A369C"} stroke="currentColor" strokeWidth="2.5" />
            </g>
          ))}
        </svg>
      );
    case "validator":
      return (
        <svg {...common}>
          <path d="M3 24 Q24 4 45 24 Q24 44 3 24Z" fill="none" stroke="currentColor" strokeWidth="3" />
          <circle cx="24" cy="24" r="8" fill="#E3A814" stroke="currentColor" strokeWidth="3" />
          <polyline points="19,24 23,28 31,18" fill="none" stroke="currentColor" strokeWidth="3" />
        </svg>
      );
    case "credential":
      return (
        <svg {...common}>
          <path d="M15 21 V15 a9 9 0 0 1 18 0 V21" fill="none" stroke="currentColor" strokeWidth="3" />
          <rect x="9" y="21" width="30" height="22" fill="#E3A814" stroke="currentColor" strokeWidth="3" />
          <polygon points="39,43 39,26 24,43" fill="#1A369C" />
          <circle cx="24" cy="31" r="3" fill="currentColor" />
        </svg>
      );
  }
}
