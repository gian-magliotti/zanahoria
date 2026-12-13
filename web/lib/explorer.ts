// Links to Cardanoscan, so anyone can check on Cardano what the app says.
import { CHAIN_MODE, NETWORK } from "./config";

const HOST = NETWORK === "mainnet" ? "cardanoscan.io" : `${NETWORK}.cardanoscan.io`;

/** Null when there is nothing to see there: the simulated chain, or not an id. */
export function explorerUrl(kind: "transaction" | "tokenPolicy" | "address", id: string | null | undefined): string | null {
  if (CHAIN_MODE === "mock" || !id || !(kind === "address" ? /^addr(_test)?1[0-9a-z]+$/ : /^[0-9a-f]{56,64}$/).test(id)) return null;
  return `https://${HOST}/${kind}/${id}`;
}
