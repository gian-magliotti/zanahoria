// Create-event form → CreateEventInput, validated with the same Zod schema the
// SDK uses (spec §7.1), so errors show while typing.
import { createEventInputSchema, type CreateEventInput, DEFAULT_MAX_LOTS } from "zanahoria-shared";

/** Lots used when the organizer leaves it blank (L3 caps it at DEFAULT_MAX_LOTS). */
export const defaultLotCount = (maxTickets: number): number => Math.min(maxTickets, DEFAULT_MAX_LOTS);
import { parseAda } from "./format";

export interface StaffRow {
  pkh: string;
  percent: string;
  name: string;
  role: string;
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

const percentToBp = (s: string): number => Math.round(Number(s.replace(",", ".")) * 100);
const int = (s: string): number => (s.trim() === "" ? NaN : Number(s));

export type FormErrors = Partial<Record<keyof EventForm | "staff", string>>;

export function toInput(
  f: EventForm,
  organizerPkh: string,
  now = Date.now(),
): { input: CreateEventInput | null; errors: FormErrors } {
  const errors: FormErrors = {};
  if (!f.name.trim()) errors.name = "Give the event a name";
  const price = parseAda(f.price);
  if (price === null) errors.price = "Enter the price in ADA";
  const eventDate = parseLocalDate(f.eventDate);
  const distributionDate = parseLocalDate(f.distributionDate);
  if (Number.isNaN(eventDate)) errors.eventDate = "Pick a date";
  else if (eventDate <= now) errors.eventDate = "Pick a day from tomorrow on";
  if (Number.isNaN(distributionDate)) errors.distributionDate = "Pick a date";
  if (f.imageUrl && !/^https?:\/\//.test(f.imageUrl)) errors.imageUrl = "Must be an http(s) URL";
  const maxTickets = int(f.maxTickets);
  const candidate = {
    organizer: organizerPkh,
    ticketPrice: price ?? 0n,
    maxResaleSurcharge: percentToBp(f.resaleCapPercent),
    resaleFee: percentToBp(f.resaleFeePercent),
    maxTickets,
    lotCount: f.lotCount.trim() === "" ? (Number.isInteger(maxTickets) && maxTickets > 0 ? defaultLotCount(maxTickets) : undefined) : int(f.lotCount),
    vouchersPerTicket: int(f.vouchersPerTicket),
    staff: f.staff.map((s) => ({ pkh: s.pkh.trim().toLowerCase(), payment: { kind: "Percentage" as const, bp: percentToBp(s.percent) } })),
    eventDate,
    distributionDate,
  };
  const parsed = createEventInputSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "name");
      const map: Record<string, keyof FormErrors> = {
        ticketPrice: "price",
        maxResaleSurcharge: "resaleCapPercent",
        resaleFee: "resaleFeePercent",
      };
      const k = (map[key] ?? key) as keyof FormErrors;
      errors[k] ??= issue.message;
    }
  }
  return { input: Object.keys(errors).length === 0 && parsed.success ? (parsed.data as CreateEventInput) : null, errors };
}
