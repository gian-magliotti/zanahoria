import {
  type BuiltTx,
  guard,
  mint,
  type NetworkInput,
  output,
  spend,
  toUtxo,
  TxBuilder,
  type TxPart,
  type TxWallet,
  type Utxo,
  type UtxoInput,
  validity,
} from "@meshsdk/core";
import {
  ADA_CURRENCY,
  type CreateEventInput,
  DEFAULT_VOUCHER_CODE,
  createEventInputSchema,
  EVENT_TOKEN_NAME,
  type EventDatum,
  LOT_TOKEN_NAME,
  type LotDatum,
  type PolicyId,
  ValidationError,
} from "zanahoria-shared/domain";

import { chainTime } from "../../settings.js";
import { type ChainProvider, LANGUAGE_VERSION } from "../blueprint.js";
import { protectReferenceScriptsWallet } from "./payer.js";
import {
  eventDatumToData,
  lotDatumToData,
  mintActionToData,
} from "../codec.js";
import type { OutRef } from "../deployment.js";
import { defaultLotCount, lotRanges } from "../formulas.js";
import type { ResolvedScripts } from "../scripts.js";

/** Maximum recommended tx size before hitting Cardano's 16 384-byte limit (EC-L3-04). */
export const MAX_SAFE_TX_BYTES = 15_360;

/** Default validity window (5 minutes) capped strictly before `eventDate`. */
const CREATE_EVENT_TTL_MS = 300_000;

export type SeedCandidate = {
  readonly txHash: string;
  readonly outputIndex: number;
  readonly value: Readonly<Record<string, bigint>>;
  readonly script?: unknown;
};

/**
 * Select an ADA-only UTxO, leaving the collateral alone (EC-L3-13) unless it is
 * the only one: spending it is valid, the wallet just has to set another apart.
 * Prefers UTxOs with at least 2 ADA.
 */
export function selectEventSeed<T extends SeedCandidate>(
  utxos: readonly T[],
  collateralRefs: readonly OutRef[] = [],
): T {
  const collateralSet = new Set(
    collateralRefs.map((c) => `${c.txHash}#${c.outputIndex}`),
  );
  const adaOnly = utxos.filter(
    (u) =>
      u.script === undefined &&
      Object.keys(u.value).every((unit) => unit === "lovelace"),
  );
  const free = adaOnly.filter(
    (u) => !collateralSet.has(`${u.txHash}#${u.outputIndex}`),
  );
  const eligible = free.length > 0 ? free : adaOnly;
  if (eligible.length === 0) {
    throw new ValidationError(
      "No eligible ADA-only UTxO found to seed CreateEvent (EC-L3-13).",
    );
  }
  const preferred = eligible.find((u) => (u.value.lovelace ?? 0n) >= 2_000_000n);
  return preferred ?? eligible[0]!;
}

export type CreateEventPartsInput = {
  input: CreateEventInput;
  seed: Utxo;
  scripts: ResolvedScripts;
  validUntil: number;
  /** Attach the per-event policy as a reference script on the event UTxO (X-4). Default: true. */
  attachEventPolicyRef?: boolean;
  /** Bypass Zod validation (used only for negative on-chain rejection tests). */
  skipValidation?: boolean;
  /** Override computed lot ranges (used only for negative on-chain rejection tests). */
  overrideLotRanges?: { first: number; last: number }[];
};

export type CreateEventPartsResult = {
  parts: TxPart[];
  eventPolicy: PolicyId;
  eventDatum: EventDatum;
  lotDatums: LotDatum[];
};

/**
 * Pure builder producing the Mesh 2 `TxPart[]` for `CreateEvent` (spec §7.1 / §9).
 */
