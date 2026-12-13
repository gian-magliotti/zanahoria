// Event display data (DB) merged with the on-chain state (CarrotClient).
// The DB never decides anything a validator checks (EC-L4-17).
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { type api, type CarrotClient, type EventView, api as apiNs } from "zanahoria-shared";

const EVENT_IMAGE_MAX_BYTES = apiNs.EVENT_IMAGE_MAX_BYTES;

/** Real type of an image from its magic bytes. */
export function sniffImage(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/db.js";
import { eventImages, events, staffProfiles } from "../db/schema.js";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, DB } from "../tokens.js";
import { SharingTime } from "../chain/shared-reads.js";
import { EventsCache } from "./events-cache.js";

/** Column of `events` that points to an uploaded picture; `v` busts the browser cache. */
export const imageColumn = (kind: api.EventImageKind, policy: string, v: number, basePath: string) =>
  kind === "cover"
    ? { imageUrl: `${basePath}/events/${policy}/image?v=${v}` }
    : { ticketImageUrl: `${basePath}/events/${policy}/ticket-image?v=${v}` };

type EventRow = typeof events.$inferSelect;
type ProfileRow = typeof staffProfiles.$inferSelect;

@Injectable()
export class EventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(CONFIG) cfg: AppConfig,
    @Inject(CLOCK) now: Clock,
    @Inject(SharingTime) sharing: SharingTime,
  ) {
    const read = () => this.chain.listEvents();
    // The mock chain answers at once: nothing to remember.
    this.cache = cfg.chain === "real" ? new EventsCache(read, now, sharing.ms) : new EventsCache(read, now, () => 0, 0, 0);
  }

  private readonly cache: EventsCache;

  /** Every event on chain, maybe a moment old. */
  views = () => this.cache.list();

  /** One event as it was a moment ago: its page asks again and again. */
  private async recently(policy: string): Promise<EventView | null> {
    return (await this.cache.current()).find((e) => e.eventPolicy === policy) ?? null;
  }

  /** One event as it is now. Reading it also updates the list. */
  private async onChain(policy: string): Promise<EventView | null> {
    return (await this.cache.refresh()).find((e) => e.eventPolicy === policy) ?? null;
  }

  toDto(row: EventRow | null, view: EventView | null, profiles: ProfileRow[]): api.EventDto {
    const policy = row?.eventPolicy ?? view!.eventPolicy;
    const profile = (pkh: string) => profiles.find((p) => p.staffPkh === pkh);
    return {
      eventPolicy: policy,
      name: row?.name ?? `Event ${policy.slice(0, 8)}`,
      description: row?.description ?? null,
      location: row?.location ?? null,
      imageUrl: row?.imageUrl ?? null,
      ticketImageUrl: row?.ticketImageUrl ?? null,
      organizerPkh: view?.organizer ?? row!.organizerPkh,
      onChain: view !== null,
      status: view?.status ?? null,
      ticketPrice: view ? view.ticketPrice.toString() : null,
      maxTickets: view?.maxTickets ?? null,
      soldCount: view?.soldCount ?? null,
      remainingCount: view?.remainingCount ?? null,
      vouchersPerTicket: view?.vouchersPerTicket ?? null,
      vouchers: view?.vouchers ?? [],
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
      this.cache.list(),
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
      this.recently(policy),
      this.db.select().from(events).where(eq(events.eventPolicy, policy)),
      this.db.select().from(staffProfiles).where(eq(staffProfiles.eventPolicy, policy)),
    ]);
    if (!view && !row) throw new NotFoundException("event not found");
    return this.toDto(row ?? null, view, profiles);
  }

  /** Registered after the creation tx is confirmed; checked against the chain (EC-L4-04). */
  async register(organizerPkh: string, req: api.RegisterEventRequest): Promise<api.EventDto> {
    const view = await this.onChain(req.eventPolicy);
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

  /** The organizer's pictures (cover or ticket); checked by its first bytes, not by what the client says. */
  async putImage(organizerPkh: string, policy: string, req: api.UploadEventImageRequest, basePath: string): Promise<api.EventDto> {
    const view = await this.onChain(policy);
    if (!view) throw new NotFoundException("event not found");
    if (view.organizer !== organizerPkh) throw new ForbiddenException("only the organizer can change the event photo");
    const [row] = await this.db.select().from(events).where(eq(events.eventPolicy, policy));
    if (!row) throw new UnprocessableEntityException("register the event metadata first");
    const bytes = Buffer.from(req.data, "base64");
    if (bytes.length > EVENT_IMAGE_MAX_BYTES) throw new BadRequestException("The photo is too big (1 MB max).");
    if (sniffImage(bytes) !== req.contentType) throw new BadRequestException("That file isn't a JPEG, PNG or WebP photo.");
    const now = new Date();
    await this.db
      .insert(eventImages)
      .values({ eventPolicy: policy, kind: req.kind, contentType: req.contentType, data: req.data, updatedAt: now })
      .onConflictDoUpdate({
        target: [eventImages.eventPolicy, eventImages.kind],
        set: { contentType: req.contentType, data: req.data, updatedAt: now },
      });
    await this.db
      .update(events)
      .set(imageColumn(req.kind, policy, now.getTime(), basePath))
      .where(eq(events.eventPolicy, policy));
    return this.get(policy);
  }

  async image(policy: string, kind: api.EventImageKind): Promise<{ contentType: string; bytes: Buffer }> {
    const [img] = await this.db.select().from(eventImages).where(and(eq(eventImages.eventPolicy, policy), eq(eventImages.kind, kind)));
    if (!img) throw new NotFoundException("this event has no photo");
    return { contentType: img.contentType, bytes: Buffer.from(img.data, "base64") };
  }

  async putStaffProfile(organizerPkh: string, policy: string, staffPkh: string, req: api.PutStaffProfileRequest) {
    const view = await this.onChain(policy);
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
    const ev = await this.recently(policy);
    if (!ev) throw new NotFoundException("event not found");
    const member = ev.staff.find((s) => s.pkh === pkh);
    if (!member) throw new ForbiddenException("you are not staff of this event");
    const [profile] = await this.db
      .select()
      .from(staffProfiles)
      .where(and(eq(staffProfiles.eventPolicy, policy), eq(staffProfiles.staffPkh, pkh)));
    return {
      eventPolicy: policy,
      pkh,
      active: member.active,
      bp: member.payment.bp,
      eventDate: ev.eventDate,
      distributionDate: ev.distributionDate,
      status: ev.status,
      soldCount: ev.soldCount,
      maxTickets: ev.maxTickets,
      expectedShare: (member.active ? (ev.ticketPrice * BigInt(ev.soldCount) * BigInt(member.payment.bp)) / 10_000n : 0n).toString(),
      displayName: profile?.displayName ?? null,
      role: profile?.role ?? null,
    };
  }

  /** Events where `pkh` is the organizer or a staff member. */
  async mine(pkh: string): Promise<{ organizing: api.EventDto[]; staffing: api.EventDto[] }> {
    const all = await this.list();
    return {
      organizing: all.filter((e) => e.organizerPkh === pkh),
      staffing: all.filter((e) => e.staff.some((s) => s.pkh === pkh && s.active)),
    };
  }
}
