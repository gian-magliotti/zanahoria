// Create-event form → CreateEventInput, validated with the same Zod schema the
// SDK uses (spec §7.1), so errors show while typing.
import {
  api,
  createEventInputSchema,
  type CreateEventInput,
  DEFAULT_MAX_LOTS,
  MAX_LOTS,
  MAX_VOUCHER_CODE_BYTES,
  MAX_VOUCHER_CODES,
  MIN_TICKET_PRICE,
} from "zanahoria-shared";

/** Lots used when the organizer leaves it blank (L3 caps it at DEFAULT_MAX_LOTS). */
export const defaultLotCount = (maxTickets: number): number => Math.min(maxTickets, DEFAULT_MAX_LOTS);
import { ada, parseAda, pct } from "./format";
import { isError, parsePercent, parseWhole, PERCENT_MAX } from "./validate";

export interface StaffRow {
  /** Resolved wallet key hash (from the email, the address or an accepted invite). */
  pkh: string;
  percent: string;
  name: string;
  role: string;
  /** What the organizer typed: an email or a wallet address. */
  who?: string;
  /** Invite link token, while waiting for the person to accept it. */
  invite?: string;
  /** Why `who` could not be resolved (unknown email, wrong network…). */
  issue?: string;
}

export interface VoucherRow {
  name: string;
  amount: string;
}

export interface EventForm {
  name: string;
  description: string;
  location: string;
  imageUrl: string;
  price: string; // ADA
  maxTickets: string;
  lotCount: string; // blank = default
  /** What every ticket includes. */
  vouchers: VoucherRow[];
  resaleFeePercent: string;
  resaleCapPercent: string;
  eventDate: string; // YYYY-MM-DDTHH:mm, local time
  distributionDate: string;
  staff: StaffRow[];
}

export const emptyForm = (): EventForm => ({
  name: "",
  description: "",
  location: "",
  imageUrl: "",
  price: "10",
  maxTickets: "100",
  lotCount: "",
  vouchers: [{ name: "DRINK", amount: "1" }],
  resaleFeePercent: "5",
  resaleCapPercent: "20",
  eventDate: "",
  distributionDate: "",
  staff: [],
});

/** Creating the event takes a few minutes to sign and confirm, and it must still be in the future then. */
const MIN_NOTICE_MS = 10 * 60_000;

/** "2026-12-20T21:30" in the browser's time zone. Without a time (older drafts) it is 00:00. */
export function parseLocalDate(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)).getTime() : NaN;
}

