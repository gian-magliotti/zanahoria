// Public read-only chain deployment metadata for the web frontend (L4.12).
// Exposes ONLY public on-chain coordinates from `carrot.deployment.json` (no secrets).
import { Controller, Get, Inject, NotFoundException } from "@nestjs/common";
import { loadCarrotDeployment } from "zanahoria-off-chain/node";
import { NoInput } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import { CHAIN_PROVIDER, CONFIG } from "../tokens.js";
import { type ProviderUpstream, realClientOptions } from "./real-client.js";

@Controller("chain")
export class ChainController {
  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CHAIN_PROVIDER) private readonly provider: ProviderUpstream | null,
  ) {}

  @Get("deployment")
  @NoInput()
  deployment() {
    if (this.cfg.chain !== "real") {
      throw new NotFoundException("no on-chain deployment configured (mock mode)");
    }
    const opts = realClientOptions(process.env, this.cfg.network);
    const deployment = loadCarrotDeployment(opts.deploymentPath) ?? loadCarrotDeployment();
    if (!deployment) {
      throw new NotFoundException(
        `Carrot deployment file not found at "${opts.deploymentPath}". Run \`just -f off-chain/Justfile deploy\`.`,
      );
    }
    return {
      network: this.cfg.network,
      deployment,
      indexerUrl: opts.indexerUrl,
      /** What /chain/provider speaks. */
      provider: this.provider?.kind ?? "koios",
    };
  }
}
