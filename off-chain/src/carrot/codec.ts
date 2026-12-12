import {
  type Data,
  deserializeDatum,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  serializeData,
} from "@meshsdk/core";
import {
  CarrotError,
  type Currency,
  type EscrowAction,
  type EscrowDatum,
  type EventAction,
  type EventDatum,
  type EventStatus,
  HASH_28_HEX_LENGTH,
  type LotAction,
  type LotDatum,
  type MintAction,
  type Payment,
  type PlatformConfig,
  type PlatformSettings,
  type ReferenceAction,
  type StaffMember,
  type TicketAction,
  type TicketDatum,
} from "zanahoria-shared/domain";

/** Thrown when CBOR or Plutus Data violates the Carrot §5 binary schema. */
export class CodecError extends CarrotError {
  constructor(message: string) {
    super("CODEC_ERROR", message);
  }
}

/** Mesh `Data` together with its canonical CBOR hex representation. */
export type EncodedData = {
  data: Data;
  cbor: string;
};

/** Plutus JSON shape returned by Mesh's `deserializeDatum`. */
export type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
  map?: { k: PlutusJson; v: PlutusJson }[];
};

/** CIP-68 reference datum (label 100, spec §5). */
export type Cip68Datum = {
  /** Keyed by hex-encoded metadata key (preserves insertion order like Aiken `Pairs`). */
  metadata: Map<string, Data>;
  version: number;
  extra: Data;
};

export type DecodedCip68Datum = {
  metadata: Map<string, PlutusJson>;
  version: number;
  extra: PlutusJson;
};

const HEX_EVEN_RE = /^([0-9a-f]{2})*$/;
const HASH_28_RE = new RegExp(`^[0-9a-f]{${HASH_28_HEX_LENGTH}}$`);

function pack(data: Data): EncodedData {
  return { data, cbor: serializeData(data, "Mesh") };
}