interface VoucherList {
  vouchersPerTicket: number;
  vouchers: string[];
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * The contract hands out vouchers by going around a list of codes, `vouchersPerTicket`
 * at a time (spec §7.3). A list that fits a whole number of times in that amount gives
 * every ticket the same: 2 × DRINK and 1 × MERCH is [DRINK, DRINK, MERCH], 3 per ticket.
 */
export function readVouchers(rows: VoucherRow[]): VoucherList | { error: string } {
  const seen = new Set<string>();
  const items: { code: string; amount: number }[] = [];
  for (const r of rows) {
    const name = r.name.trim();
    if (!name) return { error: "Write what each voucher is for, or remove the row" };
    const code = api.encodeVoucherCode(name);
    if (code.length / 2 > MAX_VOUCHER_CODE_BYTES) return { error: `"${name}" is too long: use at most ${MAX_VOUCHER_CODE_BYTES} characters` };
    if (seen.has(name.toUpperCase())) return { error: `"${name}" is listed twice` };
    seen.add(name.toUpperCase());
    const amount = parseWhole(r.amount, { min: 1 });
    if (isError(amount)) return { error: `How many ${name}? Enter a whole number, 1 or more` };
    items.push({ code, amount: amount.value });
  }
  const total = items.reduce((a, v) => a + v.amount, 0);
  const step = items.reduce((a, v) => gcd(a, v.amount), 0) || 1;
  if (total / step > MAX_VOUCHER_CODES) return { error: `Too many vouchers: use at most ${MAX_VOUCHER_CODES} per ticket` };
  return { vouchersPerTicket: total, vouchers: items.flatMap((v) => Array<string>(v.amount / step).fill(v.code)) };
}

export type FormErrors = Partial<Record<keyof EventForm | "staff", string>>;

const PKH_RE = /^[0-9a-f]{56}$/;
const LIMITS = { name: 120, location: 200, description: 4000, imageUrl: 500 } as const;

/**
 * Validates the form with messages for people (percentages as "12.5%", prices in
 * ADA), then runs the SDK's Zod schema as the final guard (spec §7.1).
 */
export function toInput(
  f: EventForm,
  organizerPkh: string,
  now = Date.now(),
): { input: CreateEventInput | null; errors: FormErrors; staffErrors: (string | undefined)[] } {
  const errors: FormErrors = {};
  const staffErrors: (string | undefined)[] = f.staff.map(() => undefined);

  if (!f.name.trim()) errors.name = "Give the event a name";
  for (const k of ["name", "location", "description", "imageUrl"] as const) {
    if (f[k].trim().length > LIMITS[k]) errors[k] ??= `Use at most ${LIMITS[k]} characters`;
  }

  const price = parseAda(f.price);
  if (price === null) errors.price = "Enter the price in ADA, e.g. 10 or 12.5";
  else if (price < MIN_TICKET_PRICE) errors.price = `The minimum ticket price is ${ada(MIN_TICKET_PRICE)}`;

  const maxTickets = parseWhole(f.maxTickets, { min: 1 });
  if (isError(maxTickets)) errors.maxTickets = maxTickets.error;
  const vouchers = readVouchers(f.vouchers);
  if ("error" in vouchers) errors.vouchers = vouchers.error;

  const maxLots = isError(maxTickets) ? MAX_LOTS : Math.min(maxTickets.value, MAX_LOTS);
  let lotCount: number | undefined;
  if (f.lotCount.trim() === "") lotCount = isError(maxTickets) ? undefined : defaultLotCount(maxTickets.value);
  else {
    const lots = parseWhole(f.lotCount, { min: 1, max: maxLots });
    if (isError(lots)) errors.lotCount = lots.error === "Enter a whole number" ? lots.error : `Must be between 1 and ${maxLots}`;
    else lotCount = lots.value;
  }

  const royalty = parsePercent(f.resaleFeePercent, { max: PERCENT_MAX });
  if (isError(royalty)) errors.resaleFeePercent = royalty.error;
  const surcharge = parsePercent(f.resaleCapPercent);
  if (isError(surcharge)) errors.resaleCapPercent = surcharge.error;

  const eventDate = parseLocalDate(f.eventDate);
  const distributionDate = parseLocalDate(f.distributionDate);
  if (Number.isNaN(eventDate)) errors.eventDate = "Pick a date and time";
  else if (eventDate < now + MIN_NOTICE_MS) errors.eventDate = "Pick a time at least 10 minutes from now";
  if (Number.isNaN(distributionDate)) errors.distributionDate = "Pick a date and time";
  else if (!Number.isNaN(eventDate) && distributionDate < eventDate) errors.distributionDate = "The payout date can't be before the event date";

  const seen = new Set<string>();
  let staffBp = 0;
  const staff = f.staff.map((s, i) => {
    const pkh = s.pkh.trim().toLowerCase();
    const share = parsePercent(s.percent, { max: PERCENT_MAX });
    if (!PKH_RE.test(pkh)) {
      staffErrors[i] = s.issue ?? (s.invite ? "Waiting for them to accept the invite link" : "Add their email or wallet address, or send them an invite link");
    }
    else if (seen.has(pkh)) staffErrors[i] = "This wallet is already in the staff";
    else if (isError(share)) staffErrors[i] = share.error;
    seen.add(pkh);
    const bp = isError(share) ? 0 : share.bp;
    staffBp += bp;
    return { pkh, payment: { kind: "Percentage" as const, bp } };
  });
  if (staffBp > PERCENT_MAX) errors.staff = `Staff shares add up to ${pct(staffBp)}: the total can't go over 100%`;
  else if (staffErrors.some(Boolean)) errors.staff = "Fix the staff rows marked below";

  if (Object.keys(errors).length > 0) return { input: null, errors, staffErrors };

  // Final guard: the SDK's own schema (same rules the transaction builder enforces).
  const parsed = createEventInputSchema.safeParse({
    organizer: organizerPkh,
    ticketPrice: price!,
    maxResaleSurcharge: (surcharge as { bp: number }).bp,
    resaleFee: (royalty as { bp: number }).bp,
    maxTickets: (maxTickets as { value: number }).value,
    lotCount,
    ...(vouchers as VoucherList),
    staff,
    eventDate,
    distributionDate,
  });
  if (!parsed.success) {
    // Should not happen after the checks above; never show the SDK's wording.
    return { input: null, errors: { name: "Some values are not valid. Check the form and try again." }, staffErrors };
  }
  return { input: parsed.data as CreateEventInput, errors, staffErrors };
}

// ── draft kept in this browser (per wallet) while invites are pending ──
const draftKey = (pkh: string) => `carrot:new-event:${pkh}`;

export function loadDraft(pkh: string): EventForm | null {
  try {
    const raw = window.localStorage.getItem(draftKey(pkh));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<EventForm>;
    return { ...emptyForm(), ...d, staff: Array.isArray(d.staff) ? d.staff : [], vouchers: Array.isArray(d.vouchers) ? d.vouchers : emptyForm().vouchers };
  } catch {
    return null;
  }
}

export function saveDraft(pkh: string, f: EventForm): void {
  try {
    const empty = JSON.stringify(emptyForm());
    if (JSON.stringify(f) === empty) window.localStorage.removeItem(draftKey(pkh));
    else window.localStorage.setItem(draftKey(pkh), JSON.stringify(f));
  } catch {
    /* storage full or disabled: the form still works, it just isn't kept */
  }
}

export function clearDraft(pkh: string): void {
  try {
    window.localStorage.removeItem(draftKey(pkh));
  } catch {
    /* ignore */
  }
}
