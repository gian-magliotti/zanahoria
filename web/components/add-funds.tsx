"use client";
// L4.11 on-ramp. On mainnet, social wallets (UTXOS) open UTXOS's fiat on-ramp
// (Mercuryo) with their own address. It buys real ADA, so it is not offered on
// testnets (UTXOS answers "Unsupported Cardano method: cardano-onramp"): there
// the official faucet sends test ADA to the address shown. Demo identities
// (mock chain) need no funds.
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
  const card = !testnet && addFunds;
  if (!card && (CHAIN_MODE === "mock" || !testnet)) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Notice kind="error">{act.error}</Notice>
      {card && (
        <button className="btn block" disabled={act.busy} onClick={() => void act.run(card)}>
          Add funds with a card
        </button>
      )}
      {testnet && (
        <div className="small muted stack" style={{ gap: 4 }}>
          <span>
            On {NETWORK} the money is test ADA (it can&apos;t be bought):{" "}
            <a href={FAUCET} target="_blank" rel="noreferrer">
              get it free from the Cardano faucet
            </a>
            . Pick {NETWORK} and paste your address:
          </span>
          <span className="mono" style={{ wordBreak: "break-all" }}>
            {user.walletAddress}
          </span>
        </div>
      )}
    </div>
  );
}
