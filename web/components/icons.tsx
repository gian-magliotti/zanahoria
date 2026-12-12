// Small square icons. Drawn instead of typed (◷ ⌖ ★ ✓): each system draws those
// characters with a different font and off the centre of their box.
const PATHS = {
  clock: "M10 2.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15ZM10 5.5V10l3 2",
  pin: "M10 18s6-5.6 6-10A6 6 0 0 0 4 8c0 4.4 6 10 6 10ZM10 6.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Z",
  ticket: "M2.5 5.5h15V8.5a1.5 1.5 0 0 0 0 3v3h-15v-3a1.5 1.5 0 0 0 0-3ZM12 6v8",
  star: "M10 2.6 12.2 7.6 17.6 8.1 13.5 11.7 14.7 17 10 14.2 5.3 17 6.5 11.7 2.4 8.1 7.8 7.6Z",
  resale: "M4 7.5h11L12 4.5M16 12.5H5L8 15.5",
  check: "M3.5 10.5 8 15 16.5 5.5",
  close: "M4 4 16 16M16 4 4 16",
  search: "M8.5 3a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11ZM12.5 12.5 17.5 17.5",
  menu: "M2.5 5H17.5M2.5 10H17.5M2.5 15H17.5",
  wallet: "M3 5.5h12v3M3 5.5v10h14v-7H3M13.5 12h1",
  down: "M5 7.5 10 12.5 15 7.5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className="icon">
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}
