"use client";
// L4.11 on-ramp. Social wallets (UTXOS) open UTXOS's fiat on-ramp with their
// own address. On testnets there is no real fiat: the official faucet sends
// test ADA instead. Demo identities (mock chain) need no funds.
import { CHAIN_MODE, NETWORK } from "@/lib/config";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { Notice } from "./ui";

const FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

export function AddFunds() {
  const { user, addFunds } = useWallet();
  const act = useAction();
  if (!user || user.loginType === "dev") return null;
  const testnet = NETWORK !== "mainnet";
  if (!addFunds && (CHAIN_MODE === "mock" || !testnet)) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Notice kind="error">{act.error}</Notice>
      {addFunds && (
        <button className="btn block" disabled={act.busy} onClick={() => void act.run(addFunds)}>
          Add funds with a card
        </button>
      )}
      {testnet && (
        <p className="small muted">
          On {NETWORK} the money is test ADA:{" "}
          <a href={FAUCET} target="_blank" rel="noreferrer">
            get it free from the Cardano faucet
          </a>{" "}
          for your wallet address.
        </p>
      )}
    </div>
  );
}
