import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { settingsDatumToData } from "@contracts-library/meshjs";
import { mConStr, mConStr0, mConStr1, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type Currency,
  type EscrowAction,
  type EscrowDatum,
  type EventAction,
  type EventDatum,
  type LotAction,
  type LotDatum,
  type MintAction,
  type PlatformConfig,
  type PlatformSettings,
  type ReferenceAction,
  type TicketAction,
  type TicketDatum,
} from "zanahoria-shared/domain";

import {
  type Cip68Datum,
  CodecError,
  decodeCip68Datum,
  decodeCurrency,
  decodeEscrowAction,
  decodeEscrowDatum,
  decodeEventAction,
  decodeEventDatum,
  decodeEventStatus,
  decodeLotAction,
  decodeLotDatum,
  decodeMintAction,
  decodePayment,
  decodePlatformConfig,
  decodePlatformSettings,
  decodeReferenceAction,
  decodeStaffMember,
  decodeTicketAction,
  decodeTicketDatum,
  encodeCip68Datum,
  encodeCurrency,
  encodeEscrowAction,
  encodeEscrowDatum,
  encodeEventAction,
  encodeEventDatum,
  encodeEventStatus,
  encodeLotAction,
  encodeLotDatum,
  encodeMintAction,
  encodePayment,
  encodePlatformConfig,
  encodePlatformSettings,
  encodeReferenceAction,
  encodeStaffMember,
  encodeTicketAction,
  encodeTicketDatum,
  platformSettingsToData,
} from "./codec.js";

const PKH_ORG = "11".repeat(28);
const PKH_STAFF_1 = "22".repeat(28);
const PKH_STAFF_2 = "33".repeat(28);
const PKH_BUYER = "44".repeat(28);
const PKH_PLATFORM = "55".repeat(28);
const POLICY_ID = "aa".repeat(28);

const SAMPLE_EVENT: EventDatum = {
  organizer: PKH_ORG,
  eventPolicy: POLICY_ID,
  currency: ADA_CURRENCY,
  ticketPrice: 10_000_000n,
  maxResaleSurcharge: 2_000,
  resaleFee: 500,
  maxTickets: 25,
  lotCount: 10,
  vouchersPerTicket: 2,
  vouchers: ["4452494e4b"],
  staff: [
    { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 1_500 }, active: true },
    { pkh: PKH_STAFF_2, payment: { kind: "Percentage", bp: 0 }, active: false },
  ],
  eventDate: 1_800_000_000_000,
  distributionDate: 1_800_086_400_000,
  status: "OnSale",
};

const SAMPLE_LOT: LotDatum = {
  eventPolicy: POLICY_ID,
  first: 1,
  last: 3,
  sold: 2,
};

const SAMPLE_ESCROW: EscrowDatum = {
  eventPolicy: POLICY_ID,
  buyer: PKH_BUYER,
  number: 24,
  amount: 10_000_000n,
};

const SAMPLE_TICKET_UNLISTED: TicketDatum = {
  eventPolicy: POLICY_ID,
  number: 24,
  owner: PKH_BUYER,
  organizer: PKH_ORG,
  currency: ADA_CURRENCY,
  originalPrice: 10_000_000n,
  maxPrice: 12_000_000n,
  resaleFee: 500,
  resaleClose: 1_800_000_000_000,
  withdrawFrom: 1_800_086_400_000,
  listed: null,
};

const SAMPLE_TICKET_LISTED: TicketDatum = {
  ...SAMPLE_TICKET_UNLISTED,
  listed: 11_500_000n,
};

const SAMPLE_PLATFORM_CONFIG: PlatformConfig = {
  platformPkh: PKH_PLATFORM,
  feeBp: 250,
  feeFixed: 500_000n,
  resaleFeeBp: 100,
  paused: false,
};

const SAMPLE_PLATFORM_SETTINGS: PlatformSettings = {
  config: SAMPLE_PLATFORM_CONFIG,
};

