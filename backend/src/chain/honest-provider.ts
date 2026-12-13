// Mesh's providers answer "nothing there" when Koios or Blockfrost fail, and
// the app would show that there are no events. This one says that it failed.
// (Same logic as web/lib/honest-provider.ts; components don't import each other's source.)
import { ServiceUnavailableException } from "@nestjs/common";

type Utxos<P> = P extends { fetchAddressUTxOs(address: string, asset?: string): Promise<infer U> } ? U : never;
interface Reader {
  fetchAddressUTxOs(address: string, asset?: string): Promise<unknown[]>;
}
interface WithAxios {
  _axiosInstance?: { interceptors: { response: { use(ok: undefined, failed: (e: unknown) => Promise<never>): void } } };
}

const CHAIN_DOWN = "the chain provider did not answer";

export function honest<P extends Reader>(provider: P): P {
  let failures = 0;
  (provider as WithAxios)._axiosInstance?.interceptors.response.use(undefined, (e) => {
    // Blockfrost answers 404 for an address nobody used yet: that is an answer.
    if ((e as { response?: { status?: number } }).response?.status !== 404) failures++;
    return Promise.reject(e);
  });
  return derive(provider, async (address, asset) => {
    const before = failures;
    const utxos = await provider.fetchAddressUTxOs(address, asset).catch(() => {
      throw new ServiceUnavailableException(CHAIN_DOWN);
    });
    if (utxos.length === 0 && failures > before) throw new ServiceUnavailableException(CHAIN_DOWN);
    return utxos as Utxos<P>;
  });
}

/** The same provider, reading addresses in another way. */
export function derive<P extends Reader>(provider: P, fetchAddressUTxOs: (address: string, asset?: string) => Promise<Utxos<P>>): P {
  return Object.assign(Object.create(provider) as P, { fetchAddressUTxOs });
}
