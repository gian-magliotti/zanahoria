// Adding staff without key hashes (organizer UX): find a Carrot user by a
// verified email, or share an invite link. The wallet a staff row gets is always
// the one the person signed in with; the organizer never types it. An unverified
// email (what the browser sent at social sign-in) is never used to find anyone:
// anyone can claim any email there (EC-L4-20).
import {
  ConflictException,
  Controller,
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
import { randomBytes } from "node:crypto";
import { and, eq, isNull, or } from "drizzle-orm";
import { api } from "zanahoria-shared";
import type { z } from "zod";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { ZBody, ZParams } from "../common/zod.js";
import type { Db } from "../db/db.js";
import { staffInvites, users } from "../db/schema.js";
import { CLOCK, type Clock, DB } from "../tokens.js";

export const INVITE_TTL_MS = 7 * 24 * 3_600_000;

type Invite = typeof staffInvites.$inferSelect;

@Injectable()
export class PeopleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async lookup(email: string): Promise<api.LookupUserDto> {
    const [u] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.email, email), eq(users.emailVerified, true)));
    if (!u?.email) {
      throw new NotFoundException("No Carrot account has verified that email. Send them an invite link instead.");
    }
    return { walletPkh: u.walletPkh, displayName: u.displayName, email: u.email };
  }

  private status(i: Invite): api.InviteStatus {
    if (i.acceptedPkh) return "accepted";
    return i.expiresAt.getTime() <= this.now() ? "expired" : "pending";
  }

  private async get(token: string): Promise<Invite> {
    const [i] = await this.db.select().from(staffInvites).where(eq(staffInvites.token, token));
    if (!i) throw new NotFoundException("This invite link doesn't exist. Ask the organizer for a new one.");
    return i;
  }

  private async nameOf(pkh: string): Promise<string | null> {
    const [u] = await this.db
      .select({ n: users.displayName, e: users.email, v: users.emailVerified })
      .from(users)
      .where(eq(users.walletPkh, pkh));
    return u?.n ?? (u?.v ? u.e : null) ?? null;
  }

  async create(creatorPkh: string, role?: string): Promise<api.InviteDto> {
    const token = randomBytes(18).toString("base64url");
    const [i] = await this.db
      .insert(staffInvites)
      .values({ token, createdByPkh: creatorPkh, role: role || null, expiresAt: new Date(this.now() + INVITE_TTL_MS) })
      .returning();
    return this.view(i!);
  }

  async view(i: Invite): Promise<api.InviteDto> {
    return {
      token: i.token,
      role: i.role,
      inviterName: await this.nameOf(i.createdByPkh),
      inviterPkh: i.createdByPkh,
      status: this.status(i),
      expiresAt: i.expiresAt.toISOString(),
    };
  }

  async publicView(token: string) {
    return this.view(await this.get(token));
  }

  async payoutAddress(pkh: string): Promise<api.PayoutAddressDto> {
    const [user] = await this.db.select({ address: users.walletAddress }).from(users).where(eq(users.walletPkh, pkh));
    return { address: user?.address ?? null };
  }

  async accept(token: string, pkh: string): Promise<api.InviteDto> {
    const i = await this.get(token);
    if (i.createdByPkh === pkh) throw new UnprocessableEntityException("You created this invite. Send the link to the person you want on your staff.");
    if (i.acceptedPkh === pkh) return this.view(i);
    if (i.acceptedPkh) throw new ConflictException("This invite was already accepted by someone else. Ask the organizer for a new one.");
    if (this.status(i) === "expired") throw new GoneException("This invite expired. Ask the organizer for a new one.");
    const [done] = await this.db
      .update(staffInvites)
      .set({ acceptedPkh: pkh, acceptedAt: new Date(this.now()) })
      .where(and(eq(staffInvites.token, token), or(isNull(staffInvites.acceptedPkh), eq(staffInvites.acceptedPkh, pkh))))
      .returning();
    if (!done) throw new ConflictException("This invite was already accepted by someone else. Ask the organizer for a new one.");
    return this.view(done);
  }

  async result(token: string, requesterPkh: string): Promise<api.InviteResultDto> {
    const i = await this.get(token);
    if (i.createdByPkh !== requesterPkh) throw new ForbiddenException("Only the organizer who created this invite can see who accepted it.");
    return {
      status: this.status(i),
      walletPkh: i.acceptedPkh,
      displayName: i.acceptedPkh ? await this.nameOf(i.acceptedPkh) : null,
    };
  }
}

@Controller()
export class PeopleController {
  constructor(@Inject(PeopleService) private readonly people: PeopleService) {}

  // POST (not GET) so the email never ends up in URLs or access logs.
  @Post("users/lookup")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  lookup(@ZBody(api.lookupUserRequest) body: z.output<typeof api.lookupUserRequest>) {
    return this.people.lookup(body.email);
  }

  /** Payments go to this address: the contracts only know the key hash, and wallets may not show what arrives without the rest. */
  @Get("users/:pkh/address")
  @UseGuards(AuthGuard)
  address(@ZParams(api.walletParams) p: { pkh: string }): Promise<api.PayoutAddressDto> {
    return this.people.payoutAddress(p.pkh);
  }

  @Post("invites")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  create(@ZBody(api.createInviteRequest) body: api.CreateInviteRequest, @CurrentUser() user: SessionUser) {
    return this.people.create(user.pkh, body.role);
  }

  @Get("invites/:token")
  view(@ZParams(api.inviteParams) p: { token: string }) {
    return this.people.publicView(p.token);
  }

  @Post("invites/:token/accept")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  accept(@ZParams(api.inviteParams) p: { token: string }, @ZBody(api.empty) _b: object, @CurrentUser() user: SessionUser) {
    return this.people.accept(p.token, user.pkh);
  }

  @Get("invites/:token/result")
  @UseGuards(AuthGuard)
  result(@ZParams(api.inviteParams) p: { token: string }, @CurrentUser() user: SessionUser) {
    return this.people.result(p.token, user.pkh);
  }
}

