"use client";
// What the wallet needs or is doing, on any page: reconnect it, approve a
// transaction, or follow the last one on Cardanoscan.
import { usePathname, useRouter } from "next/navigation";
import { CHAIN_MODE } from "@/lib/config";
import { explorerUrl } from "@/lib/explorer";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { Notice } from "./ui";

const TX_TEXT = {
  sent: { title: "Sent to Cardano", detail: "Confirming, about a minute…" },
  confirmed: { title: "Confirmed on Cardano", detail: null },
  slow: { title: "Sent to Cardano", detail: "It is taking longer than usual to confirm." },
};

export function WalletStatus() {
  const { user, loading, restoring, walletName, reconnect, logout, approval, lastTx, dismissTx } = useWallet();
  const router = useRouter();
  const path = usePathname();
  const act = useAction();
  if (CHAIN_MODE === "mock") return null;

  const bringBack = () =>
    act.run(async () => {
      if (await reconnect()) return;
      // Nothing to reconnect to in this browser: sign in and come back here.
      const next = path + window.location.search;
      await logout();
      router.push(`/login?next=${encodeURIComponent(next)}`);
    });
  const link = lastTx && explorerUrl("transaction", lastTx.hash);

  return (
    <>
      {!loading && !restoring && user && !walletName && (
        <div className="container wallet-off">
          <Notice kind="warn">
            <div className="row between">
              <span>{act.error ?? "Your wallet isn't connected. Connect it to buy, create or sign."}</span>
              <button className="btn small" type="button" disabled={act.busy} onClick={() => void bringBack()}>
                Connect wallet
              </button>
            </div>
          </Notice>
        </div>
      )}
      {approval && (
        <div className="approval" role="dialog" aria-modal="true" aria-label="Approve in your wallet">
          <div className="card stack">
            <h2 className="h3" style={{ margin: 0 }}>{approval.approve ? "Ready to sign" : "Waiting for your wallet"}</h2>
            <p style={{ margin: 0 }}>
              {approval.approve
                ? "Your wallet opens in a new window to approve it."
                : `Continue in the window that opened.${user ? " If it asks, choose the account you signed in with." : ""} Closed it? Cancel and try again.`}
            </p>
            <div className="row">
              {approval.approve && (
                <button className="btn primary" type="button" autoFocus onClick={approval.approve}>
                  Open my wallet
                </button>
              )}
              <button className="btn" type="button" onClick={approval.cancel}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {lastTx && (
        <div className={`tx-status ${lastTx.state}`} role="status">
          <span className="tx-mark" aria-hidden="true">{lastTx.state === "confirmed" ? "✓" : null}</span>
          <div className="tx-text">
            <strong>{TX_TEXT[lastTx.state].title}</strong>
            {TX_TEXT[lastTx.state].detail && <span>{TX_TEXT[lastTx.state].detail}</span>}
            {link && (
              <a href={link} target="_blank" rel="noreferrer">
                View on Cardanoscan
              </a>
            )}
          </div>
          <button className="tx-close" type="button" aria-label="Close" onClick={dismissTx}>
            ×
          </button>
        </div>
      )}
    </>
  );
}
