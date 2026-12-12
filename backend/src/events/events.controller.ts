import { Controller, Get, HttpCode, Inject, Post, Put, UseGuards } from "@nestjs/common";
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

  @Get(":policy/staff/me")
  @UseGuards(AuthGuard)
  staffMe(@CurrentUser() user: SessionUser, @ZParams(api.eventParams) p: z.infer<typeof api.eventParams>) {
    return this.events.staffView(p.policy, user.pkh);
  }
}
