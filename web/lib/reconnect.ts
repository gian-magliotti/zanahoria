// Gets the wallet back after a page reload, without signing in again: the session
// cookie already says who it is, and no key is needed until something is signed.
import { readAddress, stakeKeyHash } from "./address";
import { NETWORK_ID, UTXOS_PROJECT_ID } from "./config";

const KEY = "carrot.wallet";

/** The extension of the last sign-in, to reconnect to the same one. */
export const rememberedWallet = {
  get: () => localStorage.getItem(KEY),
  set: (id: string) => localStorage.setItem(KEY, id),
  clear: () => localStorage.removeItem(KEY),
};

/** The Google wallet of `address`. Its public data is enough: UTXOS asks for approval when it signs. */
export async function googleWallet(address: string) {
  const keys = readAddress(address);
  if (!UTXOS_PROJECT_ID || !keys?.paymentKeyHash) return null;
  const { Web3Wallet } = await import("@utxos/sdk");
  const wallet = await Web3Wallet.initCardanoWallet({
    projectId: UTXOS_PROJECT_ID,
    appUrl: "https://utxos.dev/",
    networkId: NETWORK_ID as 0 | 1,
    fetcher: undefined,
    submitter: undefined,
    keyHashes: { cardanoPubKeyHash: keys.paymentKeyHash, cardanoStakeCredentialHash: stakeKeyHash(address) ?? "" } as never,
  });
  return (await wallet.getChangeAddressBech32()) === address ? wallet : null;
}

/** Extensions add themselves to the page a moment after it loads. */
export async function waitForExtension<T>(find: () => T | undefined, tries = 15, everyMs = 200): Promise<T | undefined> {
  for (let i = 0; i < tries; i++) {
    const found = find();
    if (found) return found;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return undefined;
}
