// Door check-ins (L4.6): the staff app scans the owner's QR; the first scan of a
// ticket wins (PK on check_ins), every later one answers 409 "already used".
import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Injectable,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { api, type CarrotClient } from "zanahoria-shared";
import { and, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { ZBody, ZParams } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import type { Db } from "../db/db.js";
import { checkIns } from "../db/schema.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, DB, RECENT_CHAIN } from "../tokens.js";
import { TicketCodes } from "./ticket-code.js";

const toDto = (r: typeof checkIns.$inferSelect): api.CheckInDto => ({
  eventPolicy: r.eventPolicy,
  ticketNumber: r.ticketNumber,
  staffPkh: r.staffPkh,
  checkedInAt: r.checkedInAt.toISOString(),
});

type Outcome = { ok: true; row: api.CheckInDto } | { ok: false; status: 400 | 409; reason: string };

@Injectable()
export class CheckInsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(RECENT_CHAIN) private readonly recent: CarrotClient,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(TicketCodes) private readonly codes: TicketCodes,
  ) {}

  /** Only active staff of the event may scan (on-chain check, EC-L4-06). */
  async assertActiveStaff(policy: string, pkh: string) {
    const ev = await this.chain.getEvent(policy);
    const member = ev?.staff.find((s) => s.pkh === pkh);
    if (!ev || !member || !member.active) throw new ForbiddenException("only active staff of this event can scan tickets");
  }

  /** The owner of a ticket can see whether it already got in (nobody else). */
  async statusForOwner(policy: string, number: number, pkh: string): Promise<api.CheckInStatusDto> {
    // Their phone asks every few seconds while the code is on screen.
    const ticket = await this.recent.getTicket(policy, number);
    if (!ticket || ticket.owner !== pkh) throw new ForbiddenException("only the ticket owner can see this");
    const [row] = await this.db
      .select()
      .from(checkIns)
      .where(and(eq(checkIns.eventPolicy, policy), eq(checkIns.ticketNumber, number)));
    return { checkedIn: !!row, checkedInAt: row ? row.checkedInAt.toISOString() : null };
  }

  async assertStaffOrOrganizer(policy: string, pkh: string) {
    const ev = await this.recent.getEvent(policy);
    if (!ev || (ev.organizer !== pkh && !ev.staff.some((s) => s.pkh === pkh))) {
      throw new ForbiddenException("only the organizer and staff can see check-ins");
    }
  }

  private async attempt(policy: string, staffPkh: string, qr: string, at: number): Promise<Outcome> {
    const check = await this.codes.verify(qr, at);
    if (!check.valid) return { ok: false, status: 400, reason: check.reason };
    if (check.eventPolicy !== policy) return { ok: false, status: 400, reason: "ticket of another event" };
    const inserted = await this.db
      .insert(checkIns)
      .values({ eventPolicy: policy, ticketNumber: check.number, staffPkh, checkedInAt: new Date(at) })
      .onConflictDoNothing()
      .returning();
    if (inserted.length === 0) return { ok: false, status: 409, reason: "already used" };
    return { ok: true, row: toDto(inserted[0]!) };
  }

  async checkIn(policy: string, staffPkh: string, qr: string): Promise<api.CheckInDto> {
    await this.assertActiveStaff(policy, staffPkh);
    const r = await this.attempt(policy, staffPkh, qr, this.now());
    if (r.ok) return r.row;
    if (r.status === 409) throw new ConflictException(r.reason);
    throw new BadRequestException(r.reason);
  }

  /** Offline queue sync: each item is checked at the time it was scanned. */
  async batch(policy: string, staffPkh: string, req: api.CheckInBatchRequest): Promise<api.CheckInBatchResult> {
    await this.assertActiveStaff(policy, staffPkh);
    const result: api.CheckInBatchResult = { accepted: [], conflicts: [] };
    for (const [index, item] of req.items.entries()) {
      if (item.scannedAt > this.now() + this.cfg.qrSkewMs) {
        result.conflicts.push({ index, reason: "scanned in the future" });
        continue;
      }
      const r = await this.attempt(policy, staffPkh, item.qr, item.scannedAt);
      if (r.ok) result.accepted.push(r.row);
      else result.conflicts.push({ index, reason: r.reason });
    }
    return result;
  }

  /** Only the ones on sale: who went to an event is nobody else's business. */
  async usedOnSale(policy: string, now = false): Promise<number[]> {
    const rows = await this.db.select({ number: checkIns.ticketNumber }).from(checkIns).where(eq(checkIns.eventPolicy, policy));
    if (rows.length === 0) return [];
    const used = new Set(rows.map((r) => r.number));
    return (await (now ? this.chain : this.recent).getListedTickets(policy)).map((t) => t.number).filter((n) => used.has(n));
  }

  async list(policy: string): Promise<api.CheckInDto[]> {
    const rows = await this.db.select().from(checkIns).where(eq(checkIns.eventPolicy, policy)).orderBy(desc(checkIns.checkedInAt));
    return rows.map(toDto);
  }
}

type EventParams = z.infer<typeof api.eventParams>;

@Controller("events/:policy/check-ins")
@UseGuards(AuthGuard)
export class CheckInsController {
  constructor(
    @Inject(CheckInsService) private readonly svc: CheckInsService,
    @Inject(TicketCodes) private readonly codes: TicketCodes,
  ) {}

  @Post()
  @HttpCode(201)
  checkIn(
    @CurrentUser() user: SessionUser,
    @ZParams(api.eventParams) p: EventParams,
    @ZBody(api.checkInRequest) body: api.CheckInRequest,
  ) {
    return this.svc.checkIn(p.policy, user.pkh, body.qr);
  }

  @Post("batch")
  @HttpCode(200)
  batch(
    @CurrentUser() user: SessionUser,
    @ZParams(api.eventParams) p: EventParams,
    @ZBody(api.checkInBatchRequest) body: api.CheckInBatchRequest,
  ) {
    return this.svc.batch(p.policy, user.pkh, body);
  }

  @Get(":number")
  status(@CurrentUser() user: SessionUser, @ZParams(api.ticketParams) p: z.infer<typeof api.ticketParams>) {
    return this.svc.statusForOwner(p.policy, p.number, user.pkh);
  }

  /** The code the guest shows, renewed by their phone while it is on screen. */
  @Get(":number/code")
  @Header("cache-control", "no-store")
  code(@CurrentUser() user: SessionUser, @ZParams(api.ticketParams) p: z.infer<typeof api.ticketParams>): api.TicketCodeDto {
    return { qr: this.codes.issue(p.policy, p.number, user.pkh) };
  }

  @Get()
  async list(@CurrentUser() user: SessionUser, @ZParams(api.eventParams) p: EventParams) {
    await this.svc.assertStaffOrOrganizer(p.policy, user.pkh);
    return this.svc.list(p.policy);
  }
}

/** Public, like the resale market. */
@Controller("events/:policy/used-tickets")
export class UsedTicketsController {
  constructor(@Inject(CheckInsService) private readonly svc: CheckInsService) {}

  @Get()
  async used(@ZParams(api.eventParams) p: EventParams, @Query("now") now?: string): Promise<api.UsedTicketsDto> {
    // `now`: someone is about to pay, so an answer of some seconds ago isn't enough.
    return { numbers: await this.svc.usedOnSale(p.policy, now === "1") };
  }
}
