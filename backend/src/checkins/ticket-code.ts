// Entry codes that renew themselves. The guest's phone asks for a new one every
// few seconds with its session, so no wallet has to approve anything at the door.
// The code is sealed for whoever asked for it, and the scan opens it with the
// owner the chain says: a code of someone who doesn't own the ticket is useless.
import { Inject, Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CarrotClient, QrCheck } from "zanahoria-shared";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG } from "../tokens.js";

/** `ct1.<policy>.<number>.<time>.<seal>`: short, so the QR is easy to scan in the dark. */
const FORMAT = /^ct1\.([\w-]{38})\.([1-9]\d{0,8})\.([0-9a-z]{1,10})\.([\w-]{22})$/;
const SEAL_BYTES = 16;

@Injectable()
export class TicketCodes {
  constructor(
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  private seal(content: string, owner: string): Buffer {
    return createHmac("sha256", this.cfg.jwtSecret).update(`carrot-ticket:${owner}:${content}`).digest().subarray(0, SEAL_BYTES);
  }

  /** Anyone can ask, but the code only opens the door if `owner` really owns the ticket. */
  issue(eventPolicy: string, number: number, owner: string): string {
    const content = `${Buffer.from(eventPolicy, "hex").toString("base64url")}.${number}.${this.now().toString(36)}`;
    return `ct1.${content}.${this.seal(content, owner).toString("base64url")}`;
  }

  /** Checks a scanned code: ours, or one signed by the owner's wallet (L3's SDK). */
  async verify(code: string, at: number): Promise<QrCheck> {
    const ours = FORMAT.exec(code);
    if (!ours) {
      return this.chain.verifyTicketQr(code, { now: at, maxAgeMs: this.cfg.qrMaxAgeMs, skewMs: this.cfg.qrSkewMs });
    }
    const [eventPolicy, number, issuedAt] = [Buffer.from(ours[1]!, "base64url").toString("hex"), Number(ours[2]), parseInt(ours[3]!, 36)];
    if (issuedAt + this.cfg.qrMaxAgeMs < at) return { valid: false, reason: "expired" };
    if (issuedAt - this.cfg.qrSkewMs > at) return { valid: false, reason: "future" };
    const ticket = await this.chain.getTicket(eventPolicy, number);
    if (!ticket) return { valid: false, reason: "ticket_not_found" };
    const seal = this.seal(`${ours[1]}.${ours[2]}.${ours[3]}`, ticket.owner);
    if (!timingSafeEqual(seal, Buffer.from(ours[4]!, "base64url"))) return { valid: false, reason: "not_owner" };
    return { valid: true, eventPolicy, number, owner: ticket.owner, issuedAt };
  }
}
