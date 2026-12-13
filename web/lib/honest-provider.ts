// Mesh's Koios provider answers "nothing there" when Koios refuses or fails, and
// the page would say that the ticket doesn't exist. This one says that it failed.
// (Same logic as backend/src/chain/honest-provider.ts; components don't import each other's source.)
import { CarrotError } from "zanahoria-shared";

interface Reader {
  fetchAddressUTxOs(address: string, asset?: string): Promise<unknown[]>;
}
interface WithAxios {
  _axiosInstance?: { interceptors: { response: { use(ok: undefined, failed: (e: unknown) => Promise<never>): void } } };
}

const down = () => new CarrotError("NETWORK", "chain provider did not answer");

export function honest<P extends Reader>(provider: P): P {
  const failed = new Set<string>();
  (provider as WithAxios)._axiosInstance?.interceptors.response.use(undefined, (e) => {
    const sent = (e as { config?: { data?: unknown } }).config?.data;
    if (typeof sent === "string") failed.add(sent);
    return Promise.reject(e);
  });
  const fetchAddressUTxOs = async (address: string, asset?: string) => {
    const query = JSON.stringify({ _addresses: [address] });
    failed.delete(query);
    const utxos = await provider.fetchAddressUTxOs(address, asset).catch(() => {
      throw down();
    });
    if (utxos.length === 0 && failed.has(query)) throw down();
    return utxos;
  };
  return Object.assign(Object.create(provider) as P, { fetchAddressUTxOs });
}
