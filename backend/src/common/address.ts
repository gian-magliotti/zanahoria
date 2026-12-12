// Shelley address helpers without a full serialization library: CIP-30 gives
// addresses as hex bytes, users and Mesh use bech32. We only need the network,
// the bech32 form and the payment key hash.

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i]!;
  }
  return chk;
}
const hrpExpand = (hrp: string) => [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const v of data) {
    if (v < 0 || v >> from !== 0) return null;
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || (acc << (to - bits)) & maxv) {
    return null;
  }
  return out;
}

export function bech32Encode(hrp: string, bytes: Uint8Array): string {
  const data = convertBits([...bytes], 8, 5, true)!;
  const values = [...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0];
  const mod = polymod(values) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >> (5 * (5 - i))) & 31);
  return `${hrp}1${[...data, ...checksum].map((d) => CHARSET[d]).join("")}`;
}

export function bech32Decode(s: string): { hrp: string; bytes: Uint8Array } | null {
  const lower = s.toLowerCase();
  if (lower !== s && s.toUpperCase() !== s) return null;
  const pos = lower.lastIndexOf("1");
  if (pos < 1 || pos + 7 > lower.length) return null;
  const hrp = lower.slice(0, pos);
  const data: number[] = [];
  for (const c of lower.slice(pos + 1)) {
    const d = CHARSET.indexOf(c);
    if (d === -1) return null;
    data.push(d);
  }
  if (polymod([...hrpExpand(hrp), ...data]) !== 1) return null;
  const bytes = convertBits(data.slice(0, -6), 5, 8, false);
  return bytes ? { hrp, bytes: Uint8Array.from(bytes) } : null;
}

export interface ParsedAddress {
  bech32: string;
  hex: string;
  networkId: number; // 0 = testnets, 1 = mainnet
  /** Payment key hash; null for script-payment addresses. */
  paymentKeyHash: string | null;
}

const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** Accepts a bech32 or hex Shelley address (base or enterprise). */
export function parseAddress(input: string): ParsedAddress | null {
  let bytes: Uint8Array | null = null;
  if (/^[0-9a-fA-F]+$/.test(input) && input.length % 2 === 0) {
    bytes = Uint8Array.from(Buffer.from(input, "hex"));
  } else {
    const d = bech32Decode(input);
    if (!d || !d.hrp.startsWith("addr")) return null;
    bytes = d.bytes;
  }
  if (bytes.length < 29) return null;
  const header = bytes[0]!;
  const type = header >> 4;
  const networkId = header & 0x0f;
  // Shelley base (0-3) and enterprise (6-7) addresses carry a payment credential.
  if (!(type <= 3 || type === 6 || type === 7)) return null;
  const paymentIsKey = type % 2 === 0;
  const hrp = networkId === 1 ? "addr" : "addr_test";
  return {
    bech32: bech32Encode(hrp, bytes),
    hex: toHex(bytes),
    networkId,
    paymentKeyHash: paymentIsKey ? toHex(bytes.slice(1, 29)) : null,
  };
}
