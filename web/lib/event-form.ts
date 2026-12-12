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

export interface EventForm {
  name: string;
  description: string;
  location: string;
  imageUrl: string;
  price: string; // ADA
  maxTickets: string;
  lotCount: string; // blank = default
  vouchersPerTicket: string;
  /** Comma-separated voucher labels (e.g. "DRINK, DRINK, MERCH"), round-robin (L2.12). */
  voucherCodes: string;
  resaleFeePercent: string;
  resaleCapPercent: string;
  eventDate: string; // YYYY-MM-DD, read as 00:00 local time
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
  vouchersPerTicket: "1",
  voucherCodes: "DRINK",
  resaleFeePercent: "5",
  resaleCapPercent: "20",
  eventDate: "",
  distributionDate: "",
  staff: [],
});

/** "2026-12-20" → 00:00 of that day in the browser's time zone (Date.parse would use UTC). */
export function parseLocalDate(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : NaN;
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
  const vouchers = parseWhole(f.vouchersPerTicket, { min: 0 });
  if (isError(vouchers)) errors.vouchersPerTicket = vouchers.error;

  const voucherHexCodes: string[] = [];
  if (!isError(vouchers) && vouchers.value > 0) {
    const labels = (f.voucherCodes ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (labels.length === 0) {
      errors.voucherCodes = "Add at least one voucher type (e.g. DRINK)";
    } else if (labels.length > MAX_VOUCHER_CODES) {
      errors.voucherCodes = `Use at most ${MAX_VOUCHER_CODES} voucher types`;
    } else {
      for (const label of labels) {
        const hex = api.encodeVoucherCode(label);
        if (hex.length / 2 > MAX_VOUCHER_CODE_BYTES) {
          errors.voucherCodes = `Each voucher type must be at most ${MAX_VOUCHER_CODE_BYTES} characters`;
          break;
        }
        voucherHexCodes.push(hex);
      }
    }
  }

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
  if (Number.isNaN(eventDate)) errors.eventDate = "Pick a date";
  else if (eventDate <= now) errors.eventDate = "Pick a day from tomorrow on";
  if (Number.isNaN(distributionDate)) errors.distributionDate = "Pick a date";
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
    vouchersPerTicket: (vouchers as { value: number }).value,
    vouchers: voucherHexCodes,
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
    return { ...emptyForm(), ...d, staff: Array.isArray(d.staff) ? d.staff : [] };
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
