import { Controller, Get, HttpCode, Inject, Patch, Post, Req, Res, UseGuards } from "@nestjs/common";
import { api } from "zanahoria-shared";
import type { Request, Response } from "express";
import { NoInput, ZBody } from "../common/zod.js";
import type { AppConfig } from "../config.js";
import { CONFIG } from "../tokens.js";
import { AuthService, toUserDto } from "./auth.service.js";
import { AuthGuard, CurrentUser, SESSION_COOKIE, sessionOf, type SessionUser, signSession } from "./session.js";

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  private async setCookie(res: Response, session: SessionUser) {
    res.cookie(SESSION_COOKIE, await signSession(session, this.cfg), {
      httpOnly: true,
      sameSite: "lax",
      secure: this.cfg.cookieSecure,
      maxAge: this.cfg.sessionTtlMs,
      path: "/",
    });
  }

  @Post("auth/nonce")
  @HttpCode(201)
  nonce(@ZBody(api.nonceRequest) body: api.NonceRequest) {
    return this.auth.createNonce(body);
  }

  @Post("auth/verify")
  @HttpCode(200)
  async verify(@ZBody(api.verifyRequest) body: api.VerifyRequest, @Res({ passthrough: true }) res: Response) {
    const { user, session } = await this.auth.verify(body as Parameters<AuthService["verify"]>[0]);
    await this.setCookie(res, session);
    return toUserDto(user);
  }

  @Post("auth/dev-login")
  @HttpCode(200)
  async devLogin(@ZBody(api.devLoginRequest) body: api.DevLoginRequest, @Res({ passthrough: true }) res: Response) {
    const { user, session } = await this.auth.devLogin(body);
    await this.setCookie(res, session);
    return toUserDto(user);
  }

  @Post("auth/logout")
  @HttpCode(204)
  @NoInput()
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
  }

  /** Nothing for a visitor: every public page asks, and not being signed in is no error. */
  @Get("me")
  @NoInput()
  async me(@Req() req: Request) {
    const user = await sessionOf(req, this.cfg);
    return user && toUserDto(await this.auth.me(user.id));
  }

  @Patch("me")
  @UseGuards(AuthGuard)
  async updateMe(@CurrentUser() user: SessionUser, @ZBody(api.updateMeRequest) body: api.UpdateMeRequest) {
    return toUserDto(await this.auth.updateMe(user.id, body));
  }
}
