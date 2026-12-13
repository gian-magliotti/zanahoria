// "My tickets": current tickets from the chain + history from the index.
import { Controller, Get, Inject, Injectable, UseGuards } from "@nestjs/common";
import type { api, CarrotClient, EventStatus, TicketView } from "zanahoria-shared";
import { asc, eq } from "drizzle-orm";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import type { WalletActivity } from "../chain/wallet-activity.js";
import type { TicketEventStatus } from "../chain/ticket-events.js";
import { NoInput } from "../common/zod.js";
import type { Db } from "../db/db.js";
import { events, tickets } from "../db/schema.js";
import { CARROT_CLIENT, DB, WALLET_ACTIVITY } from "../tokens.js";
import { EventsService } from "../events/events.service.js";
import { IndexerService } from "./indexer.service.js";

@Injectable()
export class TicketsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(IndexerService) private readonly indexer: IndexerService,
    @Inject(EventsService) private readonly onChain: EventsService,
  ) {}

  metadata = async () =>
    new Map(
      (
        await this.db
          .select({ policy: events.eventPolicy, name: events.name, ticketImageUrl: events.ticketImageUrl, imageUrl: events.imageUrl })
          .from(events)
      ).map((e) => [e.policy, e]),
    );

  /** L3's TicketView + the event status → what the portal needs to decide actions. */
  static toDto(t: TicketView, event: { name: string; ticketImageUrl: string | null } | undefined, eventStatus: EventStatus): api.TicketDto {
    return {
      eventPolicy: t.eventPolicy,
      eventName: event?.name ?? null,
      ticketImageUrl: event?.ticketImageUrl ?? null,
      number: t.number,
      owner: t.owner,
      location: t.withdrawn ? "wallet" : "contract",
      listed: t.listed === null ? null : t.listed.toString(),
      originalPrice: t.originalPrice.toString(),
      maxPrice: t.maxPrice.toString(),
      vouchers: t.vouchersRemaining,
      voucherTypes: t.vouchers,
      resaleClose: t.resaleClose,
      withdrawFrom: t.withdrawFrom,
      eventStatus,
      // claimRefund also withdraws the ticket, so an unwithdrawn ticket of a cancelled event still has its escrow.
      refundable: eventStatus === "Cancelled" && !t.withdrawn,
      suspicious: t.suspicious,
    };
  }

  async mine(pkh: string): Promise<api.MyTicketsDto> {
    const caughtUp = this.indexer.catchUp(); // so the history reflects the last action
    const [current, rows, meta, evs] = await Promise.all([
      this.chain.getTicketsByOwner(pkh),
      caughtUp.then(() => this.db.select().from(tickets).where(eq(tickets.ownerPkh, pkh)).orderBy(asc(tickets.slot))),
      this.metadata(),
      this.onChain.views(),
    ]);
    const statusOf = new Map(evs.map((e) => [e.eventPolicy, e.status]));
    // Every move, newest first. "locked" is a purchase unless the owner had just listed it.
    const last = new Map<string, TicketEventStatus>();
    const history: api.HistoryEntryDto[] = [];
    for (const r of rows) {
      const k = `${r.eventPolicy}#${r.ticketNumber}`;
      const event = meta.get(r.eventPolicy);
      history.unshift({
        eventPolicy: r.eventPolicy,
        eventName: event?.name ?? null,
        ticketImageUrl: event?.ticketImageUrl ?? null,
        number: r.ticketNumber,
        action: r.status === "locked" ? (last.get(k) === "listed" ? "unlisted" : "bought") : r.status === "retired" ? "withdrawn" : r.status,
        txHash: r.txHash,
        updatedAt: r.updatedAt.toISOString(),
      });
      last.set(k, r.status);
    }
    return {
      current: current.map((t) => TicketsService.toDto(t, meta.get(t.eventPolicy), statusOf.get(t.eventPolicy) ?? "OnSale")),
      history,
    };
  }
}

/** Everything the signed-in wallet did, newest first. */
@Controller("me/transactions")
export class TransactionsController {
  constructor(
    @Inject(WALLET_ACTIVITY) private readonly activity: WalletActivity | null,
    @Inject(TicketsService) private readonly tickets: TicketsService,
  ) {}

  @Get()
  @UseGuards(AuthGuard)
  @NoInput()
  async mine(@CurrentUser() user: SessionUser): Promise<api.TransactionDto[]> {
    if (!this.activity) {
      // The mock chain only keeps what happened to the tickets.
      const { history } = await this.tickets.mine(user.pkh);
      return history.map((h) => ({
        txHash: h.txHash,
        kind: h.action,
        eventPolicy: h.eventPolicy,
        eventName: h.eventName,
        imageUrl: h.ticketImageUrl,
        tickets: [h.number],
        net: null,
        at: h.updatedAt,
      }));
    }
    const [moves, events] = await Promise.all([this.activity.of(user.address), this.tickets.metadata()]);
    return moves.map((m) => {
      const event = m.eventPolicy ? events.get(m.eventPolicy) : undefined;
      return {
        txHash: m.txHash,
        kind: m.kind,
        eventPolicy: m.eventPolicy,
        eventName: event?.name ?? null,
        imageUrl: event?.ticketImageUrl ?? event?.imageUrl ?? null,
        tickets: m.tickets,
        net: m.net.toString(),
        at: new Date(m.at).toISOString(),
      };
    });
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
