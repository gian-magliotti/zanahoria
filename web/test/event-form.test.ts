import { describe, expect, it } from "vitest";
import { emptyForm, type EventForm, toInput } from "@/lib/event-form";
import { ada, parseAda, pct } from "@/lib/format";

const NOW = Date.UTC(2026, 11, 11, 12);
const org = "0a".repeat(28);
// Date-only inputs (YYYY-MM-DD) in the browser's time zone (EC-L4-14).
const iso = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const DAY = 86_400_000;

const valid = (): EventForm => ({
  ...emptyForm(),
  name: "Carrot Night",
  eventDate: iso(NOW + 7 * 86_400_000),
  distributionDate: iso(NOW + 8 * 86_400_000),
  staff: [{ pkh: "0b".repeat(28), percent: "15", name: "Juana", role: "door" }],
});

describe("create event form (live Zod validation)", () => {
  it("builds a CreateEventInput with defaults (K = min(10, max))", () => {
    const { input, errors } = toInput(valid(), org, NOW);
    expect(errors).toEqual({});
    expect(input).toMatchObject({ ticketPrice: 10_000_000n, maxTickets: 100, lotCount: 10, resaleFee: 500, maxResaleSurcharge: 2_000 });
    expect(input!.staff).toEqual([{ pkh: "0b".repeat(28), payment: { kind: "Percentage", bp: 1_500 } }]);
  });

  it("reads a date as 00:00 of that day in local time", () => {
    const { input } = toInput({ ...valid(), eventDate: "2026-12-20", distributionDate: "2026-12-22" }, org, NOW);
    expect(input!.eventDate).toBe(new Date(2026, 11, 20).getTime());
    expect(input!.distributionDate).toBe(new Date(2026, 11, 22).getTime());
  });

  it.each([
    ["price below 2 ADA", { price: "1.5" }, "price"],
    ["no name", { name: " " }, "name"],
    ["event in the past", { eventDate: iso(NOW - DAY) }, "eventDate"],
    ["event today (00:00 already passed)", { eventDate: iso(NOW) }, "eventDate"],
    ["payout before the event", { distributionDate: iso(NOW + 86_400_000) }, "distributionDate"],
    ["staff over 100%", { staff: [{ pkh: "0b".repeat(28), percent: "60", name: "", role: "" }, { pkh: "0c".repeat(28), percent: "50", name: "", role: "" }] }, "staff"],
    ["bad key hash", { staff: [{ pkh: "nope", percent: "1", name: "", role: "" }] }, "staff"],
    ["more lots than tickets", { maxTickets: "3", lotCount: "4" }, "lotCount"],
  ] as const)("rejects %s", (_n, patch, field) => {
    const { input, errors } = toInput({ ...valid(), ...patch } as EventForm, org, NOW);
    expect(input).toBeNull();
    expect(errors[field as keyof typeof errors]).toBeTruthy();
  });
});

describe("formatting", () => {
  it("parses and prints ADA", () => {
    expect(parseAda("12.5")).toBe(12_500_000n);
    expect(parseAda("1,25")).toBe(1_250_000n);
    expect(parseAda("abc")).toBeNull();
    expect(ada(2_500_000n)).toBe("₳ 2.5");
    expect(pct(1_250)).toBe("12.5%");
  });
});
