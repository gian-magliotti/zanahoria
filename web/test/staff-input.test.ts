// What the organizer types to add a staff member: an email, a wallet address or
// (for power users) a key hash. Never asks them to know what a key hash is.
import { describe, expect, it } from "vitest";
import { classifyStaffInput } from "@/lib/staff-input";
import { bech32Encode } from "@/lib/address";

const pkh = "0b".repeat(28);
const enterprise = (net: number, hash: string) => bech32Encode(net === 1 ? "addr" : "addr_test", Uint8Array.from([0x60 | net, ...Buffer.from(hash, "hex")]));
const base = (net: number, hash: string) =>
  bech32Encode("addr_test", Uint8Array.from([0x00 | net, ...Buffer.from(hash, "hex"), ...Buffer.from("0c".repeat(28), "hex")]));

describe("classifyStaffInput", () => {
  it("an email is looked up", () => {
    expect(classifyStaffInput(" Juan@Example.com ", 0)).toEqual({ kind: "email", email: "juan@example.com" });
  });

  it("a testnet wallet address gives its key hash", () => {
    expect(classifyStaffInput(enterprise(0, pkh), 0)).toEqual({ kind: "wallet", pkh });
    expect(classifyStaffInput(base(0, pkh), 0)).toEqual({ kind: "wallet", pkh });
  });

  it("a key hash is accepted as is", () => {
    expect(classifyStaffInput(pkh.toUpperCase(), 0)).toEqual({ kind: "wallet", pkh });
  });

  it("a mainnet address on preprod is refused", () => {
    expect(classifyStaffInput(enterprise(1, pkh), 0)).toEqual({ kind: "invalid", error: "That address is from another Cardano network. Use their preprod wallet address." });
  });

  it("anything else gets a hint", () => {
    expect(classifyStaffInput("juan", 0)).toEqual({ kind: "invalid", error: "Enter their email or their wallet address (addr_test1…)" });
    expect(classifyStaffInput("", 0)).toEqual({ kind: "empty" });
  });
});
