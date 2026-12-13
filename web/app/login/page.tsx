"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { UTXOS_PROJECT_ID } from "@/lib/config";
import { useAction } from "@/lib/hooks";
import { canUseDemo, DEMO_IDENTITIES, type InstalledWallet, installedWallets, useWallet } from "@/lib/wallet";
import { GoogleLogo } from "@/components/google-logo";

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const { connect, connectSocial, confirmSocial, switchSocialAccount, socialPending, devLogin, user, refresh, networkWarning } = useWallet();
  const [wallets, setWallets] = useState<InstalledWallet[]>([]);
  const { busy, error, run } = useAction();
  const [name, setName] = useState("");
  const [skipped, setSkipped] = useState(false);
  // Extensions only tell us an address, and nobody wants to be called "addr_test1…".
  const nameless = user?.loginType === "extension" && !user.displayName && !user.email && !skipped;

  // Extensions inject window.cardano after load.
  useEffect(() => {
    const read = () => setWallets(installedWallets());
    read();
    const id = setTimeout(read, 800);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (user && !nameless) router.replace(next.startsWith("/") ? next : "/");
  }, [user, nameless, next, router]);

  const saveName = () =>
    run(async () => {
      await http.updateMe({ displayName: name.trim() });
      await refresh();
    });

  if (nameless) {
    return (
      <div className="auth-page">
        <section className="card auth-card">
          <form
            className="stack auth-body"
            onSubmit={(e) => {
              e.preventDefault();
              void saveName();
            }}
          >
            <h2 style={{ margin: 0 }}>What&apos;s your name?</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Your wallet only shares its address. Organizers and staff will see this name.
            </p>
            <Notice kind="error">{error}</Notice>
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" autoFocus />
            </label>
            <button className="btn block primary" type="submit" disabled={busy || !name.trim()}>
              Continue
            </button>
            <button className="btn block" type="button" disabled={busy} onClick={() => setSkipped(true)}>
              Not now
            </button>
          </form>
        </section>
      </div>
    );
  }

  const google = UTXOS_PROJECT_ID ? (
    socialPending ? (
      <div className="stack">
        <p style={{ margin: 0 }}>{socialPending.email ? <strong>{socialPending.email}</strong> : "One more step"}</p>
        <button className="btn block blue" disabled={busy} onClick={() => void run(() => confirmSocial())}>
          Confirm sign-in
        </button>
        <button className="btn block" disabled={busy} onClick={() => void run(() => switchSocialAccount())}>
          Use a different account
        </button>
      </div>
    ) : (
      <button className="btn block blue" disabled={busy} onClick={() => void run(() => connectSocial())}>
        <GoogleLogo />
        Continue with Google
      </button>
    )
  ) : null;

  return (
    <div className="auth-page">
      <section className="card auth-card">
        <div className="auth-art">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/carrot-simbolo.svg" alt="" width={84} height={84} />
        </div>
        <div className="stack auth-body">
          <div style={{ textAlign: "center" }}>
            <h2 style={{ margin: 0 }}>Sign in</h2>
            <p className="small muted" style={{ margin: "6px 0 0" }}>
              Share the carrot or get the stick
            </p>
          </div>
          <Notice kind="warn">{networkWarning}</Notice>
          <Notice kind="error">{error}</Notice>
          {google}
          {google && <div className="divider small muted">or</div>}
          {wallets.length > 0 ? (
            <div className="stack" style={{ gap: 10 }}>
              {wallets.map((w) => (
                <button key={w.id} className="btn block" disabled={busy} onClick={() => void run(() => connect(w.id))}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.icon} alt="" width={22} height={22} /> {w.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0, textAlign: "center" }}>
              Using{" "}
              <a href="https://www.lace.io" target="_blank" rel="noreferrer">
                Lace
              </a>{" "}
              or{" "}
              <a href="https://eternl.io" target="_blank" rel="noreferrer">
                Eternl
              </a>
              ? Install the extension and reload.
            </p>
          )}
        </div>
      </section>

      {canUseDemo && (
        <section className="card auth-card stack">
          <div>
            <h2 className="h3" style={{ margin: 0 }}>Try a demo account</h2>
            <p className="small muted" style={{ margin: "4px 0 0" }}>
              Sample accounts. No real money.
            </p>
          </div>
          <div className="demo-grid">
            {DEMO_IDENTITIES.map((d) => (
              <button key={d.pkh} className="btn small" disabled={busy} onClick={() => void run(() => devLogin(d.pkh, d.label))}>
                {d.label.replace(" (demo event)", "")}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
