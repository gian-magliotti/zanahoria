// What the user reads when something fails: plain language, never SDK or API internals.
import { describe, expect, it } from "vitest";
import { CarrotError } from "zanahoria-shared";
import { ApiError } from "@/lib/api";
import { errorText, isContention } from "@/lib/format";

describe("errorText", () => {
  it("translates SDK errors by code", () => {
    expect(errorText(new CarrotError("SOLD_OUT", "Event ab12 is sold out."))).toBe("This event is sold out.");
    expect(errorText(new CarrotError("LOT_CONTENTION", "Failed to acquire an available lot for event ab after 3 attempt(s)."))).toBe(
      "Many people are buying right now. Please try again in a few seconds.",
    );
    expect(errorText(new CarrotError("STALE_REFERENCE", "Referenced on-chain UTxO has changed"))).toMatch(/changed a moment ago/);
    expect(errorText(new CarrotError("PLATFORM_PAUSED", "x"))).toMatch(/paused/);
  });

  it("says the wallet isn't connected instead of the SDK's read-only message", () => {
    const e = new CarrotError("VALIDATION_ERROR", "A signing wallet is required to build transactions; this CarrotClient was created in read-only mode.");
    expect(errorText(e)).toBe("Your wallet isn't connected. Connect it and try again.");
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

  // As they came back from preprod or the wallets: plain text, `{ code, info }` or an Error.
  const spent = '"{\\"error\\":[\\"ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (fromList [TxIn 4d8e10d1920f3706e7acc902bac2c58c)))\\"]}"';
  it.each([
    ["spent by someone else", spent, /changed a moment ago/],
    ["signed with another account", "ConwayUtxowFailure (MissingVKeyWitnessesUTXOW (NonEmptySet (fromList [KeyHash {unKeyHash = a15ba584}])))", /another account/],
    ["asked to another account", { code: 1, info: "The wallet does not have the secret key associated with any of the inputs and certificates." }, /another account/],
    ["signed too late", "ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO 1 2))", /too long to sign/],
    ["no funds", Object.assign(new Error("24778634 lovelace are missing"), { code: "INSUFFICIENT_FUNDS" }), /enough ADA/],
    ["no funds to create", new CarrotError("VALIDATION_ERROR", "No eligible ADA-only non-collateral UTxO found to seed CreateEvent (EC-L3-13)."), /enough ADA/],
    ["declined in an extension", { code: 2, info: "user declined sign tx" }, /Cancelled in your wallet/],
    ["closed the Google window", new Error("Refused Window was closed by the user"), /Cancelled in your wallet/],
    ["popup blocked", new Error("Popup blocked. Please allow popups for this site."), /Allow pop-ups/],
    ["provider down", new Error("Settings UTxO not found at addr_test1wrt4. Deploy the platform first."), /Can't reach Cardano/],
    ["provider down, refused", new Error("connect ECONNREFUSED 127.0.0.1:1"), /Can't reach Cardano/],
    ["session expired", new ApiError(401, "sign in first"), /session expired/],
    ["event closed", new CarrotError("INVALID_EVENT_STATE", "Event a7e15c2514322dc8eeeecdd0 is Cancelled, not OnSale."), /status changed/],
    ["too late to cancel", new CarrotError("INVALID_EVENT_STATE", "Cannot Cancel at or after eventDate (D-6)."), /already started/],
    ["request already used", new ApiError(409, "request is expired"), /no longer open/],
    ["mistyped link", new ApiError(400, "validation failed (policy: must be a 28-byte hex policy id)"), /link isn't valid/],
    ["server error", new ApiError(500, "unexpected error"), /^Something went wrong/],
    ["nothing at all", undefined, /^Something went wrong/],
  ])("%s", (_, e, text) => {
    expect(errorText(e)).toMatch(text);
  });

  it("knows when buying again can work", () => {
    expect(isContention(spent)).toBe(true);
    expect(isContention(new CarrotError("LOT_CONTENTION", "x"))).toBe(true);
    expect(isContention(new CarrotError("SOLD_OUT", "x"))).toBe(false);
    expect(isContention(new Error("Popup blocked"))).toBe(false);
  });
});
