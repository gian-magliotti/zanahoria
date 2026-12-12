"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { NETWORK } from "@/lib/config";
import { useLoad } from "@/lib/hooks";
import { short } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { CarrotMark } from "./art";

type Role = "everyone" | "signedIn" | "staff" | "platform";
const LINKS: { href: string; label: string; role: Role }[] = [
  { href: "/", label: "Events", role: "everyone" },
  { href: "/me/tickets", label: "My tickets", role: "signedIn" },
  { href: "/organizer", label: "Organize", role: "signedIn" },
  { href: "/staff", label: "Staff", role: "staff" },
  { href: "/admin", label: "Platform", role: "platform" },
];

/** Which menu entries this wallet gets: Staff only if it works an event, Platform only for the platform key. */
function useRoles(pkh: string | null) {
  const mine = useLoad(() => (pkh ? http.myEvents() : Promise.resolve(null)), [pkh]);
  const config = useLoad(() => (pkh ? chain.getPlatformConfig() : Promise.resolve(null)), [pkh]);
  return (role: Role) =>
    role === "everyone" ||
    (pkh !== null &&
      (role === "signedIn" ||
        (role === "staff" && (mine.data?.staffing.length ?? 0) > 0) ||
        (role === "platform" && config.data?.platformPkh === pkh)));
}

export function Header() {
  const path = usePathname();
  const { user, walletName, logout } = useWallet();
  const can = useRoles(user?.walletPkh ?? null);
  return (
    <header className="header">
      <div className="container">
        <Link href="/" className="brand" aria-label="Carrot home">
          <CarrotMark /> Carrot
        </Link>
        <nav className="nav">
          {LINKS.filter((l) => can(l.role)).map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <span className="network-pill">{NETWORK}</span>
        {user ? (
          <div className="row">
            <span className="small">
              <strong>{user.displayName ?? walletName ?? "Wallet"}</strong>{" "}
              <span className="mono muted">{short(user.walletPkh, 6)}</span>
            </span>
            <button className="btn small" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        ) : (
          <Link className="btn small primary" href={`/login?next=${encodeURIComponent(path)}`}>
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
