// Small scenes for the steps of "How it works", in the brand's flat geometry.
import type { ReactNode } from "react";

const INK = "#1a1a1a";
const RED = "#e84a27";
const BLUE = "#1a369c";
const YELLOW = "#e3a814";
const GREEN = "#2f8f5b";
const PAPER = "#fffdf7";

function Scene({ bg, children }: { bg: string; children: ReactNode }) {
  return (
    <svg className="scene" viewBox="0 0 320 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="160" fill={bg} />
      <g stroke={INK} strokeWidth="4" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
}

export const SCENES = {
  rules: (
    <Scene bg={YELLOW}>
      <circle cx="262" cy="40" r="58" fill={RED} />
      <rect x="82" y="24" width="140" height="160" fill={PAPER} />
      {[56, 88, 120].map((y, i) => (
        <g key={y}>
          <path d={`M102 ${y}H202`} />
          <circle className={`sc-knob k${i}`} cx={[160, 128, 152][i]} cy={y} r="9" fill={[BLUE, GREEN, RED][i]} />
        </g>
      ))}
    </Scene>
  ),
  buy: (
    <Scene bg={BLUE}>
      <path d="M0 160 120 0H0Z" fill={GREEN} />
      <g className="sc-ticket">
        <path d="M74 46H246V70A12 12 0 0 0 246 94V118H74V94A12 12 0 0 0 74 70Z" fill={RED} />
        <path d="M196 48V116" strokeDasharray="7 7" />
        <path d="M98 102 128 62 148 82Z" fill={PAPER} />
        <path d="M210 70H230M210 82H230M210 94H230" />
      </g>
    </Scene>
  ),
  resell: (
    <Scene bg="#f6f3eb">
      <path d="M40 34H280" stroke={RED} strokeWidth="6" strokeDasharray="14 8" />
      <rect x="66" y="84" width="44" height="50" fill={BLUE} />
      <rect x="138" y="62" width="44" height="72" fill={GREEN} />
      <rect className="sc-rise" x="210" y="40" width="44" height="94" fill={YELLOW} />
      <path d="M-4 164V134H324V164Z" fill={INK} />
    </Scene>
  ),
  door: (
    <Scene bg={GREEN}>
      <circle cx="54" cy="130" r="64" fill={YELLOW} />
      <rect x="112" y="-14" width="96" height="190" rx="12" fill={INK} />
      <rect x="122" y="14" width="76" height="160" fill={PAPER} strokeWidth="0" />
      <g fill={INK} strokeWidth="0">
        <path d="M132 44h22v22h-22ZM166 44h22v22h-22ZM132 78h22v22h-22Z" />
        <path d="M166 78h9v9h-9ZM179 91h9v9h-9ZM166 91h5v9h-5ZM158 50h4v12h-4ZM158 70h12v4h-12ZM178 70h10v4h-10ZM138 70h10v4h-10Z" />
      </g>
      <path className="sc-scan" d="M104 40H216" stroke={RED} strokeWidth="5" />
    </Scene>
  ),
  vouchers: (
    <Scene bg={RED}>
      <path d="M324 -4V164H190Z" fill={BLUE} />
      {[0, 1, 2].map((i) => (
        <g key={i} className={`sc-voucher v${i}`}>
          <rect x={58 + i * 72} y="46" width="60" height="68" fill={[YELLOW, PAPER, YELLOW][i]} />
          <path d={`M${76 + i * 72} 67h24l-4 26h-16Z`} fill={INK} />
        </g>
      ))}
    </Scene>
  ),
  paid: (
    <Scene bg={YELLOW}>
      <path d="M160 34V62M66 88V62H254V88M160 62V88" fill="none" />
      <circle cx="160" cy="30" r="18" fill={RED} />
      <circle className="sc-coin c0" cx="66" cy="102" r="17" fill={BLUE} />
      <circle className="sc-coin c1" cx="160" cy="102" r="17" fill={GREEN} />
      <circle className="sc-coin c2" cx="254" cy="102" r="17" fill={PAPER} />
      <path d="M-4 164V138H324V164Z" fill={INK} />
    </Scene>
  ),
} as const;
