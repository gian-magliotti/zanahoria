// A hosted demo (e.g. on Render) runs in production mode on the mock chain only
// when the operator opts in explicitly with CARROT_PUBLIC_DEMO=1.
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const SECRET = "x".repeat(40);

describe("config: demo mode", () => {
  it("local dev on the mock chain is a demo", () => {
    expect(loadConfig({ NODE_ENV: "development" }).demo).toBe(true);
  });

  it("production refuses the mock chain unless the public demo is opted in", () => {
    expect(() => loadConfig({ NODE_ENV: "production", JWT_SECRET: SECRET })).toThrow(/CARROT_PUBLIC_DEMO/);
    const cfg = loadConfig({ NODE_ENV: "production", JWT_SECRET: SECRET, CARROT_PUBLIC_DEMO: "1" });
    expect(cfg.demo).toBe(true);
    expect(cfg.cookieSecure).toBe(true);
  });

  it("the real chain is never a demo", () => {
    expect(loadConfig({ NODE_ENV: "production", JWT_SECRET: SECRET, CARROT_CHAIN: "real", CARROT_PUBLIC_DEMO: "1" }).demo).toBe(false);
    expect(loadConfig({ CARROT_CHAIN: "real" }).demo).toBe(false);
  });
});
