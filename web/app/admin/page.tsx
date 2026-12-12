"use client";
import type { PlatformConfig } from "zanahoria-shared";
import { Forbidden } from "@/components/forbidden";
import { useState } from "react";
import { RequireLogin } from "@/components/require-login";
import { Loading, Notice, Stat } from "@/components/ui";
import { chain, setMockPlatformConfig } from "@/lib/chain";
import { CHAIN_MODE } from "@/lib/config";
import { ada, pct, short } from "@/lib/format";
import { platformPatch } from "@/lib/platform-form";
import { useAction, useLoad } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

function Admin() {
  const cfg = useLoad<PlatformConfig>(() => chain.getPlatformConfig(), []);
  const act = useAction();
  const wallet = useWallet();
  const [feePct, setFeePct] = useState("");
  const [feeFixed, setFeeFixed] = useState("");
  const [resalePct, setResalePct] = useState("");
  const form = platformPatch({ feePct, feeFixed, resalePct });

  if (cfg.loading && !cfg.data) return <Loading />;
  if (!cfg.data) return <Notice kind="error">{cfg.error}</Notice>;
  const c = cfg.data;
  if (wallet.user?.walletPkh !== c.platformPkh) return <Forbidden why="Only the platform team can open this page." />;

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
      {CHAIN_MODE === "mock" ? (
        <section className="card stack">
          <TitleWithInfo
            title="Change the config (demo)"
            items={[
              { term: "Fee (%)", text: "Percentage of each ticket price that goes to the platform on every sale." },
              { term: "Fixed fee (ADA)", text: "Amount added to every sale on top of the percentage." },
              { term: "Resale fee (%)", text: "Percentage of each resale price that goes to the platform." },
              { term: "Emergency pause", text: "Blocks buying, listing and resale on every event until resumed. Door check-in still works." },
              { term: "Blank fields", text: "Keep their current value." },
            ]}
          />
          <Notice kind="warn">In demo mode changes apply at once. On the blockchain a change is proposed first and applies after a waiting period.</Notice>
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
              <input value={feePct} onChange={(e) => setFeePct(e.target.value)} placeholder={String(c.feeBp / 100)} inputMode="decimal" />
              {form.errors.feePct && <span className="field-error">{form.errors.feePct}</span>}
            </label>
            <label>
              Fixed fee (ADA)
              <input value={feeFixed} onChange={(e) => setFeeFixed(e.target.value)} placeholder={ada(c.feeFixed).slice(2)} inputMode="decimal" />
              {form.errors.feeFixed && <span className="field-error">{form.errors.feeFixed}</span>}
            </label>
            <label>
              Resale fee (%)
              <input value={resalePct} onChange={(e) => setResalePct(e.target.value)} placeholder={String(c.resaleFeeBp / 100)} inputMode="decimal" />
              {form.errors.resalePct && <span className="field-error">{form.errors.resalePct}</span>}
            </label>
          </div>
          <div>
            <button
              className="btn"
              disabled={act.busy || !form.patch}
              onClick={() => {
                if (form.patch) void apply(form.patch, "Config updated.");
              }}
            >
              Apply
            </button>
          </div>
        </section>
      ) : (
        <Notice kind="info">On preprod the platform team changes this config with its admin tools.</Notice>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin>
      <Admin />
    </RequireLogin>
  );
}
