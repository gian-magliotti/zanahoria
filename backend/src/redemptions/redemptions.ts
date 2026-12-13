// Voucher redemption relay (D-16, L4.6). The bartender scans the guest's
// redeem QR (scan → awaiting_owner); the guest's phone builds the Redeem tx and
// signs it (sign → pending); the bartender takes it, co-signs and submits
// (take → taken, complete → submitted). The relay only carries bytes: the
// validators decide.
import {
  BadRequestException,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  GoneException,
  HttpCode,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { api, type CarrotClient } from "zanahoria-shared";
import { and, eq, gt, inArray, lte, or } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { TicketCodes } from "../checkins/ticket-code.js";
import { ZBody, ZParams } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import type { Db } from "../db/db.js";
import { redemptionRequests } from "../db/schema.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, DB, RECENT_CHAIN } from "../tokens.js";

/** Extra time for a transaction that was being sent when its request expired. */
const TAKEN_GRACE_MS = 60_000;
const OPEN = ["awaiting_owner", "pending", "taken"] as const;

type Row = typeof redemptionRequests.$inferSelect;

export const bodyHashOf = (unsignedTx: string) => createHash("sha256").update(unsignedTx).digest("hex");

const toDto = (r: Row): api.RedemptionDto => ({
  id: r.id,
  eventPolicy: r.eventPolicy,
  ticketNumber: r.ticketNumber,
  ownerPkh: r.ownerPkh,
  staffPkh: r.staffPkh,
  amount: r.amount,
  voucherCode: r.voucherCode ?? null,
  unsignedTx: r.unsignedTx,
  ownerWitness: r.ownerWitness,
  bodyHash: r.bodyHash,
  status: r.status,
  txHash: r.txHash,
  expiresAt: r.expiresAt.toISOString(),
});

@Injectable()
export class RedemptionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(RECENT_CHAIN) private readonly recent: CarrotClient,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(TicketCodes) private readonly codes: TicketCodes,
  ) {}

  private async expireOld() {
    await this.db
      .update(redemptionRequests)
      .set({ status: "expired" })
      .where(
        or(
          and(inArray(redemptionRequests.status, ["awaiting_owner", "pending"]), lte(redemptionRequests.expiresAt, new Date(this.now()))),
          // Taken but never completed (the staff's phone died, the network refused it): let the guest ask again.
          and(eq(redemptionRequests.status, "taken"), lte(redemptionRequests.expiresAt, new Date(this.now() - TAKEN_GRACE_MS))),
        ),
      );
  }

  /** The bartender scanned the guest's redeem QR. */
  async scan(policy: string, staffPkh: string, req: api.ScanRedemptionRequest): Promise<api.RedemptionDto> {
    const ev = await this.chain.getEvent(policy);
    if (!ev?.staff.find((s) => s.pkh === staffPkh)?.active) {
      throw new ForbiddenException("only active staff of this event can redeem vouchers");
    }
    // Same rules as the Redeem validator, so the staff reads why instead of a failed transaction.
    if (ev.status !== "OnSale") throw new UnprocessableEntityException("this event no longer accepts vouchers");
    if (this.now() >= ev.distributionDate) {
      throw new UnprocessableEntityException("vouchers could be used only before the payout date");
    }
    const parsed = api.parseRedeemCode(req.code);
    if (!parsed) throw new BadRequestException("not a Carrot voucher code");
    const check = await this.codes.verify(parsed.ticketQr, this.now());
    if (!check.valid) throw new BadRequestException(check.reason);
    if (check.eventPolicy !== policy) throw new BadRequestException("ticket of another event");
    const ticket = await this.chain.getTicket(policy, check.number);
    if (!ticket || ticket.withdrawn) throw new BadRequestException("ticket_not_found");
    if (ticket.owner === staffPkh) throw new UnprocessableEntityException("staff cannot redeem their own ticket");
    if (ticket.listed !== null) {
      throw new UnprocessableEntityException("this ticket is listed for resale, the guest has to unlist it first");
    }
    let voucherCode: string | null = parsed.voucherCode;
    if (voucherCode !== null) {
      const held = ticket.vouchers.find((v) => v.code === voucherCode)?.amount ?? 0;
      if (parsed.amount > held) {
        throw new UnprocessableEntityException(
          `only ${held} ${api.decodeVoucherLabel(voucherCode)} voucher(s) left on this ticket`,
        );
      }
    } else if (ticket.vouchers.length === 1) {
      voucherCode = ticket.vouchers[0]!.code;
      if (parsed.amount > ticket.vouchers[0]!.amount) {
        throw new UnprocessableEntityException(
          `only ${ticket.vouchers[0]!.amount} ${api.decodeVoucherLabel(voucherCode)} voucher(s) left on this ticket`,
        );
      }
    } else if (ticket.vouchers.length > 1) {
      throw new UnprocessableEntityException("this ticket has multiple voucher types; choose which one to redeem");
    } else if (parsed.amount > ticket.vouchersRemaining) {
      throw new UnprocessableEntityException(`only ${ticket.vouchersRemaining} voucher(s) left on this ticket`);
    }
    const [row] = await this.db
      .insert(redemptionRequests)
      .values({
        eventPolicy: policy,
        ticketNumber: ticket.number,
        ownerPkh: ticket.owner,
        staffPkh,
        amount: parsed.amount,
        voucherCode,
        unsignedTx: "",
        bodyHash: "",
        status: "awaiting_owner",
        expiresAt: new Date(this.now() + this.cfg.redemptionTtlMs),
      })
      .returning();
    return toDto(row!);
  }

  /** Requests on one ticket that still need the owner or the staff. Owner only. */
  async openForTicket(policy: string, number: number, pkh: string): Promise<api.RedemptionDto[]> {
    const ticket = await this.recent.getTicket(policy, number);
    if (!ticket) throw new NotFoundException("ticket not found");
    if (ticket.owner !== pkh) throw new ForbiddenException("only the ticket owner can see its requests");
    await this.expireOld();
    const rows = await this.db
      .select()
      .from(redemptionRequests)
      .where(
        and(
          eq(redemptionRequests.eventPolicy, policy),
          eq(redemptionRequests.ticketNumber, number),
          eq(redemptionRequests.ownerPkh, pkh),
          inArray(redemptionRequests.status, [...OPEN]),
        ),
      );
    return rows.map(toDto);
  }

  /** The owner approves: uploads the Redeem tx it built and signed. */
  async sign(id: string, ownerPkh: string, req: api.SignRedemptionRequest): Promise<api.RedemptionDto> {
    const body = api.signRedemptionRequest.parse(req);
    const row = await this.load(id);
    if (row.ownerPkh !== ownerPkh) throw new ForbiddenException("only the ticket owner can approve");
    if (row.status === "awaiting_owner" && row.expiresAt.getTime() <= this.now()) {
      await this.db.update(redemptionRequests).set({ status: "expired" }).where(eq(redemptionRequests.id, id));
      throw new GoneException("the request expired, ask the bartender to scan again");
    }
    const [signed] = await this.db
      .update(redemptionRequests)
      .set({ unsignedTx: body.unsignedTx, ownerWitness: body.ownerWitness, bodyHash: bodyHashOf(body.unsignedTx), status: "pending" })
      .where(and(eq(redemptionRequests.id, id), eq(redemptionRequests.status, "awaiting_owner")))
      .returning();
    if (!signed) throw new ConflictException(`request is ${row.status}`);
    return toDto(signed);
  }

  async pendingForStaff(policy: string, staffPkh: string): Promise<api.RedemptionDto[]> {
    await this.expireOld();
    const rows = await this.db
      .select()
      .from(redemptionRequests)
      .where(
        and(
          eq(redemptionRequests.eventPolicy, policy),
          eq(redemptionRequests.staffPkh, staffPkh),
          inArray(redemptionRequests.status, ["awaiting_owner", "pending"]),
          gt(redemptionRequests.expiresAt, new Date(this.now())),
        ),
      );
    return rows.map(toDto);
  }

  private async load(id: string): Promise<Row> {
    const [row] = await this.db.select().from(redemptionRequests).where(eq(redemptionRequests.id, id));
    if (!row) throw new NotFoundException("redemption request not found");
    return row;
  }

  async get(id: string, pkh: string): Promise<api.RedemptionDto> {
    await this.expireOld();
    const row = await this.load(id);
    if (row.ownerPkh !== pkh && row.staffPkh !== pkh) throw new ForbiddenException();
    return toDto(row);
  }

  /** Only the staff member who scanned it can take it, once the owner signed. */
  async take(id: string, staffPkh: string): Promise<api.RedemptionDto> {
    const row = await this.load(id);
    if (row.staffPkh !== staffPkh) throw new ForbiddenException("this request is addressed to another staff member");
    if (row.expiresAt.getTime() <= this.now() || row.status === "expired") {
      await this.db.update(redemptionRequests).set({ status: "expired" }).where(eq(redemptionRequests.id, id));
      throw new GoneException("the request expired, scan the guest's code again");
    }
    const [taken] = await this.db
      .update(redemptionRequests)
      .set({ status: "taken" })
      .where(and(eq(redemptionRequests.id, id), eq(redemptionRequests.status, "pending")))
      .returning();
    if (!taken) throw new ConflictException(`request is ${row.status}`);
    return toDto(taken);
  }

  /** The staff reports the submitted tx; the body it signed must be the one the owner signed. */
  async complete(id: string, staffPkh: string, req: api.CompleteRedemptionRequest): Promise<api.RedemptionDto> {
    const row = await this.load(id);
    if (row.staffPkh !== staffPkh) throw new ForbiddenException();
    if (row.status === "submitted" && row.txHash === req.txHash) return toDto(row); // idempotent
    if (row.status !== "taken") throw new ConflictException(`request is ${row.status}`);
    if (req.bodyHash !== row.bodyHash) throw new ConflictException("the transaction changed between signatures");
    const [done] = await this.db
      .update(redemptionRequests)
      .set({ status: "submitted", txHash: req.txHash })
      .where(and(eq(redemptionRequests.id, id), eq(redemptionRequests.status, "taken")))
      .returning();
    if (!done) throw new ConflictException("request changed concurrently");
    return toDto(done);
  }

  async cancel(id: string, ownerPkh: string): Promise<void> {
    const row = await this.load(id);
    if (row.ownerPkh !== ownerPkh) throw new ForbiddenException();
    if (row.status !== "awaiting_owner" && row.status !== "pending") throw new ConflictException(`request is ${row.status}`);
    await this.db.update(redemptionRequests).set({ status: "cancelled" }).where(eq(redemptionRequests.id, id));
  }
}

