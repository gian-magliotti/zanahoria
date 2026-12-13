// Where a transaction built here pays someone. The contracts only know each person's
// key hash. An address made of just that works, but wallets like Lace or Google's
// don't show what arrives there: use the one the person signed in with.
import { bech32Encode, readAddress } from "./address";
import { ApiError, http } from "./api";

const bytes = (hex: string) => hex.match(/../g)!.map((b) => parseInt(b, 16));

const known = new Map<string, string>();

export async function payoutAddress(pkh: string, networkId: number): Promise<string> {
  const found = known.get(pkh);
  if (found) return found;
  // Better to fail and retry than to pay where they won't see it. Visitors only get quotes.
  const address = await http.payoutAddress(pkh).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  });
  const read = address ? readAddress(address) : null;
  if (address && read?.paymentKeyHash === pkh && read.networkId === networkId) {
    known.set(pkh, address);
    return address;
  }
  return bech32Encode(networkId === 1 ? "addr" : "addr_test", Uint8Array.from([0x60 | networkId, ...bytes(pkh)]));
}
