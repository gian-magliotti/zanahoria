"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { FlowIcon } from "@/components/art";
import { Notice } from "@/components/ui";
import { NETWORK, UTXOS_PROJECT_ID } from "@/lib/config";
import { useAction } from "@/lib/hooks";
import { canUseDemo, DEMO_IDENTITIES, type InstalledWallet, installedWallets, useWallet } from "@/lib/wallet";

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const { connect, connectSocial, devLogin, user, networkWarning } = useWallet();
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

  return (
    <div className="split">
      <section className="card stack">
        <div className="row">
          <FlowIcon kind="credential" />
          <h2 style={{ margin: 0 }}>Sign in with your wallet</h2>
        </div>
        <p>
          Your wallet signs a one-time message (no transaction, no fee). Use a {NETWORK} wallet such as Lace or Eternl.
        </p>
        <Notice kind="warn">{networkWarning}</Notice>
        <Notice kind="error">{error}</Notice>
        {wallets.length === 0 ? (
          <Notice kind="info">No Cardano wallet extension found in this browser.</Notice>
        ) : (
          <div className="stack">
            {wallets.map((w) => (
              <button key={w.id} className="btn block" disabled={busy} onClick={() => void run(() => connect(w.id))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.icon} alt="" width={22} height={22} /> {w.name}
              </button>
            ))}
          </div>
        )}
        <div className="divider small muted">or, without a crypto wallet</div>
        {UTXOS_PROJECT_ID ? (
          <button className="btn block blue" disabled={busy} onClick={() => void run(() => connectSocial())}>
            Continue with Google or email
          </button>
        ) : (
          <p className="small muted">Google / email sign-in needs a UTXOS project id (NEXT_PUBLIC_UTXOS_PROJECT_ID in .env).</p>
        )}
        <p className="small muted">
          Google / email creates a wallet that only you control (UTXOS keeps the key split in shards). You sign in a popup, like with an
          extension.
        </p>
      </section>

      {canUseDemo && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Demo identities</h2>
          <p className="small">
            Demo mode only: sign in as a role of the seeded event without a wallet. Nothing here touches a real chain.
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
