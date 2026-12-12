import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { SignDataUnsupportedError } from "zanahoria-shared/domain";

import { createTicketQr, MAX_QR_LENGTH, verifyTicketQr } from "./qr.js";

const POLICY_E = "aa".repeat(28);
const NOW = 1_800_000_000_000;

async function createTestWallet() {
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const pkh = deserializeAddress(address).pubKeyHash;
  const signer = {
    signData: (payloadHex: string) => wallet.signData(payloadHex, address),
  };
  return { wallet, address, pkh, signer };
}

describe("CIP-8 signed ticket QR (L3.13)", () => {
  it("verifies a valid QR signed by the ticket owner", async () => {
    const owner = await createTestWallet();
    const qr = await createTicketQr(owner.signer, POLICY_E, 24, NOW);

    const check = await verifyTicketQr(qr, {
      now: NOW + 10_000,
      maxAgeMs: 60_000,
      skewMs: 5_000,
      resolveOwner: async () => owner.pkh,
    });

    expect(check).toEqual({
      valid: true,
      eventPolicy: POLICY_E,
      number: 24,
      owner: owner.pkh,
      issuedAt: NOW,
    });
  });

  it("rejects expired QR and QR from the future beyond skewMs", async () => {
    const owner = await createTestWallet();
    const qr = await createTicketQr(owner.signer, POLICY_E, 1, NOW);

    expect(
      await verifyTicketQr(qr, {
        now: NOW + 60_001,
        maxAgeMs: 60_000,
        skewMs: 5_000,
        resolveOwner: async () => owner.pkh,
      }),
    ).toEqual({ valid: false, reason: "expired" });

    expect(
      await verifyTicketQr(qr, {
        now: NOW - 5_001,
        maxAgeMs: 60_000,
        skewMs: 5_000,
        resolveOwner: async () => owner.pkh,
      }),
    ).toEqual({ valid: false, reason: "future" });
  });

  it("rejects QR signed by someone other than the owner", async () => {
    const owner = await createTestWallet();
    const attacker = await createTestWallet();
    const qr = await createTicketQr(attacker.signer, POLICY_E, 1, NOW);

    const check = await verifyTicketQr(qr, {
      now: NOW + 1_000,
      maxAgeMs: 60_000,
      skewMs: 5_000,
      resolveOwner: async () => owner.pkh,
    });
    expect(check).toEqual({ valid: false, reason: "not_owner" });
  });

  it("rejects tampered ticket number or eventPolicy", async () => {
    const owner = await createTestWallet();
    const qr = await createTicketQr(owner.signer, POLICY_E, 1, NOW);

    const decoded = JSON.parse(Buffer.from(qr, "base64url").toString("utf-8"));
    decoded.p.n = 2; // tamper ticket number
    const tampered = Buffer.from(JSON.stringify(decoded), "utf-8").toString("base64url");

    const check = await verifyTicketQr(tampered, {
      now: NOW + 1_000,
      maxAgeMs: 60_000,
      skewMs: 5_000,
      resolveOwner: async () => owner.pkh,
    });
    expect(check).toEqual({ valid: false, reason: "invalid_signature" });
  });

  it("rejects malformed or oversized payloads and wallets without signData", async () => {
    expect(
      await verifyTicketQr("not-valid-json", {
        now: NOW,
        maxAgeMs: 60_000,
        skewMs: 5_000,
        resolveOwner: async () => "11".repeat(28),
      }),
    ).toEqual({ valid: false, reason: "malformed" });

    expect(
      await verifyTicketQr("a".repeat(MAX_QR_LENGTH + 1), {
        now: NOW,
        maxAgeMs: 60_000,
        skewMs: 5_000,
        resolveOwner: async () => "11".repeat(28),
      }),
    ).toEqual({ valid: false, reason: "malformed" });

    await expect(
      createTicketQr({} as never, POLICY_E, 1, NOW),
    ).rejects.toThrow(SignDataUnsupportedError);
  });
});
