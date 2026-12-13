// Session = HS256 JWT in an httpOnly cookie (7 days). Claims: user id + PKH.
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { jwtVerify, SignJWT } from "jose";
import type { AppConfig } from "../config.js";
import { CONFIG } from "../tokens.js";

export const SESSION_COOKIE = "carrot_session";

export interface SessionUser {
  id: string;
  pkh: string;
  address: string;
}

export async function signSession(user: SessionUser, cfg: AppConfig): Promise<string> {
  return new SignJWT({ pkh: user.pkh, addr: user.address })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + cfg.sessionTtlMs) / 1000))
    .sign(cfg.jwtSecret);
}

export async function readSession(token: string, cfg: AppConfig): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, cfg.jwtSecret, { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.pkh !== "string" || typeof payload.addr !== "string") return null;
    return { id: payload.sub, pkh: payload.pkh, address: payload.addr };
  } catch {
    return null;
  }
}

export async function sessionOf(req: Request, cfg: AppConfig): Promise<SessionUser | null> {
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  return token ? readSession(token, cfg) : null;
}

type AuthedRequest = Request & { user?: SessionUser };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly cfg: AppConfig) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const user = await sessionOf(req, this.cfg);
    if (!user) throw new UnauthorizedException("sign in first");
    req.user = user;
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): SessionUser => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new UnauthorizedException("sign in first");
  return user;
});
