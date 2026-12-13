// Typed calls to the Carrot API (same origin: Next proxies /api/*).
import type { api } from "zanahoria-shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

/** Shown when the answer isn't the API's JSON (proxy error page, API down or restarting). */
export const API_DOWN = "Can't reach Carrot right now. Check your connection and try again in a minute.";

/** Parses a response body; null when it isn't JSON. */
export function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, API_DOWN);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = parseJson(text);
  if (data === undefined) throw new ApiError(res.status, API_DOWN);
  if (!res.ok) {
    const e = (data ?? {}) as Partial<api.ApiError>;
    const detail = e.issues?.map((i) => `${i.path}: ${i.message}`).join("; ");
    throw new ApiError(res.status, detail ? `${e.message} (${detail})` : (e.message ?? res.statusText), e.error);
  }
  return data as T;
}

/**
 * Saves the name of an event that was just created. The API only accepts events it
 * sees on chain, and its provider can be a few seconds behind the one that confirmed it.
 */
export async function registerNewEvent(body: api.RegisterEventRequest, tries = 12, everyMs = 5_000): Promise<void> {
  for (let left = tries; ; left--) {
    try {
      await http.registerEvent(body);
      return;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.status === 409) return; // saved by an earlier try
      if (![422, 503].includes(e.status) || left <= 1) throw e; // 503: the provider failed for a moment
      await new Promise((r) => setTimeout(r, everyMs));
    }
  }
}

export const http = {
  /** Null when nobody is signed in. */
  me: () => call<api.UserDto | null>("GET", "/me"),
  updateMe: (body: api.UpdateMeRequest) => call<api.UserDto>("PATCH", "/me", body),
  nonce: (address: string) => call<api.NonceResponse>("POST", "/auth/nonce", { address }),
  verify: (body: api.VerifyRequest) => call<api.UserDto>("POST", "/auth/verify", body),
  devLogin: (body: api.DevLoginRequest) => call<api.UserDto>("POST", "/auth/dev-login", body),
  logout: () => call<void>("POST", "/auth/logout"),

  events: () => call<api.EventDto[]>("GET", "/events"),
  event: (policy: string) => call<api.EventDto>("GET", `/events/${policy}`),
  myEvents: () => call<{ organizing: api.EventDto[]; staffing: api.EventDto[] }>("GET", "/events/mine"),
  registerEvent: (body: api.RegisterEventRequest) => call<api.EventDto>("POST", "/events", body),
  uploadEventImage: (policy: string, body: api.UploadEventImageRequest) => call<api.EventDto>("PUT", `/events/${policy}/image`, body),
  putStaff: (policy: string, pkh: string, body: api.PutStaffProfileRequest) =>
    call<api.EventDto>("PUT", `/events/${policy}/staff/${pkh}`, body),
  staffMe: (policy: string) => call<api.StaffViewDto>("GET", `/events/${policy}/staff/me`),

  myTickets: () => call<api.MyTicketsDto>("GET", "/me/tickets"),

  checkIn: (policy: string, qr: string) => call<api.CheckInDto>("POST", `/events/${policy}/check-ins`, { qr }),
  checkInBatch: (policy: string, body: api.CheckInBatchRequest) =>
    call<api.CheckInBatchResult>("POST", `/events/${policy}/check-ins/batch`, body),
  checkIns: (policy: string) => call<api.CheckInDto[]>("GET", `/events/${policy}/check-ins`),
  payoutAddress: async (pkh: string) => (await call<api.PayoutAddressDto>("GET", `/users/${pkh}/address`)).address,
  myTransactions: () => call<api.TransactionDto[]>("GET", "/me/transactions"),
  /** Tickets on sale that already got in. */
  usedTickets: async (policy: string, how: "recent" | "now" = "recent") =>
    (await call<api.UsedTicketsDto>("GET", `/events/${policy}/used-tickets${how === "now" ? "?now=1" : ""}`)).numbers,
  ticketCode: (policy: string, number: number) =>
    call<api.TicketCodeDto>("GET", `/events/${policy}/check-ins/${number}/code`),
  myCheckIn: (policy: string, number: number) =>
    call<api.CheckInStatusDto>("GET", `/events/${policy}/check-ins/${number}`),

  scanRedemption: (policy: string, body: api.ScanRedemptionRequest) =>
    call<api.RedemptionDto>("POST", `/events/${policy}/redemptions/scan`, body),
  ticketRedemptions: (policy: string, number: number) =>
    call<api.RedemptionDto[]>("GET", `/events/${policy}/tickets/${number}/redemptions`),
  signRedemption: (id: string, body: api.SignRedemptionRequest) => call<api.RedemptionDto>("POST", `/redemptions/${id}/sign`, body),
  pendingRedemptions: (policy: string) => call<api.RedemptionDto[]>("GET", `/events/${policy}/redemptions`),
  redemption: (id: string) => call<api.RedemptionDto>("GET", `/redemptions/${id}`),
  takeRedemption: (id: string) => call<api.RedemptionDto>("POST", `/redemptions/${id}/take`),
  completeRedemption: (id: string, body: api.CompleteRedemptionRequest) =>
    call<api.RedemptionDto>("POST", `/redemptions/${id}/complete`, body),
  cancelRedemption: (id: string) => call<void>("DELETE", `/redemptions/${id}`),

  lookupUser: (email: string) => call<api.LookupUserDto>("POST", "/users/lookup", { email }),
  createInvite: (role?: string) => call<api.InviteDto>("POST", "/invites", role ? { role } : {}),
  invite: (token: string) => call<api.InviteDto>("GET", `/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) => call<api.InviteDto>("POST", `/invites/${encodeURIComponent(token)}/accept`, {}),
  inviteResult: (token: string) => call<api.InviteResultDto>("GET", `/invites/${encodeURIComponent(token)}/result`),
};
