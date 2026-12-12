import {
  checkSignature,
  pubKeyAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import {
  type DataSigner,
  HASH_28_HEX_LENGTH,
  type PolicyId,
  type QrCheck,
  SignDataUnsupportedError,
  type VerificationKeyHash,
} from "zanahoria-shared/domain";

/** Maximum accepted QR payload length (bytes) to guard against DoS payloads. */
export const MAX_QR_LENGTH = 2_048;

const POLICY_RE = new RegExp(`^[0-9a-f]{${HASH_28_HEX_LENGTH}}$`);

type QrPayload = {
  v: 1;
  e: PolicyId;
  n: number;
  ts: number;
};

type QrEnvelope = {
  p: QrPayload;
  s: string;
  k: string;
};

function serializeQrPayloadHex(payload: QrPayload): string {
  const canonical = JSON.stringify({
    v: payload.v,
    e: payload.e,
    n: payload.n,
    ts: payload.ts,
  });
  return Buffer.from(canonical, "utf-8").toString("hex");
}

/**
 * Create a compact CIP-8 signed ticket QR payload (L3.13):
 *   `base64url(JSON({ p: { v: 1, e, n, ts }, s: signature, k: key }))`
 */
export async function createTicketQr(
  signer: DataSigner,
  eventPolicy: PolicyId,
  number: number,
  now: number = Date.now(),
): Promise<string> {
  if (!signer || typeof signer.signData !== "function") {
    throw new SignDataUnsupportedError();
  }
  const payload: QrPayload = { v: 1, e: eventPolicy, n: number, ts: now };
  const payloadHex = serializeQrPayloadHex(payload);
  const { signature, key } = await signer.signData(payloadHex);
  const envelope: QrEnvelope = { p: payload, s: signature, k: key };
  return Buffer.from(JSON.stringify(envelope), "utf-8").toString("base64url");
}

export type VerifyTicketQrOptions = {
  now: number;
  maxAgeMs: number;
  skewMs: number;
  networkId?: 0 | 1;
  /** Resolve the authoritative on-chain (or snapshot) owner PKH for `(eventPolicy, number)`. */
  resolveOwner: (
    eventPolicy: PolicyId,
    number: number,
  ) => Promise<VerificationKeyHash | null>;
};

/**
 * Verify a CIP-8 signed ticket QR payload (L3.13):
 * checks size, structure, expiration (`maxAgeMs`), clock skew (`skewMs`),
 * ticket existence, cryptographic signature, and that the signing key matches
 * `TicketDatum.owner`.
 */
export async function verifyTicketQr(
  encoded: string,
  opts: VerifyTicketQrOptions,
): Promise<QrCheck> {
  if (
    typeof encoded !== "string" ||
    encoded.length === 0 ||
    encoded.length > MAX_QR_LENGTH
  ) {
    return { valid: false, reason: "malformed" };
  }

  let env: Partial<QrEnvelope>;
  try {
    env = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8"),
    ) as Partial<QrEnvelope>;
  } catch {
    return { valid: false, reason: "malformed" };
  }

  const p = env.p;
  if (
    !p ||
    p.v !== 1 ||
    typeof p.e !== "string" ||
    !POLICY_RE.test(p.e) ||
    typeof p.n !== "number" ||
    !Number.isSafeInteger(p.n) ||
    p.n < 1 ||
    typeof p.ts !== "number" ||
    !Number.isSafeInteger(p.ts) ||
    p.ts <= 0 ||
    typeof env.s !== "string" ||
    env.s.length === 0 ||
    typeof env.k !== "string" ||
    env.k.length === 0
  ) {
    return { valid: false, reason: "malformed" };
  }

  if (p.ts + opts.maxAgeMs < opts.now) {
    return { valid: false, reason: "expired" };
  }
  if (p.ts - opts.skewMs > opts.now) {
    return { valid: false, reason: "future" };
  }

  const owner = await opts.resolveOwner(p.e, p.n);
  if (!owner) {
    return { valid: false, reason: "ticket_not_found" };
  }

  const payloadHex = serializeQrPayloadHex(p);
  const sig = { signature: env.s, key: env.k };

  try {
    const sigValid = await checkSignature(payloadHex, sig);
    if (!sigValid) {
      return { valid: false, reason: "invalid_signature" };
    }
    const ownerAddress = serializeAddressObj(
      pubKeyAddress(owner),
      opts.networkId ?? 0,
    );
    const ownerMatches = await checkSignature(payloadHex, sig, ownerAddress);
    if (!ownerMatches) {
      return { valid: false, reason: "not_owner" };
    }
  } catch {
    return { valid: false, reason: "invalid_signature" };
  }

  return {
    valid: true,
    eventPolicy: p.e,
    number: p.n,
    owner,
    issuedAt: p.ts,
  };
}
