// Web-standard UTF-8 / hex / base64url / deterministic hash helpers so the
// `zanahoria-off-chain` browser entry point never imports `node:*` or `Buffer`.

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function utf8ToHex(text: string): string {
  const bytes = encoder.encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToUtf8(hex: string): string {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error("Invalid hex string");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return decoder.decode(bytes);
}

export function utf8ToBase64Url(text: string): string {
  const bytes = encoder.encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToUtf8(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return decoder.decode(bytes);
}

/** Pure-JS deterministic 64-hex identifier (used only by the in-memory mock). */
export function deterministicHex64(input: string): string {
  const bytes = encoder.encode(input);
  const lanes = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    for (let j = 0; j < 8; j++) {
      let v = (lanes[j]! ^ (b + Math.imul(i + 1, j + 31))) >>> 0;
      v = Math.imul(v ^ (v >>> 16), 0x45d9f3b) >>> 0;
      v = Math.imul(v ^ (v >>> 16), 0x45d9f3b) >>> 0;
      lanes[j] = (v ^ (v >>> 16) ^ lanes[(j + 1) & 7]!) >>> 0;
    }
  }
  return lanes.map((x) => x.toString(16).padStart(8, "0")).join("");
}
