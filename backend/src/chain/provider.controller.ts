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
const params = z.object({ path: z.array(z.string().regex(/^\w+$/).max(200)).min(1).max(5) });
const query = z.record(z.string().max(200));
/** JSON, or the bytes of a signed transaction. */
const body = z.union([z.instanceof(Buffer), z.record(z.unknown())]);
const TIMEOUT_MS = 30_000;

@Controller("chain/provider")
export class ProviderController {
  constructor(@Inject(CHAIN_PROVIDER) private readonly upstream: ProviderUpstream | null) {}

  @Get("*path")
  get(@ZParams(params) p: z.infer<typeof params>, @ZQuery(query) q: z.infer<typeof query>, @Res() res: Response) {
    return this.forward(res, "GET", p.path.join("/"), new URLSearchParams(q).toString());
  }

  @Post("*path")
  post(@ZParams(params) p: z.infer<typeof params>, @ZBody(body) b: z.infer<typeof body>, @Res() res: Response) {
    return this.forward(res, "POST", p.path.join("/"), "", b);
  }

  private async forward(res: Response, method: "GET" | "POST", path: string, search: string, sent?: z.infer<typeof body>) {
    const { upstream } = this;
    if (!upstream) throw new NotFoundException("no public chain provider in use");
    if (!ROUTES[upstream.kind][method].test(path)) throw new NotFoundException("not a chain provider route");
    const cbor = Buffer.isBuffer(sent);
    let answer: globalThis.Response;
    let text: string;
    try {
      answer = await fetch(`${upstream.url}/${path}${search && `?${search}`}`, {
        method,
        headers: {
          accept: "application/json",
          ...(sent && { "content-type": cbor ? "application/cbor" : "application/json" }),
          ...upstream.headers,
        },
        body: cbor ? new Uint8Array(sent) : sent && JSON.stringify(sent),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await answer.text();
    } catch {
      throw new BadGatewayException("the chain provider did not answer");
    }
    res
      .status(answer.status)
      .type(answer.headers.get("content-type") ?? "application/json")
      .setHeader("Cache-Control", "no-store")
      .send(text);
  }
}
