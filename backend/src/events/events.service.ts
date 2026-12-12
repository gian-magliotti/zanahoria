// Event display data (DB) merged with the on-chain state (CarrotClient).
// The DB never decides anything a validator checks (EC-L4-17).
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { api, CarrotClient, EventView } from "zanahoria-shared";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/db.js";
import { events, staffProfiles } from "../db/schema.js";
import { CARROT_CLIENT, DB } from "../tokens.js";

type EventRow = typeof events.$inferSelect;
type ProfileRow = typeof staffProfiles.$inferSelect;

@Injectable()
export class EventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
  ) {}

  toDto(row: EventRow | null, view: EventView | null, profiles: ProfileRow[]): api.EventDto {
    const policy = row?.eventPolicy ?? view!.eventPolicy;
    const profile = (pkh: string) => profiles.find((p) => p.staffPkh === pkh);
    return {
      eventPolicy: policy,
      name: row?.name ?? `Event ${policy.slice(0, 8)}`,
      description: row?.description ?? null,
      location: row?.location ?? null,
      imageUrl: row?.imageUrl ?? null,
      organizerPkh: view?.organizer ?? row!.organizerPkh,
      onChain: view !== null,
      status: view?.status ?? null,
      ticketPrice: view ? view.ticketPrice.toString() : null,
      maxTickets: view?.maxTickets ?? null,
      soldCount: view?.soldCount ?? null,
      vouchersPerTicket: view?.vouchersPerTicket ?? null,
      resaleFee: view?.resaleFee ?? null,
      maxResaleSurcharge: view?.maxResaleSurcharge ?? null,
      eventDate: view?.eventDate ?? null,
      distributionDate: view?.distributionDate ?? null,
      ticketSales: view ? (view.ticketPrice * BigInt(view.soldCount)).toString() : null,
      staff: (view?.staff ?? []).map((s) => ({
        pkh: s.pkh,
        bp: s.payment.bp,
        active: s.active,
        displayName: profile(s.pkh)?.displayName ?? null,
        role: profile(s.pkh)?.role ?? null,
      })),
    };
  }

  /** Every on-chain event, with metadata when the organizer registered it. */
  async list(): Promise<api.EventDto[]> {
    const [views, rows, profiles] = await Promise.all([
      this.chain.listEvents(),
      this.db.select().from(events),
      this.db.select().from(staffProfiles),
    ]);
    return views
      .map((v) =>
        this.toDto(
          rows.find((r) => r.eventPolicy === v.eventPolicy) ?? null,
          v,
          profiles.filter((p) => p.eventPolicy === v.eventPolicy),
        ),
      )
      .sort((a, b) => (a.eventDate ?? 0) - (b.eventDate ?? 0));
  }

  async get(policy: string): Promise<api.EventDto> {
    const [view, [row], profiles] = await Promise.all([
      this.chain.getEvent(policy),
      this.db.select().from(events).where(eq(events.eventPolicy, policy)),
      this.db.select().from(staffProfiles).where(eq(staffProfiles.eventPolicy, policy)),
    ]);
    if (!view && !row) throw new NotFoundException("event not found");
    return this.toDto(row ?? null, view, profiles);
  }

  /** Registered after the creation tx is confirmed; checked against the chain (EC-L4-04). */
  async register(organizerPkh: string, req: api.RegisterEventRequest): Promise<api.EventDto> {
    const view = await this.chain.getEvent(req.eventPolicy);
    if (!view) throw new UnprocessableEntityException("the event does not exist on-chain (yet)");
    if (view.organizer !== organizerPkh) throw new ForbiddenException("only the on-chain organizer can register this event");
    const inserted = await this.db
      .insert(events)
      .values({
        eventPolicy: req.eventPolicy,
        name: req.name,
        description: req.description ?? null,
        location: req.location ?? null,
        imageUrl: req.imageUrl ?? null,
        organizerPkh,
        createdTxHash: req.createdTxHash ?? null,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted.length === 0) throw new ConflictException("event already registered");
    return this.toDto(inserted[0]!, view, []);
  }

  async putStaffProfile(organizerPkh: string, policy: string, staffPkh: string, req: api.PutStaffProfileRequest) {
    const view = await this.chain.getEvent(policy);
    if (!view) throw new NotFoundException("event not found");
    if (view.organizer !== organizerPkh) throw new ForbiddenException("only the organizer can edit the staff");
    if (!view.staff.some((s) => s.pkh === staffPkh)) {
      throw new UnprocessableEntityException("that key hash is not in the on-chain staff (EC-L4-05)");
    }
    const [row] = await this.db.select().from(events).where(eq(events.eventPolicy, policy));
    if (!row) throw new UnprocessableEntityException("register the event metadata first");
    await this.db
      .insert(staffProfiles)
      .values({ eventPolicy: policy, staffPkh, displayName: req.displayName, role: req.role })
      .onConflictDoUpdate({
        target: [staffProfiles.eventPolicy, staffProfiles.staffPkh],
        set: { displayName: req.displayName, role: req.role },
      });
    return this.get(policy);
  }

  async staffView(policy: string, pkh: string): Promise<api.StaffViewDto> {
    const [view, ev] = await Promise.all([this.chain.getStaffView(policy, pkh), this.chain.getEvent(policy)]);
    if (!view || !ev) throw new NotFoundException("you are not staff of this event");
    const [profile] = await this.db
      .select()
      .from(staffProfiles)
      .where(and(eq(staffProfiles.eventPolicy, policy), eq(staffProfiles.staffPkh, pkh)));
    return {
      eventPolicy: view.eventPolicy,
      pkh: view.pkh,
      active: view.active,
      bp: view.payment.bp,
      eventDate: view.eventDate,
      distributionDate: view.distributionDate,
      status: view.status,
      soldCount: view.soldCount,
      maxTickets: ev.maxTickets,
      expectedShare: view.estimatedPayout.toString(),
      displayName: profile?.displayName ?? null,
      role: profile?.role ?? null,
    };
  }

  /** Events where `pkh` is the organizer or a staff member. */
  async mine(pkh: string): Promise<{ organizing: api.EventDto[]; staffing: api.EventDto[] }> {
    const all = await this.list();
    return {
      organizing: all.filter((e) => e.organizerPkh === pkh),
      staffing: all.filter((e) => e.staff.some((s) => s.pkh === pkh)),
    };
  }
}