function parseCbor(cbor: string, label: string): PlutusJson {
  if (typeof cbor !== "string" || cbor.length === 0 || !HEX_EVEN_RE.test(cbor)) {
    throw new CodecError(`${label}: invalid CBOR hex string`);
  }
  try {
    const parsed = deserializeDatum<PlutusJson>(cbor);
    if (parsed === null || typeof parsed !== "object") {
      throw new CodecError(`${label}: decoded CBOR is not Plutus Data`);
    }
    return parsed;
  } catch (err) {
    if (err instanceof CodecError) throw err;
    throw new CodecError(
      `${label}: failed to deserialize CBOR (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

function readConstr(
  node: PlutusJson | undefined,
  label: string,
): { index: number; fields: PlutusJson[] } {
  if (!node || typeof node !== "object") {
    throw new CodecError(`${label}: expected Constr, got ${typeof node}`);
  }
  const rawIdx = node.constructor;
  if (typeof rawIdx !== "number" && typeof rawIdx !== "bigint") {
    throw new CodecError(`${label}: expected Constr with integer constructor index`);
  }
  const index = Number(rawIdx);
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new CodecError(`${label}: invalid constructor index ${String(rawIdx)}`);
  }
  if (!Array.isArray(node.fields)) {
    throw new CodecError(`${label}: Constr missing fields array`);
  }
  return { index, fields: node.fields };
}

function expectConstr(
  node: PlutusJson | undefined,
  expectedIndex: number,
  expectedFields: number,
  label: string,
): PlutusJson[] {
  const { index, fields } = readConstr(node, label);
  if (index !== expectedIndex) {
    throw new CodecError(
      `${label}: expected constructor ${expectedIndex}, got ${index}`,
    );
  }
  if (fields.length !== expectedFields) {
    throw new CodecError(
      `${label}: expected ${expectedFields} field(s), got ${fields.length}`,
    );
  }
  return fields;
}

function expectBytes(node: PlutusJson | undefined, label: string): string {
  if (!node || typeof node.bytes !== "string" || !HEX_EVEN_RE.test(node.bytes)) {
    throw new CodecError(`${label}: expected hex ByteArray`);
  }
  return node.bytes;
}

function expectHash28(node: PlutusJson | undefined, label: string): string {
  const bytes = expectBytes(node, label);
  if (!HASH_28_RE.test(bytes)) {
    throw new CodecError(
      `${label}: expected 28-byte hash (${HASH_28_HEX_LENGTH} hex chars), got ${bytes.length} chars`,
    );
  }
  return bytes;
}

function expectBigInt(
  node: PlutusJson | undefined,
  label: string,
  min?: bigint,
): bigint {
  if (!node || (typeof node.int !== "number" && typeof node.int !== "bigint")) {
    throw new CodecError(`${label}: expected Int`);
  }
  const value = BigInt(node.int);
  if (min !== undefined && value < min) {
    throw new CodecError(`${label}: expected Int >= ${min}, got ${value}`);
  }
  return value;
}

function expectSafeInt(
  node: PlutusJson | undefined,
  label: string,
  min?: number,
): number {
  const big = expectBigInt(node, label, min !== undefined ? BigInt(min) : undefined);
  const num = Number(big);
  if (!Number.isSafeInteger(num)) {
    throw new CodecError(`${label}: integer ${big} out of safe JS range`);
  }
  return num;
}

function expectBool(node: PlutusJson | undefined, label: string): boolean {
  const { index, fields } = readConstr(node, label);
  if (fields.length !== 0 || (index !== 0 && index !== 1)) {
    throw new CodecError(`${label}: expected Bool (Constr 0 [] or Constr 1 [])`);
  }
  return index === 1;
}

function expectList(node: PlutusJson | undefined, label: string): PlutusJson[] {
  if (!node || !Array.isArray(node.list)) {
    throw new CodecError(`${label}: expected List`);
  }
  return node.list;
}

function expectOption<T>(
  node: PlutusJson | undefined,
  label: string,
  decodeInner: (inner: PlutusJson) => T,
): T | null {
  const { index, fields } = readConstr(node, label);
  if (index === 0) {
    if (fields.length !== 1) {
      throw new CodecError(`${label}: Some must have exactly 1 field`);
    }
    return decodeInner(fields[0]!);
  }
  if (index === 1) {
    if (fields.length !== 0) {
      throw new CodecError(`${label}: None must have 0 fields`);
    }
    return null;
  }
  throw new CodecError(`${label}: expected Option (Constr 0 or 1), got ${index}`);
}

function boolData(value: boolean): Data {
  return value ? mConStr1([]) : mConStr0([]);
}

function optionData<T>(value: T | null, encodeInner: (v: T) => Data): Data {
  return value === null ? mConStr1([]) : mConStr0([encodeInner(value)]);
}

// ---------------------------------------------------------------------------
// Currency
// ---------------------------------------------------------------------------

export function currencyToData(c: Currency): Data {
  return mConStr0([c.policy, c.name]);
}

export function encodeCurrency(c: Currency): EncodedData {
  return pack(currencyToData(c));
}

export function decodeCurrencyJson(node: PlutusJson): Currency {
  const [policyNode, nameNode] = expectConstr(node, 0, 2, "Currency");
  const policy = expectBytes(policyNode, "Currency.policy");
  if (policy !== "" && !HASH_28_RE.test(policy)) {
    throw new CodecError(
      `Currency.policy: expected empty string (ADA) or 28-byte PolicyId, got ${policy.length} chars`,
    );
  }
  const name = expectBytes(nameNode, "Currency.name");
  return { policy, name };
}

export function decodeCurrency(cbor: string): Currency {
  return decodeCurrencyJson(parseCbor(cbor, "Currency"));
}

// ---------------------------------------------------------------------------
// Payment & StaffMember
// ---------------------------------------------------------------------------

export function paymentToData(p: Payment): Data {
  switch (p.kind) {
    case "Percentage":
      return mConStr0([p.bp]);
  }
}

export function encodePayment(p: Payment): EncodedData {
  return pack(paymentToData(p));
}

export function decodePaymentJson(node: PlutusJson): Payment {
  const { index, fields } = readConstr(node, "Payment");
  if (index === 0) {
    if (fields.length !== 1) {
      throw new CodecError("Payment.Percentage: expected 1 field");
    }
    return { kind: "Percentage", bp: expectSafeInt(fields[0], "Payment.bp", 0) };
  }
  throw new CodecError(`Payment: unknown constructor index ${index}`);
}

export function decodePayment(cbor: string): Payment {
  return decodePaymentJson(parseCbor(cbor, "Payment"));
}

export function staffMemberToData(s: StaffMember): Data {
  return mConStr0([s.pkh, paymentToData(s.payment), boolData(s.active)]);
}

export function encodeStaffMember(s: StaffMember): EncodedData {
  return pack(staffMemberToData(s));
}

export function decodeStaffMemberJson(node: PlutusJson): StaffMember {
  const [pkhNode, paymentNode, activeNode] = expectConstr(node, 0, 3, "StaffMember");
  return {
    pkh: expectHash28(pkhNode, "StaffMember.pkh"),
    payment: decodePaymentJson(paymentNode!),
    active: expectBool(activeNode, "StaffMember.active"),
  };
}

export function decodeStaffMember(cbor: string): StaffMember {
  return decodeStaffMemberJson(parseCbor(cbor, "StaffMember"));
}

// ---------------------------------------------------------------------------
// EventStatus
// ---------------------------------------------------------------------------

export function eventStatusToData(status: EventStatus): Data {
  switch (status) {
    case "OnSale":
      return mConStr0([]);
    case "Cancelled":
      return mConStr1([]);
    case "Distributing":
      return mConStr2([]);
  }
}

export function encodeEventStatus(status: EventStatus): EncodedData {
  return pack(eventStatusToData(status));
}

export function decodeEventStatusJson(node: PlutusJson): EventStatus {
  const { index, fields } = readConstr(node, "EventStatus");
  if (fields.length !== 0) {
    throw new CodecError(`EventStatus: expected 0 fields, got ${fields.length}`);
  }
  if (index === 0) return "OnSale";
  if (index === 1) return "Cancelled";
  if (index === 2) return "Distributing";
  throw new CodecError(`EventStatus: unknown constructor index ${index}`);
}

export function decodeEventStatus(cbor: string): EventStatus {
  return decodeEventStatusJson(parseCbor(cbor, "EventStatus"));
}

// ---------------------------------------------------------------------------
// EventDatum & EventAction
// ---------------------------------------------------------------------------

export function eventDatumToData(d: EventDatum): Data {
  return mConStr0([
    d.organizer,
    d.eventPolicy,
    currencyToData(d.currency),
    d.ticketPrice,
    d.maxResaleSurcharge,
    d.resaleFee,
    d.maxTickets,
    d.lotCount,
    d.vouchersPerTicket,
    d.staff.map(staffMemberToData),
    d.eventDate,
    d.distributionDate,
    eventStatusToData(d.status),
    d.vouchers,
  ]);
}

export function encodeEventDatum(d: EventDatum): EncodedData {
  return pack(eventDatumToData(d));
}

export function decodeEventDatumJson(node: PlutusJson): EventDatum {
  const f = expectConstr(node, 0, 14, "EventDatum");
  return {
    organizer: expectHash28(f[0], "EventDatum.organizer"),
    eventPolicy: expectHash28(f[1], "EventDatum.eventPolicy"),
    currency: decodeCurrencyJson(f[2]!),
    ticketPrice: expectBigInt(f[3], "EventDatum.ticketPrice", 0n),
    maxResaleSurcharge: expectSafeInt(f[4], "EventDatum.maxResaleSurcharge", 0),
    resaleFee: expectSafeInt(f[5], "EventDatum.resaleFee", 0),
    maxTickets: expectSafeInt(f[6], "EventDatum.maxTickets", 1),
    lotCount: expectSafeInt(f[7], "EventDatum.lotCount", 1),
    vouchersPerTicket: expectSafeInt(f[8], "EventDatum.vouchersPerTicket", 0),
    staff: expectList(f[9], "EventDatum.staff").map(decodeStaffMemberJson),
    eventDate: expectSafeInt(f[10], "EventDatum.eventDate", 0),
    distributionDate: expectSafeInt(f[11], "EventDatum.distributionDate", 0),
    status: decodeEventStatusJson(f[12]!),
    vouchers: expectList(f[13], "EventDatum.vouchers").map((code, i) =>
      expectBytes(code, `EventDatum.vouchers[${i}]`),
    ),
  };
}

export function decodeEventDatum(cbor: string): EventDatum {
  return decodeEventDatumJson(parseCbor(cbor, "EventDatum"));
}

export function eventActionToData(a: EventAction): Data {
  switch (a.kind) {
    case "MarkAbsent":
      return mConStr0([a.staffPkh]);
    case "UpdateVouchers":
      return mConStr1([a.vouchers, a.amount]);
    case "Cancel":
      return mConStr2([]);
    case "Distribute":
      return mConStr(3, []);
  }
}

export function encodeEventAction(a: EventAction): EncodedData {
  return pack(eventActionToData(a));
}

export function decodeEventAction(cbor: string): EventAction {
  const { index, fields } = readConstr(parseCbor(cbor, "EventAction"), "EventAction");
  switch (index) {
    case 0:
      if (fields.length !== 1) throw new CodecError("EventAction.MarkAbsent: expected 1 field");
      return { kind: "MarkAbsent", staffPkh: expectHash28(fields[0], "MarkAbsent.staffPkh") };
    case 1:
      if (fields.length !== 2) throw new CodecError("EventAction.UpdateVouchers: expected 2 fields");
      return {
        kind: "UpdateVouchers",
        vouchers: expectList(fields[0], "UpdateVouchers.vouchers").map((code, i) =>
          expectBytes(code, `UpdateVouchers.vouchers[${i}]`),
        ),
        amount: expectSafeInt(fields[1], "UpdateVouchers.amount", 0),
      };
    case 2:
      if (fields.length !== 0) throw new CodecError("EventAction.Cancel: expected 0 fields");
      return { kind: "Cancel" };
    case 3:
      if (fields.length !== 0) throw new CodecError("EventAction.Distribute: expected 0 fields");
      return { kind: "Distribute" };
    default:
      throw new CodecError(`EventAction: unknown constructor index ${index}`);
  }
}

// ---------------------------------------------------------------------------
// LotDatum & LotAction
// ---------------------------------------------------------------------------

export function lotDatumToData(d: LotDatum): Data {
  return mConStr0([d.eventPolicy, d.first, d.last, d.sold]);
}

export function encodeLotDatum(d: LotDatum): EncodedData {
  return pack(lotDatumToData(d));
}

export function decodeLotDatumJson(node: PlutusJson): LotDatum {
  const f = expectConstr(node, 0, 4, "LotDatum");
  return {
    eventPolicy: expectHash28(f[0], "LotDatum.eventPolicy"),
    first: expectSafeInt(f[1], "LotDatum.first", 1),
    last: expectSafeInt(f[2], "LotDatum.last", 1),
    sold: expectSafeInt(f[3], "LotDatum.sold", 0),
  };
}

export function decodeLotDatum(cbor: string): LotDatum {
  return decodeLotDatumJson(parseCbor(cbor, "LotDatum"));
}

export function lotActionToData(a: LotAction): Data {
  switch (a.kind) {
    case "Buy":
      return mConStr0([a.buyer]);
    case "CloseLot":
      return mConStr1([]);
  }
}

export function encodeLotAction(a: LotAction): EncodedData {
  return pack(lotActionToData(a));
}

export function decodeLotAction(cbor: string): LotAction {
  const { index, fields } = readConstr(parseCbor(cbor, "LotAction"), "LotAction");
  switch (index) {
    case 0:
      if (fields.length !== 1) throw new CodecError("LotAction.Buy: expected 1 field");
      return { kind: "Buy", buyer: expectHash28(fields[0], "LotAction.Buy.buyer") };
    case 1:
      if (fields.length !== 0) throw new CodecError("LotAction.CloseLot: expected 0 fields");
      return { kind: "CloseLot" };
    default:
      throw new CodecError(`LotAction: unknown constructor index ${index}`);
  }
}

// ---------------------------------------------------------------------------
// EscrowDatum & EscrowAction
// ---------------------------------------------------------------------------

export function escrowDatumToData(d: EscrowDatum): Data {
  return mConStr0([d.eventPolicy, d.buyer, d.number, d.amount]);
}

export function encodeEscrowDatum(d: EscrowDatum): EncodedData {
  return pack(escrowDatumToData(d));
}

export function decodeEscrowDatumJson(node: PlutusJson): EscrowDatum {
  const f = expectConstr(node, 0, 4, "EscrowDatum");
  return {
    eventPolicy: expectHash28(f[0], "EscrowDatum.eventPolicy"),
    buyer: expectHash28(f[1], "EscrowDatum.buyer"),
    number: expectSafeInt(f[2], "EscrowDatum.number", 1),
    amount: expectBigInt(f[3], "EscrowDatum.amount", 0n),
  };
}

export function decodeEscrowDatum(cbor: string): EscrowDatum {
  return decodeEscrowDatumJson(parseCbor(cbor, "EscrowDatum"));
}

export function escrowActionToData(a: EscrowAction): Data {
  switch (a.kind) {
    case "Release":
      return mConStr0([]);
    case "Refund":
      return mConStr1([]);
  }
}

export function encodeEscrowAction(a: EscrowAction): EncodedData {
  return pack(escrowActionToData(a));
}

export function decodeEscrowAction(cbor: string): EscrowAction {
  const { index, fields } = readConstr(parseCbor(cbor, "EscrowAction"), "EscrowAction");
  if (fields.length !== 0) {
    throw new CodecError(`EscrowAction: expected 0 fields, got ${fields.length}`);
  }
  if (index === 0) return { kind: "Release" };
  if (index === 1) return { kind: "Refund" };
  throw new CodecError(`EscrowAction: unknown constructor index ${index}`);
}

// ---------------------------------------------------------------------------
// TicketDatum & TicketAction
// ---------------------------------------------------------------------------

export function ticketDatumToData(d: TicketDatum): Data {
  return mConStr0([
    d.eventPolicy,
    d.number,
    d.owner,
    d.organizer,
    currencyToData(d.currency),
    d.originalPrice,
    d.maxPrice,
    d.resaleFee,
    d.resaleClose,
    d.withdrawFrom,
    optionData(d.listed, (p) => p),
  ]);
}

export function encodeTicketDatum(d: TicketDatum): EncodedData {
  return pack(ticketDatumToData(d));
}

export function decodeTicketDatumJson(node: PlutusJson): TicketDatum {
  const f = expectConstr(node, 0, 11, "TicketDatum");
  return {
    eventPolicy: expectHash28(f[0], "TicketDatum.eventPolicy"),
    number: expectSafeInt(f[1], "TicketDatum.number", 1),
    owner: expectHash28(f[2], "TicketDatum.owner"),
    organizer: expectHash28(f[3], "TicketDatum.organizer"),
    currency: decodeCurrencyJson(f[4]!),
    originalPrice: expectBigInt(f[5], "TicketDatum.originalPrice", 0n),
    maxPrice: expectBigInt(f[6], "TicketDatum.maxPrice", 0n),
    resaleFee: expectSafeInt(f[7], "TicketDatum.resaleFee", 0),
    resaleClose: expectSafeInt(f[8], "TicketDatum.resaleClose", 0),
    withdrawFrom: expectSafeInt(f[9], "TicketDatum.withdrawFrom", 0),
    listed: expectOption(f[10], "TicketDatum.listed", (inner) =>
      expectBigInt(inner, "TicketDatum.listed.Some", 0n),
    ),
  };
}

export function decodeTicketDatum(cbor: string): TicketDatum {
  return decodeTicketDatumJson(parseCbor(cbor, "TicketDatum"));
}

export function ticketActionToData(a: TicketAction): Data {
  switch (a.kind) {
    case "List":
      return mConStr0([a.price]);
    case "Unlist":
      return mConStr1([]);
    case "BuyResale":
      return mConStr2([a.buyer]);
    case "Redeem":
      return mConStr(3, [a.code, a.amount]);
    case "Withdraw":
      return mConStr(4, []);
  }
}

export function encodeTicketAction(a: TicketAction): EncodedData {
  return pack(ticketActionToData(a));
}

export function decodeTicketAction(cbor: string): TicketAction {
  const { index, fields } = readConstr(parseCbor(cbor, "TicketAction"), "TicketAction");
  switch (index) {
    case 0:
      if (fields.length !== 1) throw new CodecError("TicketAction.List: expected 1 field");
      return { kind: "List", price: expectBigInt(fields[0], "TicketAction.List.price", 0n) };
    case 1:
      if (fields.length !== 0) throw new CodecError("TicketAction.Unlist: expected 0 fields");
      return { kind: "Unlist" };
    case 2:
      if (fields.length !== 1) throw new CodecError("TicketAction.BuyResale: expected 1 field");
      return { kind: "BuyResale", buyer: expectHash28(fields[0], "TicketAction.BuyResale.buyer") };
    case 3:
      if (fields.length !== 2) throw new CodecError("TicketAction.Redeem: expected 2 fields");
      return {
        kind: "Redeem",
        code: expectBytes(fields[0], "TicketAction.Redeem.code"),
        amount: expectSafeInt(fields[1], "TicketAction.Redeem.amount", 1),
      };
    case 4:
      if (fields.length !== 0) throw new CodecError("TicketAction.Withdraw: expected 0 fields");
      return { kind: "Withdraw" };
    default:
      throw new CodecError(`TicketAction: unknown constructor index ${index}`);
  }
}

// ---------------------------------------------------------------------------
// ReferenceAction & MintAction
// ---------------------------------------------------------------------------

export function referenceActionToData(a: ReferenceAction): Data {
  switch (a.kind) {
    case "BurnReference":
      return mConStr0([]);
  }
}

export function encodeReferenceAction(a: ReferenceAction): EncodedData {
  return pack(referenceActionToData(a));
}

export function decodeReferenceAction(cbor: string): ReferenceAction {
  expectConstr(parseCbor(cbor, "ReferenceAction"), 0, 0, "ReferenceAction");
  return { kind: "BurnReference" };
}

export function mintActionToData(a: MintAction): Data {
  switch (a.kind) {
    case "CreateEvent":
      return mConStr0([]);
    case "BurnLot":
      return mConStr1([]);
    case "MintTicket":
      return mConStr2([]);
    case "RedeemVoucher":
      return mConStr(3, []);
    case "BurnTicket":
      return mConStr(4, []);
  }
}

export function encodeMintAction(a: MintAction): EncodedData {
  return pack(mintActionToData(a));
}

export function decodeMintAction(cbor: string): MintAction {
  const { index, fields } = readConstr(parseCbor(cbor, "MintAction"), "MintAction");
  if (fields.length !== 0) {
    throw new CodecError(`MintAction: expected 0 fields, got ${fields.length}`);
  }
  switch (index) {
    case 0:
      return { kind: "CreateEvent" };
    case 1:
      return { kind: "BurnLot" };
    case 2:
      return { kind: "MintTicket" };
    case 3:
      return { kind: "RedeemVoucher" };
    case 4:
      return { kind: "BurnTicket" };
    default:
      throw new CodecError(`MintAction: unknown constructor index ${index}`);
  }
}

// ---------------------------------------------------------------------------
// PlatformConfig & PlatformSettings
// ---------------------------------------------------------------------------

export function platformConfigToData(c: PlatformConfig): Data {
  return mConStr0([
    c.platformPkh,
    c.feeBp,
    c.feeFixed,
    c.resaleFeeBp,
    boolData(c.paused),
  ]);
}

export function encodePlatformConfig(c: PlatformConfig): EncodedData {
  return pack(platformConfigToData(c));
}

export function decodePlatformConfigJson(node: PlutusJson): PlatformConfig {
  const f = expectConstr(node, 0, 5, "PlatformConfig");
  return {
    platformPkh: expectHash28(f[0], "PlatformConfig.platformPkh"),
    feeBp: expectSafeInt(f[1], "PlatformConfig.feeBp", 0),
    feeFixed: expectBigInt(f[2], "PlatformConfig.feeFixed", 0n),
    resaleFeeBp: expectSafeInt(f[3], "PlatformConfig.resaleFeeBp", 0),
    paused: expectBool(f[4], "PlatformConfig.paused"),
  };
}

export function decodePlatformConfig(cbor: string): PlatformConfig {
  return decodePlatformConfigJson(parseCbor(cbor, "PlatformConfig"));
}

export function platformSettingsToData(s: PlatformSettings): Data {
  return mConStr0([platformConfigToData(s.config)]);
}

export function encodePlatformSettings(s: PlatformSettings): EncodedData {
  return pack(platformSettingsToData(s));
}

export function decodePlatformSettingsJson(node: PlutusJson): PlatformSettings {
  const [configNode] = expectConstr(node, 0, 1, "PlatformSettings");
  return { config: decodePlatformConfigJson(configNode!) };
}

export function decodePlatformSettings(cbor: string): PlatformSettings {
  return decodePlatformSettingsJson(parseCbor(cbor, "PlatformSettings"));
}

// ---------------------------------------------------------------------------
// Cip68Datum
// ---------------------------------------------------------------------------

export function cip68DatumToData(d: Cip68Datum): Data {
  return mConStr0([d.metadata, d.version, d.extra]);
}

export function encodeCip68Datum(d: Cip68Datum): EncodedData {
  return pack(cip68DatumToData(d));
}

export function decodeCip68DatumJson(node: PlutusJson): DecodedCip68Datum {
  const [metaNode, versionNode, extraNode] = expectConstr(node, 0, 3, "Cip68Datum");
  if (!metaNode || !Array.isArray(metaNode.map)) {
    throw new CodecError("Cip68Datum.metadata: expected Map (Pairs<ByteArray, Data>)");
  }
  const metadata = new Map<string, PlutusJson>();
  for (const entry of metaNode.map) {
    const key = expectBytes(entry.k, "Cip68Datum.metadata key");
    metadata.set(key, entry.v);
  }
  const version = expectSafeInt(versionNode, "Cip68Datum.version", 0);
  if (extraNode === undefined) {
    throw new CodecError("Cip68Datum.extra: missing");
  }
  return { metadata, version, extra: extraNode };
}

export function decodeCip68Datum(cbor: string): DecodedCip68Datum {
  return decodeCip68DatumJson(parseCbor(cbor, "Cip68Datum"));
}
