// The chain provider for the browser (L4.12). The web builds its transactions
// against this route instead of the provider itself: Koios sends no CORS
// headers, and the key of whoever runs the app stays on the server. Forwards
// only what the SDK uses, always to the configured provider.
import { BadGatewayException, Controller, Get, Inject, NotFoundException, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ZBody, ZParams, ZQuery } from "../common/zod.js";
import { CHAIN_PROVIDER } from "../tokens.js";
import type { ProviderUpstream } from "./real-client.js";
import { SharedReads, SharingTime } from "./shared-reads.js";

const ROUTES = {
  koios: {
    GET: /^(tip|epoch_params|asset_addresses|asset_info|policy_asset_info)$/,
    POST: /^(account_info|address_info|address_txs|block_info|ogmios|submittx|tx_cbor|tx_info)$/,
  },
  blockfrost: {
    GET: /^(accounts|addresses|assets|blocks|epochs|scripts|txs)(\/\w+)+$/,
    POST: /^(tx\/submit|utils\/txs\/evaluate\/utxos)$/,
  },
};
/**
 * Asked through `shared/…`, these answers can be some seconds old and are the same
 * for everyone: what pages show. Transactions are built without it.
 */
const SHARED = "shared";
const SHAREABLE = {
  koios: /^(epoch_params|asset_addresses|asset_info|policy_asset_info|address_info)$/,
  blockfrost: /^(addresses|assets|epochs|scripts)\//,
};
const SUBMIT = /^(submittx|tx\/submit)$/;
const params = z.object({ path: z.array(z.string().regex(/^\w+$/).max(200)).min(1).max(6) });
const query = z.record(z.string().max(200));
/** JSON, or the bytes of a signed transaction. */
const body = z.union([z.instanceof(Buffer), z.record(z.unknown())]);
const TIMEOUT_MS = 30_000;

interface Answer {
  status: number;
  type: string;
  text: string;
}

@Controller("chain/provider")
export class ProviderController {
  private readonly shared: SharedReads<Answer>;

  constructor(
    @Inject(CHAIN_PROVIDER) private readonly upstream: ProviderUpstream | null,
    @Inject(SharingTime) private readonly sharing: SharingTime,
  ) {
    this.shared = new SharedReads(sharing.ms);
  }

  @Get("*path")
  get(@ZParams(params) p: z.infer<typeof params>, @ZQuery(query) q: z.infer<typeof query>, @Res() res: Response) {
    return this.answer(res, "GET", p.path, new URLSearchParams(q).toString());
  }

  @Post("*path")
  post(@ZParams(params) p: z.infer<typeof params>, @ZBody(body) b: z.infer<typeof body>, @Res() res: Response) {
    return this.answer(res, "POST", p.path, "", b);
  }

  private async answer(res: Response, method: "GET" | "POST", segments: string[], search: string, sent?: z.infer<typeof body>) {
    const { upstream } = this;
    const path = (segments[0] === SHARED ? segments.slice(1) : segments).join("/");
    if (!upstream) throw new NotFoundException("no public chain provider in use");
    if (!ROUTES[upstream.kind][method].test(path)) throw new NotFoundException("not a chain provider route");
    const ask = () => this.forward(upstream, method, `${path}${search && `?${search}`}`, sent);
    const share = segments[0] === SHARED && SHAREABLE[upstream.kind].test(path) && !Buffer.isBuffer(sent);
    const a = await (share ? this.shared.get(`${path}?${search} ${JSON.stringify(sent)}`, ask, (got) => got.status === 200) : ask());
    if (SUBMIT.test(path) && a.status < 300) this.sharing.sent();
    res.status(a.status).type(a.type).setHeader("Cache-Control", "no-store").send(a.text);
  }

  private async forward(upstream: ProviderUpstream, method: "GET" | "POST", path: string, sent?: z.infer<typeof body>): Promise<Answer> {
    const cbor = Buffer.isBuffer(sent);
    try {
      const answer = await fetch(`${upstream.url}/${path}`, {
        method,
        headers: {
          accept: "application/json",
          ...(sent && { "content-type": cbor ? "application/cbor" : "application/json" }),
          ...upstream.headers,
        },
        body: cbor ? new Uint8Array(sent) : sent && JSON.stringify(sent),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: answer.status, type: answer.headers.get("content-type") ?? "application/json", text: await answer.text() };
    } catch {
      throw new BadGatewayException("the chain provider did not answer");
    }
  }
}