type EventParams = z.infer<typeof api.eventParams>;
type IdParams = z.infer<typeof api.redemptionParams>;
type TicketParams = z.infer<typeof api.ticketParams>;

@Controller()
@UseGuards(AuthGuard)
export class RedemptionsController {
  constructor(@Inject(RedemptionsService) private readonly svc: RedemptionsService) {}

  @Post("events/:policy/redemptions/scan")
  @HttpCode(201)
  scan(
    @CurrentUser() user: SessionUser,
    @ZParams(api.eventParams) p: EventParams,
    @ZBody(api.scanRedemptionRequest) body: api.ScanRedemptionRequest,
  ) {
    return this.svc.scan(p.policy, user.pkh, body);
  }

  @Get("events/:policy/tickets/:number/redemptions")
  openForTicket(@CurrentUser() user: SessionUser, @ZParams(api.ticketParams) p: TicketParams) {
    return this.svc.openForTicket(p.policy, p.number, user.pkh);
  }

  @Post("redemptions/:id/sign")
  @HttpCode(200)
  sign(
    @CurrentUser() user: SessionUser,
    @ZParams(api.redemptionParams) p: IdParams,
    @ZBody(api.signRedemptionRequest) body: api.SignRedemptionRequest,
  ) {
    return this.svc.sign(p.id, user.pkh, body);
  }

  @Get("events/:policy/redemptions")
  pending(@CurrentUser() user: SessionUser, @ZParams(api.eventParams) p: EventParams) {
    return this.svc.pendingForStaff(p.policy, user.pkh);
  }

  @Get("redemptions/:id")
  get(@CurrentUser() user: SessionUser, @ZParams(api.redemptionParams) p: IdParams) {
    return this.svc.get(p.id, user.pkh);
  }

  @Post("redemptions/:id/take")
  @HttpCode(200)
  take(@CurrentUser() user: SessionUser, @ZParams(api.redemptionParams) p: IdParams) {
    return this.svc.take(p.id, user.pkh);
  }

  @Post("redemptions/:id/complete")
  @HttpCode(200)
  complete(
    @CurrentUser() user: SessionUser,
    @ZParams(api.redemptionParams) p: IdParams,
    @ZBody(api.completeRedemptionRequest) body: api.CompleteRedemptionRequest,
  ) {
    return this.svc.complete(p.id, user.pkh, body);
  }

  @Delete("redemptions/:id")
  @HttpCode(204)
  cancel(@CurrentUser() user: SessionUser, @ZParams(api.redemptionParams) p: IdParams) {
    return this.svc.cancel(p.id, user.pkh);
  }
}

