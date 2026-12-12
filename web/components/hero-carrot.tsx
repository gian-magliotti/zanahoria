// The brand's geometric carrot (from the CARROT asset pack, layer by layer) with
// a quiet animation: the carrot floats, the leaves sway, and the guides grow almost
// to the frame, bounce back and undo themselves, over and over.
// Guides use currentColor so they read on light and dark themes.
export function HeroCarrot() {
  return (
    <svg className="hero-carrot" viewBox="16 11 350 350" role="img" aria-label="Carrot">
      <g className="hc-float">
        <g className="hc-leaves">
          <path className="hc-leaf hc-leaf-1" fill="#30996A" d="M235.5 114.5 254.3 29.1 281.2 51.6 245.9 123.2 Z" />
          <path className="hc-leaf hc-leaf-2" fill="#203592" d="M248 123.6 317.2 24.4 355.4 61.4 257.7 135.1 Z" />
          <path className="hc-leaf hc-leaf-3" fill="#30996A" d="M259.5 136.4 331.6 96.6 354.8 120.7 269.2 147.5 Z" />
        </g>
        <path
          fill="#EE542E"
          d="M41.6 348.4 105.8 229.5 148.6 262.7 113.2 217.9 164 130.1 209.8 169.8 171.5 117.8 C195.8 103.1 220.3 103.2 239.2 111.8 C264.7 124 277.6 146.2 277.2 173.6 C276.8 191.8 268 208 254.2 218.5 C244 226.2 228.4 234.4 217.5 240.4 Z"
        />
      </g>
      {/* Straight guides start at the centre, so they grow outwards towards the frame. */}
      <g className="hc-guides" fill="none" stroke="currentColor" strokeWidth="2.2">
        <circle pathLength={1} cx="178" cy="207.2" r="90.9" />
        <circle pathLength={1} cx="121.6" cy="133.7" r="43.3" />
        <circle pathLength={1} cx="240.5" cy="272.8" r="49.4" />
        <path pathLength={1} d="M178 207.3H-28" />
        <path pathLength={1} d="M178 207.3H394" />
        <path pathLength={1} d="M178.1 207.3V-44" />
        <path pathLength={1} d="M178.1 207.3V458" />
        <path pathLength={1} d="M178.1 207.3 -16 407.5" />
        <path pathLength={1} d="M178.1 207.3 390 -11.2" />
        <path pathLength={1} d="M178.1 207.3 376 400.5" />
      </g>
    </svg>
  );
}