describe("Carrot Plutus Data codecs (L3.2)", () => {
  describe("round-trip datums", () => {
    it("round-trips Currency (ADA and custom token)", () => {
      const custom: Currency = { policy: POLICY_ID, name: "555344" };
      expect(decodeCurrency(encodeCurrency(ADA_CURRENCY).cbor)).toEqual(ADA_CURRENCY);
      expect(decodeCurrency(encodeCurrency(custom).cbor)).toEqual(custom);
    });

    it("round-trips EventDatum across all statuses", () => {
      for (const status of ["OnSale", "Cancelled", "Distributing"] as const) {
        const ev: EventDatum = { ...SAMPLE_EVENT, status };
        const { cbor } = encodeEventDatum(ev);
        expect(decodeEventDatum(cbor)).toEqual(ev);
      }
    });

    it("round-trips LotDatum", () => {
      const { cbor } = encodeLotDatum(SAMPLE_LOT);
      expect(decodeLotDatum(cbor)).toEqual(SAMPLE_LOT);
    });

    it("round-trips EscrowDatum", () => {
      const { cbor } = encodeEscrowDatum(SAMPLE_ESCROW);
      expect(decodeEscrowDatum(cbor)).toEqual(SAMPLE_ESCROW);
    });

    it("round-trips TicketDatum (listed = null and listed = bigint)", () => {
      expect(decodeTicketDatum(encodeTicketDatum(SAMPLE_TICKET_UNLISTED).cbor)).toEqual(
        SAMPLE_TICKET_UNLISTED,
      );
      expect(decodeTicketDatum(encodeTicketDatum(SAMPLE_TICKET_LISTED).cbor)).toEqual(
        SAMPLE_TICKET_LISTED,
      );
    });

    it("round-trips PlatformConfig and PlatformSettings (paused true/false)", () => {
      for (const paused of [false, true]) {
        const cfg: PlatformConfig = { ...SAMPLE_PLATFORM_CONFIG, paused };
        const settings: PlatformSettings = { config: cfg };
        expect(decodePlatformConfig(encodePlatformConfig(cfg).cbor)).toEqual(cfg);
        expect(decodePlatformSettings(encodePlatformSettings(settings).cbor)).toEqual(settings);
      }
    });

    it("round-trips Cip68Datum", () => {
      const datum: Cip68Datum = {
        metadata: new Map([
          ["6e616d65", "436172726f7420233234"], // "name" -> "Carrot #24"
        ]),
        version: 1,
        extra: mConStr0([]),
      };
      const { cbor } = encodeCip68Datum(datum);
      const decoded = decodeCip68Datum(cbor);
      expect(decoded.version).toBe(1);
      expect(decoded.metadata.get("6e616d65")).toEqual({ bytes: "436172726f7420233234" });
      expect(decoded.extra).toEqual({ constructor: 0n, fields: [] });
    });
  });

  describe("round-trip redeemers and canonical constructor indices (spec §5)", () => {
    it("round-trips EventAction", () => {
      const actions: EventAction[] = [
        { kind: "MarkAbsent", staffPkh: PKH_STAFF_1 },
        { kind: "UpdateVouchers", vouchers: ["4452494e4b", "4d45524348"], amount: 3 },
        { kind: "UpdateVouchers", vouchers: [], amount: 0 },
        { kind: "Cancel" },
        { kind: "Distribute" },
      ];
      for (const a of actions) {
        expect(decodeEventAction(encodeEventAction(a).cbor)).toEqual(a);
      }
      expect(encodeEventAction({ kind: "Cancel" }).cbor).toBe("d87b80"); // Constr 2 []
      expect(encodeEventAction({ kind: "Distribute" }).cbor).toBe("d87c80"); // Constr 3 []
    });

    it("round-trips LotAction", () => {
      const actions: LotAction[] = [{ kind: "Buy", buyer: PKH_BUYER }, { kind: "CloseLot" }];
      for (const a of actions) {
        expect(decodeLotAction(encodeLotAction(a).cbor)).toEqual(a);
      }
      expect(encodeLotAction({ kind: "CloseLot" }).cbor).toBe("d87a80"); // Constr 1 []
    });

    it("round-trips EscrowAction", () => {
      const actions: EscrowAction[] = [{ kind: "Release" }, { kind: "Refund" }];
      for (const a of actions) {
        expect(decodeEscrowAction(encodeEscrowAction(a).cbor)).toEqual(a);
      }
      expect(encodeEscrowAction({ kind: "Release" }).cbor).toBe("d87980"); // Constr 0 []
      expect(encodeEscrowAction({ kind: "Refund" }).cbor).toBe("d87a80"); // Constr 1 []
    });

    it("round-trips TicketAction", () => {
      const actions: TicketAction[] = [
        { kind: "List", price: 0n },
        { kind: "List", price: 12_000_000n },
        { kind: "Unlist" },
        { kind: "BuyResale", buyer: PKH_BUYER },
        { kind: "Redeem", code: "4452494e4b", amount: 2 },
        { kind: "Withdraw" },
      ];
      for (const a of actions) {
        expect(decodeTicketAction(encodeTicketAction(a).cbor)).toEqual(a);
      }
      expect(encodeTicketAction({ kind: "Unlist" }).cbor).toBe("d87a80"); // Constr 1 []
      expect(encodeTicketAction({ kind: "Withdraw" }).cbor).toBe("d87d80"); // Constr 4 []
    });

    it("round-trips ReferenceAction", () => {
      const a: ReferenceAction = { kind: "BurnReference" };
      expect(decodeReferenceAction(encodeReferenceAction(a).cbor)).toEqual(a);
      expect(encodeReferenceAction(a).cbor).toBe("d87980");
    });

    it("round-trips MintAction with exact constructor indices 0..4", () => {
      const actions: [MintAction, string][] = [
        [{ kind: "CreateEvent" }, "d87980"],
        [{ kind: "BurnLot" }, "d87a80"],
        [{ kind: "MintTicket" }, "d87b80"],
        [{ kind: "RedeemVoucher" }, "d87c80"],
        [{ kind: "BurnTicket" }, "d87d80"],
      ];
      for (const [a, expectedCbor] of actions) {
        const encoded = encodeMintAction(a);
        expect(encoded.cbor).toBe(expectedCbor);
        expect(decodeMintAction(encoded.cbor)).toEqual(a);
      }
    });
  });

  describe("strict decoder rejections", () => {
    it("rejects wrong constructor index", () => {
      const badLot = serializeData(mConStr1([POLICY_ID, 1, 5, 0]), "Mesh");
      expect(() => decodeLotDatum(badLot)).toThrow(CodecError);

      const badMint = serializeData(mConStr(5, []), "Mesh");
      expect(() => decodeMintAction(badMint)).toThrow(CodecError);

      const badEscrowAction = serializeData(mConStr(2, []), "Mesh");
      expect(() => decodeEscrowAction(badEscrowAction)).toThrow(CodecError);
    });

    it("rejects extra or missing fields", () => {
      const tooFew = serializeData(mConStr0([POLICY_ID, 1, 5]), "Mesh");
      const tooMany = serializeData(mConStr0([POLICY_ID, 1, 5, 0, 99]), "Mesh");
      expect(() => decodeLotDatum(tooFew)).toThrow(CodecError);
      expect(() => decodeLotDatum(tooMany)).toThrow(CodecError);

      const extraOnUnit = serializeData(mConStr1([1]), "Mesh"); // CloseLot should have 0 fields
      expect(() => decodeLotAction(extraOnUnit)).toThrow(CodecError);
    });

    it("rejects byte arrays with wrong length (PKH / PolicyId != 28 bytes)", () => {
      const shortPolicy = serializeData(mConStr0(["aabb", 1, 5, 0]), "Mesh");
      expect(() => decodeLotDatum(shortPolicy)).toThrow(CodecError);

      const longPkh = serializeData(mConStr0(["11".repeat(29)]), "Mesh");
      expect(() => decodeLotAction(longPkh)).toThrow(CodecError);
    });

    it("rejects negative integers where non-negative or positive is required", () => {
      const negSold = serializeData(mConStr0([POLICY_ID, 1, 5, -1]), "Mesh");
      expect(() => decodeLotDatum(negSold)).toThrow(CodecError);

      const zeroTicketNumber = serializeData(
        mConStr0([POLICY_ID, PKH_BUYER, 0, 10_000_000n]),
        "Mesh",
      );
      expect(() => decodeEscrowDatum(zeroTicketNumber)).toThrow(CodecError);

      const zeroRedeem = serializeData(mConStr(3, [0]), "Mesh");
      expect(() => decodeTicketAction(zeroRedeem)).toThrow(CodecError);

      const negListPrice = serializeData(mConStr0([-1n]), "Mesh");
      expect(() => decodeTicketAction(negListPrice)).toThrow(CodecError);
    });

    it("rejects invalid Bool and Option encodings", () => {
      // paused = Constr 2 [] instead of 0/1
      const badBool = serializeData(
        mConStr0([PKH_PLATFORM, 250, 0n, 100, mConStr(2, [])]),
        "Mesh",
      );
      expect(() => decodePlatformConfig(badBool)).toThrow(CodecError);

      // listed = Constr 2 [] instead of Some/None
      const badOption = serializeData(
        mConStr0([
          POLICY_ID,
          1,
          PKH_BUYER,
          PKH_ORG,
          mConStr0(["", ""]),
          10_000_000n,
          12_000_000n,
          500,
          1_800_000_000_000,
          1_800_086_400_000,
          mConStr(2, []),
        ]),
        "Mesh",
      );
      expect(() => decodeTicketDatum(badOption)).toThrow(CodecError);
    });

    it("rejects malformed CBOR", () => {
      expect(() => decodeLotDatum("not-valid-hex")).toThrow(CodecError);
      expect(() => decodeEventDatum("ff")).toThrow(CodecError);
    });
  });

  describe("spec/vectors/*.json (on-chain Aiken CBOR assertions)", () => {
    const vectorsDir = resolve(process.cwd(), "..", "spec", "vectors");

    type VectorEntry = { name: string; type: string; value: Record<string, unknown>; cbor: string };

    function loadVectors(filename: string): VectorEntry[] {
      const path = resolve(vectorsDir, filename);
      if (!existsSync(path)) return [];
      const parsed = JSON.parse(readFileSync(path, "utf-8")) as { vectors: VectorEntry[] };
      return parsed.vectors;
    }

    function toPayment(v: Record<string, unknown>) {
      return { kind: "Percentage" as const, bp: Number(v.bp) };
    }

    function toStaffMember(v: Record<string, unknown>) {
      return {
        pkh: String(v.pkh),
        payment: toPayment(v.payment as Record<string, unknown>),
        active: Boolean(v.active),
      };
    }

    function toEventStatus(v: Record<string, unknown>) {
      return String(v.constructor) as EventDatum["status"];
    }

    function toEventDatum(v: Record<string, unknown>): EventDatum {
      const currency = v.currency as Record<string, unknown>;
      return {
        organizer: String(v.organizer),
        eventPolicy: String(v.event_policy),
        currency: { policy: String(currency.policy), name: String(currency.name) },
        ticketPrice: BigInt(v.ticket_price as number),
        maxResaleSurcharge: Number(v.max_resale_surcharge),
        resaleFee: Number(v.resale_fee),
        maxTickets: Number(v.max_tickets),
        lotCount: Number(v.lot_count),
        vouchersPerTicket: Number(v.vouchers_per_ticket),
        staff: (v.staff as Record<string, unknown>[]).map(toStaffMember),
        eventDate: Number(v.event_date),
        distributionDate: Number(v.distribution_date),
        status: toEventStatus(v.status as Record<string, unknown>),
        vouchers: (v.vouchers as string[]).map(String),
      };
    }

    function toPlatformConfig(v: Record<string, unknown>): PlatformConfig {
      return {
        platformPkh: String(v.platform_pkh),
        feeBp: Number(v.fee_bp),
        feeFixed: BigInt(v.fee_fixed as number),
        resaleFeeBp: Number(v.resale_fee_bp),
        paused: Boolean(v.paused),
      };
    }

    function toPlatformSettings(v: Record<string, unknown>): PlatformSettings {
      return { config: toPlatformConfig(v.config as Record<string, unknown>) };
    }

    const eventVectors = loadVectors("event.json");
    it.runIf(eventVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/event.json",
      () => {
        for (const vec of eventVectors) {
          switch (vec.type) {
            case "EventDatum": {
              const val = toEventDatum(vec.value);
              expect(encodeEventDatum(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodeEventDatum(vec.cbor), vec.name).toEqual(val);
              break;
            }
            case "EventStatus": {
              const val = toEventStatus(vec.value);
              expect(encodeEventStatus(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodeEventStatus(vec.cbor), vec.name).toEqual(val);
              break;
            }
            case "StaffMember": {
              const val = toStaffMember(vec.value);
              expect(encodeStaffMember(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodeStaffMember(vec.cbor), vec.name).toEqual(val);
              break;
            }
            case "Payment": {
              const val = toPayment(vec.value);
              expect(encodePayment(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodePayment(vec.cbor), vec.name).toEqual(val);
              break;
            }
            case "Currency": {
              const val: Currency = {
                policy: String(vec.value.policy),
                name: String(vec.value.name),
              };
              expect(encodeCurrency(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodeCurrency(vec.cbor), vec.name).toEqual(val);
              break;
            }
            case "EventAction": {
              const c = String(vec.value.constructor);
              const val: EventAction =
                c === "MarkAbsent"
                  ? { kind: "MarkAbsent", staffPkh: String(vec.value.staff_pkh) }
                  : c === "UpdateVouchers"
                    ? {
                        kind: "UpdateVouchers",
                        vouchers: (vec.value.vouchers as string[]).map(String),
                        amount: Number(vec.value.amount),
                      }
                    : c === "Cancel"
                      ? { kind: "Cancel" }
                      : { kind: "Distribute" };
              expect(encodeEventAction(val).cbor, vec.name).toBe(vec.cbor);
              expect(decodeEventAction(vec.cbor), vec.name).toEqual(val);
              break;
            }
            default:
              throw new Error(`Unhandled vector type ${vec.type} in event.json`);
          }
        }
      },
    );

    const lotVectors = loadVectors("lot.json");
    it.runIf(lotVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/lot.json",
      () => {
        for (const vec of lotVectors) {
          if (vec.type === "LotDatum") {
            const val: LotDatum = {
              eventPolicy: String(vec.value.event_policy),
              first: Number(vec.value.first),
              last: Number(vec.value.last),
              sold: Number(vec.value.sold),
            };
            expect(encodeLotDatum(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodeLotDatum(vec.cbor), vec.name).toEqual(val);
          } else if (vec.type === "LotAction") {
            const val: LotAction =
              vec.value.constructor === "Buy"
                ? { kind: "Buy", buyer: String(vec.value.buyer) }
                : { kind: "CloseLot" };
            expect(encodeLotAction(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodeLotAction(vec.cbor), vec.name).toEqual(val);
          } else {
            throw new Error(`Unhandled vector type ${vec.type} in lot.json`);
          }
        }
      },
    );

    const mintVectors = loadVectors("mint-actions.json");
    it.runIf(mintVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/mint-actions.json",
      () => {
        for (const vec of mintVectors) {
          const val = { kind: String(vec.value.constructor) } as MintAction;
          expect(encodeMintAction(val).cbor, vec.name).toBe(vec.cbor);
          expect(decodeMintAction(vec.cbor), vec.name).toEqual(val);
        }
      },
    );

    const platformVectors = loadVectors("platform-settings.json");
    it.runIf(platformVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/platform-settings.json",
      () => {
        for (const vec of platformVectors) {
          if (vec.type === "PlatformConfig") {
            const val = toPlatformConfig(vec.value);
            expect(encodePlatformConfig(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodePlatformConfig(vec.cbor), vec.name).toEqual(val);
          } else if (vec.type === "PlatformSettings") {
            const val = toPlatformSettings(vec.value);
            expect(encodePlatformSettings(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodePlatformSettings(vec.cbor), vec.name).toEqual(val);
          } else if (vec.type === "SettingsDatum<PlatformSettings>") {
            const current = toPlatformSettings(vec.value.current as Record<string, unknown>);
            const next =
              vec.value.next === null
                ? null
                : toPlatformSettings(vec.value.next as Record<string, unknown>);
            const nextApply =
              vec.value.next_apply === null ? null : Number(vec.value.next_apply);
            const cbor = serializeData(
              settingsDatumToData({
                current: platformSettingsToData(current),
                next: next ? platformSettingsToData(next) : null,
                nextApply,
              }),
              "Mesh",
            );
            expect(cbor, vec.name).toBe(vec.cbor);
          } else {
            throw new Error(`Unhandled vector type ${vec.type} in platform-settings.json`);
          }
        }
      },
    );

    const ticketRefVectors = loadVectors("ticket-reference.json");
    it.runIf(ticketRefVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/ticket-reference.json",
      () => {
        for (const vec of ticketRefVectors) {
          if (vec.type === "ReferenceAction") {
            const val: ReferenceAction = { kind: "BurnReference" };
            expect(encodeReferenceAction(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodeReferenceAction(vec.cbor), vec.name).toEqual(val);
          } else if (vec.type === "Cip68Datum") {
            const entries = vec.value.metadata as [{ bytes: string }, { bytes: string }][];
            const metadata = new Map(entries.map(([k, v]) => [k.bytes, v.bytes]));
            const datum: Cip68Datum = {
              metadata,
              version: Number(vec.value.version),
              extra: mConStr0([]),
            };
            expect(encodeCip68Datum(datum).cbor, vec.name).toBe(vec.cbor);
            const decoded = decodeCip68Datum(vec.cbor);
            expect(decoded.version, vec.name).toBe(datum.version);
            for (const [k, v] of metadata.entries()) {
              expect(decoded.metadata.get(k), vec.name).toEqual({ bytes: v });
            }
          } else {
            throw new Error(`Unhandled vector type ${vec.type} in ticket-reference.json`);
          }
        }
      },
    );

    const ticketVectors = loadVectors("tickets.json");
    it.runIf(ticketVectors.length > 0)(
      "matches every CBOR vector in spec/vectors/tickets.json",
      () => {
        for (const vec of ticketVectors) {
          if (vec.type === "TicketDatum") {
            const c = vec.value.currency as Record<string, unknown>;
            const val: TicketDatum = {
              eventPolicy: String(vec.value.event_policy),
              number: Number(vec.value.number),
              owner: String(vec.value.owner),
              organizer: String(vec.value.organizer),
              currency: { policy: String(c.policy), name: String(c.name) },
              originalPrice: BigInt(vec.value.original_price as number),
              maxPrice: BigInt(vec.value.max_price as number),
              resaleFee: Number(vec.value.resale_fee),
              resaleClose: Number(vec.value.resale_close),
              withdrawFrom: Number(vec.value.withdraw_from),
              listed:
                vec.value.listed === null ? null : BigInt(vec.value.listed as number),
            };
            expect(encodeTicketDatum(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodeTicketDatum(vec.cbor), vec.name).toEqual(val);
          } else if (vec.type === "TicketAction") {
            const ctor = String(vec.value.constructor);
            const val: TicketAction =
              ctor === "List"
                ? { kind: "List", price: BigInt(vec.value.price as number) }
                : ctor === "Unlist"
                  ? { kind: "Unlist" }
                  : ctor === "BuyResale"
                    ? { kind: "BuyResale", buyer: String(vec.value.buyer) }
                    : ctor === "Redeem"
                      ? {
                          kind: "Redeem",
                          code: String(vec.value.code),
                          amount: Number(vec.value.amount),
                        }
                      : { kind: "Withdraw" };
            expect(encodeTicketAction(val).cbor, vec.name).toBe(vec.cbor);
            expect(decodeTicketAction(vec.cbor), vec.name).toEqual(val);
          } else {
            throw new Error(`Unhandled vector type ${vec.type} in tickets.json`);
          }
        }
      },
    );
  });
});
