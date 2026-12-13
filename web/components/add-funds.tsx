"use client";
// L4.11 on-ramp. On mainnet, social wallets (UTXOS) open UTXOS's fiat on-ramp
// (Mercuryo) with their own address. It buys real ADA, so it is not offered on
// testnets (UTXOS answers "Unsupported Cardano method: cardano-onramp"): there
// the official faucet sends test ADA to the address copied here. Demo identities
// (mock chain) need no funds.
import { useState } from "react";
import { CHAIN_MODE, NETWORK } from "@/lib/config";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { Notice } from "./ui";

const FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

export function AddFunds() {
  const { user, addFunds } = useWallet();
  const act = useAction();
  const [copied, setCopied] = useState(false);
  if (!user || user.loginType === "dev") return null;
  const testnet = NETWORK !== "mainnet";
  const card = !testnet && addFunds;
  if (!card && (CHAIN_MODE === "mock" || !testnet)) return null;
  const copy = () =>
    act.run(async () => {
      await navigator.clipboard.writeText(user.walletAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Notice kind="error">{act.error}</Notice>
      {card && (
        <button className="btn block" disabled={act.busy} onClick={() => void act.run(card)}>
          Add funds with a card
        </button>
      )}
      {testnet && (
        <div className="row small" style={{ gap: 8 }}>
          <span className="muted">Need test ADA?</span>
          <button className="btn small" type="button" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy my address"}
          </button>
          <a href={FAUCET} target="_blank" rel="noreferrer">
            Get it free
          </a>
        </div>
      )}
    </div>
  );
}
