// Dev bridge (mock chain only): lets the web drive the SAME in-memory chain as
// the backend, so metadata checks, check-ins and history see what the UI did.
// Disappears (404) when CARROT_CHAIN=real or in production.
import { Controller, ForbiddenException, Header, HttpCode, Inject, NotFoundException, Post, UseGuards } from "@nestjs/common";
import type { MockCarrotClient } from "zanahoria-off-chain";
import { api, type CarrotClient } from "zanahoria-shared";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { ZBody } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CONFIG } from "../tokens.js";
import { MOCK_ADMIN } from "./chain.module.js";

const ALLOWED = new Set<string>(api.CHAIN_RPC_METHODS);

@Controller("dev")
export class DevChainController {
  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CARROT_CLIENT) private readonly client: CarrotClient,
    @Inject(MOCK_ADMIN) private readonly admin: MockCarrotClient | null,
  ) {}

  private guard() {
    if (this.cfg.chain !== "mock" || this.cfg.production) throw new NotFoundException();
  }

  @Post("chain")
  @HttpCode(200)
  @Header("content-type", "application/json")
  async call(@ZBody(api.chainRpcRequest) body: api.ChainRpcRequest): Promise<string> {
    this.guard();
    if (!ALLOWED.has(body.method)) throw new ForbiddenException(`method ${body.method} is not exposed`);
    const args = api.fromWire<unknown[]>(JSON.stringify(body.args));
    const fn = (this.client as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[body.method]!;
    const result = await fn.apply(this.client, args);
    return api.toWire({ result: result ?? null });
  }

  /**
   * Signed entry QR for a demo identity (no CIP-30 wallet to sign with): the
   * mock checks that the signing key is the ticket owner, so the session's
   * pkh signs. Real wallets sign with CIP-8 in the browser (L3.13).
   */
  @Post("ticket-qr")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async ticketQr(@CurrentUser() user: SessionUser, @ZBody(api.ticketQrRequest) body: api.TicketQrRequest) {
    this.guard();
    const signer = { signData: async () => ({ signature: "demo", key: user.pkh }) };
    return { qr: await this.client.createTicketQr(signer, body.policy, body.number) };
  }

  /** Mock stand-in for the Settings propose/apply flow of the admin portal: platform key only. */
  @Post("platform")
  @HttpCode(200)
  @Header("content-type", "application/json")
  @UseGuards(AuthGuard)
  async platform(@CurrentUser() user: SessionUser, @ZBody(api.devPlatformRequest) body: api.DevPlatformRequest): Promise<string> {
    this.guard();
    if (!this.admin) throw new ForbiddenException();
    if ((await this.admin.getPlatformConfig()).platformPkh !== user.pkh) {
      throw new ForbiddenException("only the platform key can change the platform config");
    }
    const patch = api.fromWire<Record<string, unknown>>(JSON.stringify(body.args[0] ?? {}));
    const allowed = ["feeBp", "feeFixed", "resaleFeeBp", "paused"];
    this.admin.setPlatformConfig(Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k))));
    return api.toWire({ result: await this.admin.getPlatformConfig() });
  }
}
