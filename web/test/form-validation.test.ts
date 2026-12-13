// Form errors are for end users: percentages as "12.5%", prices in ADA, field
// names as the form shows them. Never SDK internals (bp, lovelace, camelCase keys).
import { describe, expect, it } from "vitest";
import { emptyForm, type EventForm, toInput } from "@/lib/event-form";
import { parsePercent, parseWhole } from "@/lib/validate";

const NOW = Date.UTC(2026, 11, 11, 12);
const org = "0a".repeat(28);
const iso = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const DAY = 86_400_000;
const staff = (pkh: string, percent: string) => ({ pkh, percent, name: "", role: "" });
const valid = (): EventForm => ({
  ...emptyForm(),
  name: "Carrot Night",
  eventDate: iso(NOW + 7 * DAY),
  distributionDate: iso(NOW + 8 * DAY),
  staff: [staff("0b".repeat(28), "15")],
});
const errorsOf = (patch: Partial<EventForm>) => toInput({ ...valid(), ...patch }, org, NOW).errors;

describe("percent and whole-number fields", () => {
  it("parses percentages with up to 2 decimals", () => {
    expect(parsePercent("12.5")).toEqual({ bp: 1_250 });
    expect(parsePercent("2,25")).toEqual({ bp: 225 });
    expect(parsePercent("0")).toEqual({ bp: 0 });
    expect(parsePercent("abc")).toEqual({ error: "Enter a percentage, e.g. 5 or 2.5" });
    expect(parsePercent("-5")).toEqual({ error: "Enter a percentage, e.g. 5 or 2.5" });
    expect(parsePercent("1.234")).toEqual({ error: "Use at most 2 decimals (e.g. 1.25%)" });
    expect(parsePercent("150", { max: 10_000 })).toEqual({ error: "Must be between 0% and 100%" });
  });

  it("parses whole numbers", () => {
    expect(parseWhole("3", { min: 1 })).toEqual({ value: 3 });
    expect(parseWhole("2.5", { min: 1 })).toEqual({ error: "Enter a whole number" });
    expect(parseWhole("0", { min: 1 })).toEqual({ error: "Must be at least 1" });
  });
});

describe("create event: messages for people", () => {
  it.each([
    ["price below 2 ADA", { price: "1.5" }, "price", "The minimum ticket price is ₳ 2"],
    ["price not a number", { price: "ten" }, "price", "Enter the price in ADA, e.g. 10 or 12.5"],
    ["zero tickets", { maxTickets: "0" }, "maxTickets", "Must be at least 1"],
    ["fractional tickets", { maxTickets: "2.5" }, "maxTickets", "Enter a whole number"],
    ["a negative amount of vouchers", { vouchers: [{ name: "DRINK", amount: "-1" }] }, "vouchers", "How many DRINK? Enter a whole number, 1 or more"],
    ["a voucher without a name", { vouchers: [{ name: " ", amount: "1" }] }, "vouchers", "Write what each voucher is for, or remove the row"],
    ["the same voucher twice", { vouchers: [{ name: "DRINK", amount: "1" }, { name: "drink", amount: "1" }] }, "vouchers", '"drink" is listed twice'],
    ["vouchers that don't fit", { vouchers: [{ name: "DRINK", amount: "7" }, { name: "FOOD", amount: "5" }] }, "vouchers", "Too many vouchers: use at most 10 per ticket"],
    ["voucher name too long", { vouchers: [{ name: "12345678901234567", amount: "1" }] }, "vouchers", '"12345678901234567" is too long: use at most 16 characters'],
    ["too many lots", { maxTickets: "100", lotCount: "30" }, "lotCount", "Must be between 1 and 20"],
    ["more lots than tickets", { maxTickets: "3", lotCount: "4" }, "lotCount", "Must be between 1 and 3"],
    ["royalty over 100%", { resaleFeePercent: "150" }, "resaleFeePercent", "Must be between 0% and 100%"],
    ["royalty not a number", { resaleFeePercent: "five" }, "resaleFeePercent", "Enter a percentage, e.g. 5 or 2.5"],
    ["surcharge with 3 decimals", { resaleCapPercent: "1.234" }, "resaleCapPercent", "Use at most 2 decimals (e.g. 1.25%)"],
    ["payout before the event", { distributionDate: iso(NOW + DAY) }, "distributionDate", "The payout date can't be before the event date"],
    ["name too long", { name: "x".repeat(121) }, "name", "Use at most 120 characters"],
  ] as const)("%s", (_n, patch, field, message) => {
    expect(errorsOf(patch as Partial<EventForm>)[field as keyof EventForm]).toBe(message);
  });

  it("staff total over 100% shows the total as a percentage", () => {
    const e = errorsOf({ staff: [staff("0b".repeat(28), "60"), staff("0c".repeat(28), "52.5")] });
    expect(e.staff).toBe("Staff shares add up to 112.5%: the total can't go over 100%");
  });

  it("each staff row explains its own problem", () => {
    const e = toInput(
      { ...valid(), staff: [staff("nope", "10"), staff("0c".repeat(28), "1.234"), staff("0c".repeat(28), "5")] },
      org,
      NOW,
    ).staffErrors;
    expect(e[0]).toBe("Add their email or wallet address, or send them an invite link");
    expect(e[1]).toBe("Use at most 2 decimals (e.g. 1.25%)");
    expect(e[2]).toBe("This wallet is already in the staff");
  });

  it("never shows SDK internals", () => {
    const bad: Partial<EventForm>[] = [
      { price: "1" },
      { maxTickets: "3", lotCount: "4" },
      { resaleFeePercent: "101" },
      { distributionDate: iso(NOW + DAY) },
      { staff: [staff("0b".repeat(28), "70"), staff("0c".repeat(28), "70")] },
    ];
    for (const patch of bad) {
      for (const msg of Object.values(errorsOf(patch))) {
        expect(msg).not.toMatch(/\bbp\b|lovelace|[a-z][A-Z]|<=|>=/);
      }
    }
  });
});
