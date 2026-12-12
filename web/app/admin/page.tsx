"use client";
import type { PlatformConfig } from "zanahoria-shared";
import { useState } from "react";
import { Loading, Notice, Stat } from "@/components/ui";
import { chain, setMockPlatformConfig } from "@/lib/chain";
import { CHAIN_MODE } from "@/lib/config";
import { ada, parseAda, pct, short } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

export default function Admin() {
  const cfg = useLoad<PlatformConfig>(() => chain.getPlatformConfig(), []);
  const act = useAction();
  const wallet = useWallet();
  const [feePct, setFeePct] = useState("");
  const [feeFixed, setFeeFixed] = useState("");
  const [resalePct, setResalePct] = useState("");

  if (cfg.loading && !cfg.data) return <Loading />;
  if (!cfg.data) return <Notice kind="error">{cfg.error}</Notice>;
  const c = cfg.data;
  const isPlatform = wallet.user?.walletPkh === c.platformPkh;

  const apply = (patch: Partial<PlatformConfig>, msg: string) =>
    act.run(async () => {
      await setMockPlatformConfig(patch);
      await cfg.reload();
    }, msg);

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 900 }}>
      <h1 style={{ margin: 0 }}>Platform</h1>
      <p>
        The platform config lives in a contracts-library <strong>Settings</strong> UTxO. Changes are proposed and applied after a delay, and the
        platform key can never move tickets or funds.
      </p>
      <div className="stats">
        <Stat label="Fee" value={pct(c.feeBp)} />
        <Stat label="Fixed fee" value={ada(c.feeFixed)} />
        <Stat label="Resale fee" value={pct(c.resaleFeeBp)} />
        <Stat label="Status" value={c.paused ? "Paused" : "Live"} />
      </div>
      <p className="small">
        Fees go to <span className="mono">{short(c.platformPkh, 10)}</span>
      </p>
      <Notice kind="error">{act.error}</Notice>
      <Notice kind="ok">{act.message}</Notice>
      {!isPlatform ? (
        <Notice kind="warn">Only the platform key can change this config. Sign in with it to manage fees and the emergency pause.</Notice>
      ) : CHAIN_MODE === "mock" ? (
        <section className="card stack">
          <h3 style={{ margin: 0 }}>Change the config (demo)</h3>
          <Notice kind="warn">Demo mode applies changes at once. On-chain this is Settings propose → wait apply_delay → apply.</Notice>
          <button
            className={`btn ${c.paused ? "blue" : "primary"}`}
            disabled={act.busy}
            onClick={() => void apply({ paused: !c.paused }, c.paused ? "Resumed." : "Paused: buying, listing and resale are blocked.")}
          >
            {c.paused ? "Resume the platform" : "Emergency pause"}
          </button>
          <div className="form-grid">
            <label>
              Fee (%)
              <input value={feePct} onChange={(e) => setFeePct(e.target.value)} placeholder={String(c.feeBp / 100)} />
            </label>
            <label>
              Fixed fee (ADA)
              <input value={feeFixed} onChange={(e) => setFeeFixed(e.target.value)} placeholder={ada(c.feeFixed).slice(2)} />
            </label>
            <label>
              Resale fee (%)
              <input value={resalePct} onChange={(e) => setResalePct(e.target.value)} placeholder={String(c.resaleFeeBp / 100)} />
            </label>
          </div>
          <div>
            <button
              className="btn"
              disabled={act.busy}
              onClick={() => {
                const patch: Partial<PlatformConfig> = {};
                if (feePct) patch.feeBp = Math.round(Number(feePct) * 100);
                if (resalePct) patch.resaleFeeBp = Math.round(Number(resalePct) * 100);
                const fixed = feeFixed ? parseAda(feeFixed) : null;
                if (fixed !== null) patch.feeFixed = fixed;
                void apply(patch, "Config updated.");
              }}
            >
              Apply
            </button>
          </div>
        </section>
      ) : (
        <Notice kind="info">Propose and apply changes with `just -f off-chain/Justfile` (Settings CLI) until the admin flow lands here.</Notice>
      )}
    </div>
  );
}