export function buildCreateEventParts(
  params: CreateEventPartsInput,
): CreateEventPartsResult {
  let validated: CreateEventInput;
  if (params.skipValidation) {
    validated = params.input;
  } else {
    const parsed = createEventInputSchema.safeParse(params.input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    validated = parsed.data;
  }

  const lotCount =
    validated.lotCount ?? defaultLotCount(validated.maxTickets);
  const ranges =
    params.overrideLotRanges ?? lotRanges(validated.maxTickets, lotCount);

  const policy = params.scripts.eventPolicyFor({
    txHash: params.seed.txHash,
    outputIndex: params.seed.outputIndex,
  });
  const E = policy.policyId;

  const eventDatum: EventDatum = {
    organizer: validated.organizer,
    eventPolicy: E,
    currency: validated.currency ?? ADA_CURRENCY,
    ticketPrice: validated.ticketPrice,
    maxResaleSurcharge: validated.maxResaleSurcharge,
    resaleFee: validated.resaleFee,
    maxTickets: validated.maxTickets,
    lotCount: ranges.length,
    vouchersPerTicket: validated.vouchersPerTicket,
    staff: validated.staff.map((s) => ({
      pkh: s.pkh,
      payment: { ...s.payment },
      active: true,
    })),
    eventDate: validated.eventDate,
    distributionDate: validated.distributionDate,
    status: "OnSale",
    vouchers:
      validated.vouchers ?? (validated.vouchersPerTicket === 0 ? [] : [DEFAULT_VOUCHER_CODE]),
  };

  const lotDatums: LotDatum[] = ranges.map((r) => ({
    eventPolicy: E,
    first: r.first,
    last: r.last,
    sold: 0,
  }));

  const attachRef = params.attachEventPolicyRef ?? true;
  const eventOutput = output({
    address: params.scripts.event.address,
    value: { [E + EVENT_TOKEN_NAME]: 1n },
    datum: { type: "inline", data: eventDatumToData(eventDatum) },
    ...(attachRef
      ? { scriptRef: { code: policy.code, version: LANGUAGE_VERSION } }
      : {}),
    label: "event",
  });

  const lotOutputs = lotDatums.map((lot, index) =>
    output({
      address: params.scripts.lot.address,
      value: { [E + LOT_TOKEN_NAME]: 1n },
      datum: { type: "inline", data: lotDatumToData(lot) },
      label: `lot-${index}`,
    }),
  );

  const parts: TxPart[] = [
    spend.pubKey({ utxo: params.seed, label: "seed" }),
    mint.plutus({
      script: { code: policy.code, version: LANGUAGE_VERSION },
      redeemer: { data: mintActionToData({ kind: "CreateEvent" }) },
      assets: {
        [EVENT_TOKEN_NAME]: 1n,
        [LOT_TOKEN_NAME]: BigInt(ranges.length),
      },
    }),
    eventOutput,
    ...lotOutputs,
    guard.pubKey({ keyHash: validated.organizer }),
    validity({ until: params.validUntil }),
  ];

  return {
    parts,
    eventPolicy: E,
    eventDatum,
    lotDatums,
  };
}

export type BuildCreateEventTxResult = {
  built: BuiltTx;
  eventPolicy: PolicyId;
  txBytes: number;
  eventDatum: EventDatum;
  lotDatums: LotDatum[];
};

/**
 * Build an unsigned `CreateEvent` transaction using Mesh 2 `TxBuilder`.
 * Selects an ADA-only seed UTxO, attaches the event policy
 * reference script on the event UTxO (X-4), and verifies the tx stays under
 * 15 KB (EC-L3-04).
 */
export async function buildCreateEventTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventInput: CreateEventInput;
  now?: number;
  attachEventPolicyRef?: boolean;
  skipValidation?: boolean;
  overrideLotRanges?: { first: number; last: number }[];
}): Promise<BuildCreateEventTxResult> {
  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const safeWallet = protectReferenceScriptsWallet(input.wallet);
  const { utxos } = await builder.readPayer(safeWallet);
  const walletWithCollateral = safeWallet as TxWallet & {
    getCollateral?: () => Promise<readonly UtxoInput[] | undefined>;
  };
  // It is only asked for to leave it alone: some wallets fail when there is none.
  const rawCollateral = (await walletWithCollateral.getCollateral?.().catch(() => undefined)) ?? [];
  const collateralRefs: OutRef[] = rawCollateral.map((c) => {
    const u = toUtxo(c);
    return { txHash: u.txHash, outputIndex: u.outputIndex };
  });
  const seed = selectEventSeed(utxos, collateralRefs);

  const now = input.now ?? (await chainTime(input.provider));
  const validUntil = Math.min(
    input.eventInput.eventDate - 1_000,
    now + CREATE_EVENT_TTL_MS,
  );
  if (!input.skipValidation && validUntil <= now) {
    throw new ValidationError("eventDate must be in the future (before(event_date))");
  }

  const { parts, eventPolicy, eventDatum, lotDatums } = buildCreateEventParts({
    input: input.eventInput,
    seed,
    scripts: input.scripts,
    validUntil,
    attachEventPolicyRef: input.attachEventPolicyRef,
    skipValidation: input.skipValidation,
    overrideLotRanges: input.overrideLotRanges,
  });

  const built = await builder.build(parts, { payer: safeWallet });
  const txBytes = built.tx.length / 2;
  if (txBytes > MAX_SAFE_TX_BYTES) {
    throw new ValidationError(
      `CreateEvent transaction size (${txBytes} bytes) exceeds safe limit (${MAX_SAFE_TX_BYTES} bytes).`,
    );
  }

  return {
    built,
    eventPolicy,
    txBytes,
    eventDatum,
    lotDatums,
  };
}
