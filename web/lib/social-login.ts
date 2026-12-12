// Google/email sign-in (UTXOS) in two clicks. Each UTXOS action opens a popup,
// and browsers only allow popups opened straight from a click. So:
//   1. connect(): opens the UTXOS popup, then fetches the sign-in nonce;
//   2. confirm(): opens the signing popup first thing, then verifies.
import type { api } from "zanahoria-shared";

export interface SocialWallet {
  address: string;
  email?: string;
  signData(address: string, payloadHex: string): Promise<{ signature: string; key: string }>;
}

export interface SocialDeps {
  enable(): Promise<SocialWallet>;
  nonce(address: string): Promise<{ nonce: string; message: string }>;
  verify(body: api.VerifyRequest): Promise<api.UserDto>;
}

export interface PendingSocialLogin {
  email?: string;
  /** Call from a click handler: the signing popup opens before anything else awaits. */
  confirm(): Promise<api.UserDto>;
}

const utf8Hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

export async function startSocialLogin(deps: SocialDeps): Promise<PendingSocialLogin & { wallet: SocialWallet }> {
  const wallet = await deps.enable();
  const { nonce, message } = await deps.nonce(wallet.address);
  return {
    wallet,
    email: wallet.email,
    async confirm() {
      const sig = await wallet.signData(wallet.address, utf8Hex(message));
      return deps.verify({
        address: wallet.address,
        nonce,
        signature: sig.signature,
        key: sig.key,
        loginType: "social",
        ...(wallet.email ? { email: wallet.email } : {}),
      });
    },
  };
}
