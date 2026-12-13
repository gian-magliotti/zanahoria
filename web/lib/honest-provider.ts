// Mesh's providers answer "nothing there" when Koios or Blockfrost fail, and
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
  let failures = 0;
  (provider as WithAxios)._axiosInstance?.interceptors.response.use(undefined, (e) => {
    // Blockfrost answers 404 for an address nobody used yet: that is an answer.
    if ((e as { response?: { status?: number } }).response?.status !== 404) failures++;
    return Promise.reject(e);
  });
  const fetchAddressUTxOs = async (address: string, asset?: string) => {
    const before = failures;
    const utxos = await provider.fetchAddressUTxOs(address, asset).catch(() => {
      throw down();
    });
    if (utxos.length === 0 && failures > before) throw down();
    return utxos;
  };
  return Object.assign(Object.create(provider) as P, { fetchAddressUTxOs });
}
