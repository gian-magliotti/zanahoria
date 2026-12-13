// Regression: any failure (Koios down, wallet still reconnecting) was shown as
// "You already claimed the refund of this ticket" and hid the button to claim it.
import { expect, it } from "vitest";
import { CarrotError, ValidationError } from "zanahoria-shared";
import { refundPending } from "@/lib/refund";

const fails = (e: Error) => () => Promise.reject(e);

it("is pending when it can be claimed, also before the wallet reconnects", async () => {
  expect(await refundPending(async () => ({}) as never)).toBe(true);
  expect(await refundPending(fails(new ValidationError("A signing wallet is required to build transactions; this CarrotClient was created in read-only mode.")))).toBe(true);
});

it("was claimed only when its escrow is gone", async () => {
  expect(await refundPending(fails(new ValidationError("No escrow UTxO found for ticket #1 of event ab.")))).toBe(false);
  expect(await refundPending(fails(new Error("Escrow for ticket #1 was already claimed.")))).toBe(false);
  await expect(refundPending(fails(new CarrotError("NETWORK", "chain provider did not answer")))).rejects.toThrow();
});
