// Sign in with a Cardano wallet: nonce → signData → verify → session.
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { api } from "zanahoria-shared";
import { and, eq, gt, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { parseAddress } from "../common/address.js";
import type { AppConfig } from "../config.js";
import type { Db } from "../db/db.js";
import { authNonces, users } from "../db/schema.js";
import { CLOCK, type Clock, CONFIG, DB, SIGNATURE_VERIFIER } from "../tokens.js";
import type { SessionUser } from "./session.js";
import type { SignatureVerifier } from "./verifier.js";

type UserRow = typeof users.$inferSelect;

export const toUserDto = (u: UserRow): api.UserDto => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  walletAddress: u.walletAddress,
  walletPkh: u.walletPkh,
  loginType: u.loginType,
});

const utf8Hex = (s: string) => Buffer.from(s, "utf8").toString("hex");

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(SIGNATURE_VERIFIER) private readonly verifier: SignatureVerifier,
  ) {}

  private address(input: string) {
    const a = parseAddress(input);
    if (!a || !a.paymentKeyHash) throw new UnauthorizedException("unsupported wallet address");
    const wantMainnet = this.cfg.network === "mainnet";
    if ((a.networkId === 1) !== wantMainnet) {
      throw new UnauthorizedException(`wallet is on the wrong network, switch it to ${this.cfg.network}`);
    }
    return a;
  }

  async createNonce(req: api.NonceRequest): Promise<api.NonceResponse> {
    const addr = this.address(req.address);
    const nonce = randomBytes(18).toString("base64url");
    const expiresAt = new Date(this.now() + this.cfg.nonceTtlMs);
    const message = [
      `${this.cfg.appDomain} wants you to sign in to Carrot with your Cardano wallet.`,
      `Address: ${addr.bech32}`,
      `Nonce: ${nonce}`,
      `Expires: ${expiresAt.toISOString()}`,
    ].join("\n");
    await this.db.insert(authNonces).values({ nonce, walletAddress: addr.bech32, message, expiresAt });
    return { nonce, message, expiresAt: expiresAt.toISOString() };
  }

  /** Consumes the nonce atomically: of two concurrent verifies only one wins (EC-L4-02). */
  async verify(req: api.VerifyRequest & { loginType: "extension" | "social" }): Promise<{ user: UserRow; session: SessionUser }> {
    const addr = this.address(req.address);
    const claimed = await this.db
      .update(authNonces)
      .set({ used: true })
      .where(
        and(
          eq(authNonces.nonce, req.nonce),
          eq(authNonces.walletAddress, addr.bech32),
          eq(authNonces.used, false),
          gt(authNonces.expiresAt, new Date(this.now())),
        ),
      )
      .returning();
    const row = claimed[0];
    if (!row) throw new UnauthorizedException("nonce expired, already used or issued for another address");
    const ok = await this.verifier.verify(utf8Hex(row.message), { signature: req.signature, key: req.key }, addr.bech32);
    if (!ok) throw new UnauthorizedException("invalid signature");
    // The email (social sign-in) is whatever the browser sent: UTXOS gives the
    // client no token the backend could check. Stored as unverified display data,
    // it can't be looked up and doesn't block anyone else using the same email.
    const user = await this.upsertUser({
      walletAddress: addr.bech32,
      walletPkh: addr.paymentKeyHash!,
      loginType: req.loginType,
      email: req.email?.trim().toLowerCase() || null,
    });
    return { user, session: { id: user.id, pkh: user.walletPkh, address: user.walletAddress } };
  }

  async devLogin(req: api.DevLoginRequest): Promise<{ user: UserRow; session: SessionUser }> {
    if (!this.cfg.demo) throw new NotFoundException();
    const user = await this.upsertUser({
      walletAddress: `dev_${req.pkh}`,
      walletPkh: req.pkh,
      loginType: "dev",
      email: null,
      displayName: req.displayName ?? null,
    });
    return { user, session: { id: user.id, pkh: user.walletPkh, address: user.walletAddress } };
  }

  /**
   * The same wallet signing in again (by extension or social) reuses its user (EC-L4-03).
   * `email` is always stored unverified (EC-L4-20).
   */
  private async upsertUser(u: {
    walletAddress: string;
    walletPkh: string;
    loginType: UserRow["loginType"];
    email: string | null;
    displayName?: string | null;
  }): Promise<UserRow> {
    const [existing] = await this.db.select().from(users).where(eq(users.walletPkh, u.walletPkh));
    if (existing) {
      const [updated] = await this.db
        .update(users)
        .set({
          walletAddress: u.walletAddress,
          email: existing.email ?? u.email,
          displayName: existing.displayName ?? u.displayName ?? null,
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updated!;
    }
    const [created] = await this.db
      .insert(users)
      .values({
        walletAddress: u.walletAddress,
        walletPkh: u.walletPkh,
        loginType: u.loginType,
        email: u.email,
        displayName: u.displayName ?? null,
      })
      .returning();
    return created!;
  }

  async me(id: string): Promise<UserRow> {
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    if (!u) throw new ForbiddenException("user no longer exists");
    return u;
  }

  async updateMe(id: string, patch: api.UpdateMeRequest): Promise<UserRow> {
    const [u] = await this.db.update(users).set({ displayName: patch.displayName }).where(eq(users.id, id)).returning();
    if (!u) throw new ForbiddenException("user no longer exists");
    return u;
  }

  /** Housekeeping: drop nonces that can no longer be used. */
  async purgeNonces(): Promise<void> {
    await this.db.delete(authNonces).where(sql`${authNonces.expiresAt} < ${new Date(this.now())} OR ${authNonces.used}`);
  }
}
