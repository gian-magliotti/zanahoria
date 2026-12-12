import { Controller, Get, HttpCode, Inject, Post } from "@nestjs/common";
import { api } from "zanahoria-shared";
import { NoInput, ZBody } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import { CONFIG } from "../tokens.js";

@Controller("health")
export class HealthController {
  constructor(@Inject(CONFIG) private readonly cfg: AppConfig) {}

  @Get()
  @NoInput()
  health() {
    return { ok: true, chain: this.cfg.chain, network: this.cfg.network };
  }

  /** Smoke endpoint for the validation pipeline (L4.1). */
  @Post("echo")
  @HttpCode(200)
  echo(@ZBody(api.echoRequest) body: api.EchoRequest) {
    return body;
  }
}
