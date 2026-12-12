// What the user reads when something fails: plain language, never SDK or API internals.
import { describe, expect, it } from "vitest";
import { CarrotError } from "zanahoria-shared";
import { ApiError } from "@/lib/api";
import { errorText } from "@/lib/format";

describe("errorText", () => {
  it("translates SDK errors by code", () => {
    expect(errorText(new CarrotError("SOLD_OUT", "Event ab12 is sold out."))).toBe("This event is sold out.");
    expect(errorText(new CarrotError("LOT_CONTENTION", "Failed to acquire an available lot for event ab after 3 attempt(s)."))).toBe(
      "Many people are buying right now. Please try again in a few seconds.",
    );
    expect(errorText(new CarrotError("STALE_REFERENCE", "Referenced on-chain UTxO has changed"))).toMatch(/changed a moment ago/);
    expect(errorText(new CarrotError("PLATFORM_PAUSED", "x"))).toMatch(/paused/);
  });

  it("translates technical API messages", () => {
    expect(errorText(new ApiError(401, "nonce expired, already used or issued for another address"))).toBe(
      "The sign-in request expired. Please try again.",
    );
    expect(errorText(new ApiError(401, "invalid signature"))).toBe("We couldn't verify your wallet's signature. Please try again.");
    expect(errorText(new ApiError(422, "that key hash is not in the on-chain staff (EC-L4-05)"))).toBe("That person is not on this event's staff.");
  });

  it("keeps clear messages, starting with a capital letter", () => {
    expect(errorText(new ApiError(410, "the request expired, ask the bartender to scan again"))).toBe(
      "The request expired, ask the bartender to scan again.",
    );
    expect(errorText(new Error("Paste the code under the QR"))).toBe("Paste the code under the QR");
  });

  it("never shows raw codes or stack-like text", () => {
    expect(errorText(new ApiError(400, "ticket_not_found"))).toBe("Ticket not found.");
    expect(errorText(new CarrotError("SOMETHING_NEW", "Datum mismatch at index 3"))).toBe("Something went wrong. Please try again.");
    expect(errorText("boom")).toBe("Something went wrong. Please try again.");
  });
});
