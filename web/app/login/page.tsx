"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { FlowIcon } from "@/components/art";
import { Notice } from "@/components/ui";
import { UTXOS_PROJECT_ID } from "@/lib/config";
import { useAction } from "@/lib/hooks";
import { canUseDemo, DEMO_IDENTITIES, type InstalledWallet, installedWallets, useWallet } from "@/lib/wallet";
import { GoogleLogo } from "@/components/google-logo";

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const { connect, connectSocial, confirmSocial, socialPending, devLogin, user, networkWarning } = useWallet();
  const [wallets, setWallets] = useState<InstalledWallet[]>([]);
  const { busy, error, run } = useAction();

  // Extensions inject window.cardano after load.
  useEffect(() => {
    const read = () => setWallets(installedWallets());
    read();
    const id = setTimeout(read, 800);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (user) router.replace(next.startsWith("/") ? next : "/");
  }, [user, next, router]);

  const google = UTXOS_PROJECT_ID ? (
    socialPending ? (
      <div className="stack">
        <p style={{ margin: 0 }}>{socialPending.email ? <strong>{socialPending.email}</strong> : "One more step"}</p>
        <button className="btn block blue" disabled={busy} onClick={() => void run(() => confirmSocial())}>
          Confirm sign-in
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
    <div className="split">
      <section className="card stack">
        <div className="row">
          <FlowIcon kind="credential" />
          <h2 style={{ margin: 0 }}>Sign in</h2>
        </div>
        <Notice kind="warn">{networkWarning}</Notice>
        <Notice kind="error">{error}</Notice>
        {google}
        {google && <div className="divider small muted">or</div>}
        {wallets.length > 0 ? (
          <div className="stack">
            {wallets.map((w) => (
              <button key={w.id} className="btn block" disabled={busy} onClick={() => void run(() => connect(w.id))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.icon} alt="" width={22} height={22} /> {w.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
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
      </section>

      {canUseDemo && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Demo identities</h2>
          <p className="small">
            Sample accounts to try Carrot. No real money.
          </p>
          {DEMO_IDENTITIES.map((d) => (
            <button key={d.pkh} className="btn block mustard" disabled={busy} onClick={() => void run(() => devLogin(d.pkh, d.label))}>
              {d.label}
            </button>
          ))}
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
