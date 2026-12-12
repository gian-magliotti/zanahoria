// App factory shared by main.ts and the e2e tests.
import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import { type AppDeps, AppModule } from "./app.module.js";
import { AllErrorsFilter } from "./common/errors.filter.js";

export async function createApp(deps: AppDeps, opts: { logger?: boolean; prefix?: string } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.register(deps), {
    logger: opts.logger === false ? false : ["log", "warn", "error"],
    abortOnError: false,
  });
  if (opts.prefix) app.setGlobalPrefix(opts.prefix);
  app.use(cookieParser());
  app.useGlobalFilters(new AllErrorsFilter());
  app.enableCors({ origin: deps.config.webOrigin, credentials: true });
  app.enableShutdownHooks();
  await app.init();
  return app;
}
