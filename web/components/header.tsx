"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type RefObject, useEffect, useRef, useState } from "react";
import { http } from "@/lib/api";
import { Icon } from "./icons";
import { chain } from "@/lib/chain";
import { useAction, useLoad } from "@/lib/hooks";
import { myEventsData, open } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

type Role = "everyone" | "signedIn" | "staff" | "platform";
const LINKS: { href: string; label: string; role: Role }[] = [
  { href: "/events", label: "Events", role: "everyone" },
  { href: "/me/tickets", label: "My tickets", role: "signedIn" },
  { href: "/organizer", label: "Organize", role: "signedIn" },
  { href: "/staff", label: "Scan tickets", role: "staff" },
  { href: "/how-it-works", label: "How it works", role: "everyone" },
  { href: "/admin", label: "Platform", role: "platform" },
];

/** Which menu entries this wallet gets: Staff only if it works an event, Platform only for the platform key. */
function useRoles(pkh: string | null) {
  const mine = useLoad(() => (pkh ? open(myEventsData(pkh)) : Promise.resolve(null)), [pkh]);
  const config = useLoad(() => (pkh ? chain.getPlatformConfig() : Promise.resolve(null)), [pkh]);
  return (role: Role) =>
    role === "everyone" ||
    (pkh !== null &&
      (role === "signedIn" ||
        (role === "staff" && (mine.data?.staffing.length ?? 0) > 0) ||
        (role === "platform" && config.data?.platformPkh === pkh)));
}

/** Closes an open menu on Escape or on a press outside of it. */
function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onEvent = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onEvent);
    document.addEventListener("keydown", onEvent);
    return () => {
      document.removeEventListener("mousedown", onEvent);
      document.removeEventListener("keydown", onEvent);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Header() {
  const path = usePathname();
  const { user, logout, refresh } = useWallet();
  const can = useRoles(user?.walletPkh ?? null);
  // Phones only: the sections live behind a menu button, so the header is one thin row.
  const [menu, setMenu] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useDismiss(menu, bar, () => setMenu(false));
  return (
    <header className="header" ref={bar}>
      <div className="container">
        <Link href="/" className="brand" aria-label="Carrot home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo-light" src="/brand/carrot-horizontal.svg" alt="Carrot, built on Cardano" height={44} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo-dark" src="/brand/carrot-horizontal-oscuro.svg" alt="Carrot, built on Cardano" height={44} />
        </Link>
        <nav id="main-nav" className={`nav${menu ? " open" : ""}`} aria-label="Main" onClick={() => setMenu(false)}>
          {LINKS.filter((l) => can(l.role)).map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={path.startsWith(l.href) ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        {user ? (
          <AccountMenu
            // Extensions give no name or email: the address says more than "lace".
            name={user.displayName ?? user.email ?? `${user.walletAddress.slice(0, 4)}…${user.walletAddress.slice(-6)}`}
            named={!!user.displayName}
            address={user.walletAddress}
            onRename={async (displayName) => {
              await http.updateMe({ displayName });
              await refresh();
            }}
            onSignOut={() => void logout()}
          />
        ) : (
          <Link className="btn small primary" href={`/login?next=${encodeURIComponent(path)}`}>
            Sign in
          </Link>
        )}
        <button
          type="button"
          className="menu-btn"
          aria-label="Menu"
          aria-expanded={menu}
          aria-controls="main-nav"
          onClick={() => setMenu((m) => !m)}
        >
          <Icon name={menu ? "close" : "menu"} size={22} />
        </button>
      </div>
    </header>
  );
}

interface AccountMenuProps {
  name: string;
  /** Whether `name` is one they chose, and not their email or address. */
  named: boolean;
  address: string;
  onRename: (name: string) => Promise<void>;
  onSignOut: () => void;
}

/** Account chip: initial + name; opens a small menu with the address, the name and sign out. */
function AccountMenu({ name, named, address, onRename, onSignOut }: AccountMenuProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const rename = useAction();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useDismiss(open, ref, () => {
    setOpen(false);
    setDraft(null);
  });

  const save = () =>
    rename.run(async () => {
      await onRename(draft!.trim());
      setDraft(null);
    });

  async function copy() {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  const short = name.replace(/\s*\(demo event\)/i, "");
  return (
    <div className="account" ref={ref}>
      <button className="account-chip" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="avatar" aria-hidden="true">
          {short.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <span className="account-name">{short}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="account-menu" role="menu">
          <div className="small muted" style={{ padding: "10px 14px 4px" }}>
            Your wallet
          </div>
          <code className="account-address" title={address}>
            {address.slice(0, 14)}…{address.slice(-6)}
          </code>
          <button role="menuitem" onClick={() => void copy()}>
            {copied ? "Address copied ✓" : "Copy my address"}
          </button>
          <Link role="menuitem" href="/me/transactions" onClick={() => setOpen(false)}>
            My transactions
          </Link>
          {draft === null ? (
            <button role="menuitem" onClick={() => setDraft(named ? name : "")}>
              {named ? "Change my name" : "Set my name"}
            </button>
          ) : (
            <form
              className="account-rename"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <input
                autoFocus
                aria-label="Your name"
                placeholder="Your name"
                maxLength={60}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" disabled={rename.busy || !draft.trim()}>
                Save
              </button>
              {rename.error && <span className="small">{rename.error}</span>}
            </form>
          )}
          <button role="menuitem" className="danger" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
