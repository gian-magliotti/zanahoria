// L4.1: validation pipeline + "every route declares a Zod schema" coverage test.
import "reflect-metadata";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import { ZOD_ROUTE } from "../src/common/zod.js";
import { loadConfig } from "../src/config.js";
import { makeApp, type TestApp } from "./helpers.js";

describe("validation pipeline", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await makeApp();
  });
  afterAll(() => t.close());

  it("POST /health/echo with an invalid body → 400 with the Zod issues", async () => {
    const res = await t.http.post("/health/echo").send({ message: "" }).expect(400);
    expect(res.body.issues[0]).toMatchObject({ path: "message" });
  });

  it("rejects unknown fields", async () => {
    await t.http.post("/health/echo").send({ message: "hi", admin: true }).expect(400);
  });

  it("POST /health/echo with a valid body → 200", async () => {
    await t.http.post("/health/echo").send({ message: "hi" }).expect(200, { message: "hi" });
  });

  it("invalid path params → 400 before reaching the handler", async () => {
    await t.http.get("/events/not-a-policy").expect(400);
  });
});

describe("route coverage (EC-L4-01)", () => {
  it("every route declares a Zod schema or @NoInput()", () => {
    const mod = AppModule.register({ config: loadConfig({}), db: {} as never });
    const missing: string[] = [];
    let routes = 0;
    for (const ctrl of mod.controllers ?? []) {
      const proto = (ctrl as { prototype: Record<string, unknown> }).prototype;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const fn = proto[name];
        if (name === "constructor" || typeof fn !== "function") continue;
        if (Reflect.getMetadata(PATH_METADATA, fn) === undefined || Reflect.getMetadata(METHOD_METADATA, fn) === undefined) continue;
        routes += 1;
        if (!Reflect.getMetadata(ZOD_ROUTE, fn)) missing.push(`${(ctrl as { name: string }).name}.${name}`);
      }
    }
    expect(routes).toBeGreaterThan(15);
    expect(missing).toEqual([]);
  });
});
