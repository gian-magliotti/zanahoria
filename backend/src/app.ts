// App factory shared by main.ts and the e2e tests.
import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { type AppDeps, AppModule } from "./app.module.js";
import { AllErrorsFilter } from "./common/errors.filter.js";

export async function createApp(deps: AppDeps, opts: { logger?: boolean; prefix?: string } = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(deps), {
    logger: opts.logger === false ? false : ["log", "warn", "error"],
    abortOnError: false,
  });
  if (opts.prefix) app.setGlobalPrefix(opts.prefix);
  // Event photos come as base64 JSON (≤ 1 MB of image ≈ 1.4 MB of text).
  app.useBodyParser("json", { limit: "1.5mb" });
  // Signed transactions on their way to the chain provider (max 16 KB on chain).
  app.useBodyParser("raw", { type: "application/cbor", limit: "64kb" });
  app.use(cookieParser());
  app.useGlobalFilters(new AllErrorsFilter());
  app.enableCors({ origin: deps.config.webOrigin, credentials: true });
  app.enableShutdownHooks();
  await app.init();
  return app;
}
