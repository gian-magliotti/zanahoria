// CIP-30 / CIP-8 data-signature verification (COSE_Sign1 + COSE_Key).
import { checkSignature } from "@meshsdk/core";

export interface SignatureVerifier {
  /** True when `signature` signs `payloadHex` with the key behind `bech32Address`. */
  verify(payloadHex: string, sig: { signature: string; key: string }, bech32Address: string): Promise<boolean>;
}

export const meshSignatureVerifier: SignatureVerifier = {
  async verify(payloadHex, sig, bech32Address) {
    try {
      return await checkSignature(payloadHex, sig, bech32Address);
    } catch {
      return false;
    }
  },
};
