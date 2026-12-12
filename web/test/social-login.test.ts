// Regression: browsers block popups that don't open straight from a click.
// UTXOS opens one popup to connect and another to sign; the second one came
// seconds after the click (after the user finished in the first) and was blocked.
// The login is now two clicks: connect, then confirm (which signs first thing).
import { describe, expect, it, vi } from "vitest";
import { startSocialLogin, type SocialDeps } from "../lib/social-login";

function deps(order: string[]): SocialDeps {
  return {
    enable: vi.fn(async () => {
      order.push("enable");
      return {
        address: "addr_test1xyz",
        email: "ana@example.com",
        signData: async () => {
          order.push("signData");
          return { signature: "sig", key: "key" };
        },
      };
    }),
    nonce: vi.fn(async () => {
      order.push("nonce");
      return { nonce: "n1", message: "Sign in to Carrot" };
    }),
    verify: vi.fn(async (body) => {
      order.push("verify");
      return { ...body, walletAddress: body.address } as never;
    }),
  };
}

describe("social login (two clicks)", () => {
  it("the first click connects and fetches the nonce, but does not sign", async () => {
    const order: string[] = [];
    const pending = await startSocialLogin(deps(order));
    expect(order).toEqual(["enable", "nonce"]);
    expect(pending.email).toBe("ana@example.com");
  });

  it("the second click signs before any other await, then verifies", async () => {
    const order: string[] = [];
    const d = deps(order);
    const pending = await startSocialLogin(d);
    const done = await pending.confirm();
    expect(order).toEqual(["enable", "nonce", "signData", "verify"]);
    expect(d.verify).toHaveBeenCalledWith({
      address: "addr_test1xyz",
      nonce: "n1",
      signature: "sig",
      key: "key",
      loginType: "social",
      email: "ana@example.com",
    });
    expect(done.walletAddress).toBe("addr_test1xyz");
  });
});
