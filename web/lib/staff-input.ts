// The "Email or wallet address" field of a staff row.
import { readAddress } from "./address";

export type StaffInput =
  | { kind: "empty" }
  | { kind: "email"; email: string }
  | { kind: "wallet"; pkh: string }
  | { kind: "invalid"; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PKH_RE = /^[0-9a-f]{56}$/;

export function classifyStaffInput(raw: string, networkId: number): StaffInput {
  const text = raw.trim();
  if (!text) return { kind: "empty" };
  if (EMAIL_RE.test(text)) return { kind: "email", email: text.toLowerCase() };
  if (PKH_RE.test(text.toLowerCase())) return { kind: "wallet", pkh: text.toLowerCase() };
  const a = readAddress(text);
  if (a) {
    if (a.networkId !== networkId) {
      return { kind: "invalid", error: `That address is from another Cardano network. Use their ${networkId === 0 ? "preprod" : "mainnet"} wallet address.` };
    }
    if (!a.paymentKeyHash) return { kind: "invalid", error: "That is a contract address, not a person's wallet." };
    return { kind: "wallet", pkh: a.paymentKeyHash };
  }
  return { kind: "invalid", error: `Enter their email or their wallet address (${networkId === 0 ? "addr_test1" : "addr1"}…)` };
}
