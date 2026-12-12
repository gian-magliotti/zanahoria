import { Controller, Get, HttpCode, Inject, Post, Put, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { api } from "zanahoria-shared";
import { z } from "zod";
import { AuthGuard, CurrentUser, type SessionUser } from "../auth/session.js";
import { NoInput, ZBody, ZParams } from "../common/zod.js";
import { EventsService } from "./events.service.js";

@Controller("events")
export class EventsController {
  constructor(@Inject(EventsService) private readonly events: EventsService) {}

  @Get()
  @NoInput()
  list() {
    return this.events.list();
  }

  @Get("mine")
  @UseGuards(AuthGuard)
  @NoInput()
  mine(@CurrentUser() user: SessionUser) {
    return this.events.mine(user.pkh);
  }

  @Get(":policy")
  get(@ZParams(api.eventParams) p: z.infer<typeof api.eventParams>) {
    return this.events.get(p.policy);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(AuthGuard)
  register(@CurrentUser() user: SessionUser, @ZBody(api.registerEventRequest) body: api.RegisterEventRequest) {
    return this.events.register(user.pkh, body);
  }

  @Put(":policy/staff/:pkh")
  @UseGuards(AuthGuard)
  putStaff(
    @CurrentUser() user: SessionUser,
    @ZParams(api.eventStaffParams) p: z.infer<typeof api.eventStaffParams>,
    @ZBody(api.putStaffProfileRequest) body: api.PutStaffProfileRequest,
  ) {
    return this.events.putStaffProfile(user.pkh, p.policy, p.pkh, body);
  }

  @Put(":policy/image")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  putImage(
    @CurrentUser() user: SessionUser,
    @ZParams(api.eventParams) p: z.infer<typeof api.eventParams>,
    @ZBody(api.uploadEventImageRequest) body: api.UploadEventImageRequest,
  ) {
    return this.events.putImage(user.pkh, p.policy, body, process.env.CARROT_API_BASE_PATH ?? "/api");
  }

  @Get(":policy/image")
  image(@ZParams(api.eventParams) p: z.infer<typeof api.eventParams>, @Res() res: Response) {
    return this.sendImage(p.policy, "cover", res);
  }

  @Get(":policy/ticket-image")
  ticketImage(@ZParams(api.eventParams) p: z.infer<typeof api.eventParams>, @Res() res: Response) {
    return this.sendImage(p.policy, "ticket", res);
  }

  private async sendImage(policy: string, kind: api.EventImageKind, res: Response) {
    const img = await this.events.image(policy, kind);
    res.setHeader("Content-Type", img.contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(img.bytes);
  }

  @Get(":policy/staff/me")
  @UseGuards(AuthGuard)
  staffMe(@CurrentUser() user: SessionUser, @ZParams(api.eventParams) p: z.infer<typeof api.eventParams>) {
    return this.events.staffView(p.policy, user.pkh);
  }
}
