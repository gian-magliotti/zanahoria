// Mesh's Koios provider answers "nothing there" when Koios refuses or fails, and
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
  const failed = new Set<string>();
  (provider as WithAxios)._axiosInstance?.interceptors.response.use(undefined, (e) => {
    const sent = (e as { config?: { data?: unknown } }).config?.data;
    if (typeof sent === "string") failed.add(sent);
    return Promise.reject(e);
  });
  return derive(provider, async (address, asset) => {
    const query = JSON.stringify({ _addresses: [address] });
    failed.delete(query);
    const utxos = await provider.fetchAddressUTxOs(address, asset).catch(() => {
      throw new ServiceUnavailableException(CHAIN_DOWN);
    });
    if (utxos.length === 0 && failed.has(query)) throw new ServiceUnavailableException(CHAIN_DOWN);
    return utxos as Utxos<P>;
  });
}

/** The same provider, reading addresses in another way. */
export function derive<P extends Reader>(provider: P, fetchAddressUTxOs: (address: string, asset?: string) => Promise<Utxos<P>>): P {
  return Object.assign(Object.create(provider) as P, { fetchAddressUTxOs });
}
