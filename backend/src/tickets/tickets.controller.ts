// "My tickets": current tickets from the chain + history from the index.
import { Controller, Get, Inject, Injectable, UseGuards } from "@nestjs/common";
import type { api, CarrotClient, EventStatus, TicketView } from "zanahoria-shared";
import { desc, eq } from "drizzle-orm";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { NoInput } from "../common/zod.js";
import type { Db } from "../db/db.js";
import { events, tickets } from "../db/schema.js";
import { CARROT_CLIENT, DB } from "../tokens.js";
import { IndexerService } from "./indexer.service.js";

@Injectable()
export class TicketsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(IndexerService) private readonly indexer: IndexerService,
  ) {}

  private names = async () => new Map((await this.db.select().from(events)).map((e) => [e.eventPolicy, e.name]));

  /** L3's TicketView + the event status → what the portal needs to decide actions. */
  static toDto(t: TicketView, eventName: string | null, eventStatus: EventStatus): api.TicketDto {
    return {
      eventPolicy: t.eventPolicy,
      eventName,
      number: t.number,
      owner: t.owner,
      location: t.withdrawn ? "wallet" : "contract",
      listed: t.listed === null ? null : t.listed.toString(),
      originalPrice: t.originalPrice.toString(),
      maxPrice: t.maxPrice.toString(),
      vouchers: t.vouchersRemaining,
      resaleClose: t.resaleClose,
      withdrawFrom: t.withdrawFrom,
      eventStatus,
      // claimRefund also withdraws the ticket, so an unwithdrawn ticket of a cancelled event still has its escrow.
      refundable: eventStatus === "Cancelled" && !t.withdrawn,
      suspicious: t.suspicious,
    };
  }

  async mine(pkh: string): Promise<api.MyTicketsDto> {
    await this.indexer.tick(); // cheap catch-up so the history reflects the last action
    const [current, rows, names, evs] = await Promise.all([
      this.chain.getTicketsByOwner(pkh),
      this.db.select().from(tickets).where(eq(tickets.ownerPkh, pkh)).orderBy(desc(tickets.slot)),
      this.names(),
      this.chain.listEvents(),
    ]);
    const statusOf = new Map(evs.map((e) => [e.eventPolicy, e.status]));
    // Latest status per ticket for this owner.
    const seen = new Set<string>();
    const history: api.HistoryEntryDto[] = [];
    for (const r of rows) {
      const k = `${r.eventPolicy}#${r.ticketNumber}`;
      if (seen.has(k)) continue;
      seen.add(k);
      history.push({
        eventPolicy: r.eventPolicy,
        eventName: names.get(r.eventPolicy) ?? null,
        number: r.ticketNumber,
        status: r.status,
        txHash: r.txHash,
        updatedAt: r.updatedAt.toISOString(),
      });
    }
    return {
      current: current.map((t) => TicketsService.toDto(t, names.get(t.eventPolicy) ?? null, statusOf.get(t.eventPolicy) ?? "OnSale")),
      history,
    };
  }
}

@Controller("me/tickets")
export class TicketsController {
  constructor(@Inject(TicketsService) private readonly svc: TicketsService) {}

  @Get()
  @UseGuards(AuthGuard)
  @NoInput()
  mine(@CurrentUser() user: SessionUser) {
    return this.svc.mine(user.pkh);
  }
}
