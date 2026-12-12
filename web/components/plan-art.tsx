// Drawings for the "What comes next" tiles. Ink lines over the tile's own color.
import type { ReactNode } from "react";

const INK = "#1a1a1a";
const RED = "#e84a27";
const BLUE = "#1a369c";
const YELLOW = "#e3a814";
const GREEN = "#2f8f5b";
const PAPER = "#fffdf7";

function Art({ w = 120, children }: { w?: number; children: ReactNode }) {
  return (
    <svg className="plan-art" viewBox={`0 0 ${w} 96`} aria-hidden="true">
      <g stroke={INK} strokeWidth="4" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
}

const PASS = "M0 0H92V16A8 8 0 0 0 92 32V48H0V32A8 8 0 0 0 0 16Z";

export const PLAN_ART = {
  types: (
    <Art w={260}>
      {[
        ["translate(10 34) rotate(-9)", PAPER],
        ["translate(82 24)", GREEN],
        ["translate(160 18) rotate(9)", YELLOW],
      ].map(([at, fill], i) => (
        <g key={fill} transform={at}>
          <g className={`plan-pass p${i}`}>
            <path d={PASS} fill={fill} />
            <path d="M66 4V44" strokeDasharray="5 5" />
            {i === 2 ? <path d="M34 10 39 20 50 21 42 28 44 39 34 33 24 39 26 28 18 21 29 20Z" fill={RED} strokeWidth="3" /> : <path d="M16 18H50M16 30H38" />}
          </g>
        </g>
      ))}
    </Art>
  ),
  stable: (
    <Art>
      <path d="M4 74 22 44 38 62 56 24 74 52 92 34 116 60" fill="none" strokeOpacity=".35" />
      <path d="M4 50H116" stroke={PAPER} strokeWidth="7" />
      <circle cx="60" cy="50" r="24" fill={YELLOW} />
      <path d="M49 44H71M49 56H71" strokeWidth="5" />
    </Art>
  ),
  promoters: (
    <Art>
      <path d="M22 38H44L86 14V82L44 58H22Z" fill={RED} />
      <path d="M32 58 40 86H54L46 59Z" fill={PAPER} />
      <path d="M98 34 112 26M100 48H116M98 62 112 70" strokeWidth="5" />
    </Art>
  ),
  free: (
    <Art>
      <g transform="translate(14 24)">
        <path d={PASS} fill={PAPER} />
        <path d="M66 4V44" strokeDasharray="5 5" />
        <circle cx="34" cy="24" r="12" fill="none" strokeWidth="6" />
      </g>
    </Art>
  ),
  fixed: (
    <Art>
      {[0, 1, 2].map((i) => (
        <rect key={i} x="20" y={62 - i * 18} width="52" height="18" fill={[YELLOW, PAPER, YELLOW][i]} />
      ))}
      <path d="M84 26H100V80H84" fill="none" strokeWidth="5" />
    </Art>
  ),
  earlier: (
    <Art>
      <circle cx="60" cy="50" r="34" fill={PAPER} />
      <path d="M60 50V16A34 34 0 0 1 94 50Z" fill={BLUE} />
      <path d="M60 28V50L46 62" fill="none" strokeWidth="5" />
    </Art>
  ),
  investors: (
    <Art>
      <rect x="18" y="58" width="20" height="24" fill={YELLOW} />
      <rect x="48" y="42" width="20" height="40" fill={PAPER} />
      <rect x="78" y="24" width="20" height="58" fill={RED} />
      <path d="M8 82H110" />
      <path d="M14 42 78 8M62 6 79 8 73 24" fill="none" strokeWidth="5" />
    </Art>
  ),
} as const;
