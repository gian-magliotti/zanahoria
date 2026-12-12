import {
  BP,
  type Bp,
  CIP68_REFERENCE_LABEL,
  CIP68_USER_LABEL,
  DEFAULT_MAX_LOTS,
  type Lovelace,
  MAX_LOTS,
  type PlatformConfig,
  type StaffMember,
  ValidationError,
  type VerificationKeyHash,
} from "zanahoria-shared/domain";

import { hexToUtf8, utf8ToHex } from "./bytes.js";

const BP_BIG = BigInt(BP);

/** `default_lot_count(max) = min(10, max)` (spec §8). */
export function defaultLotCount(maxTickets: number): number {
  if (!Number.isInteger(maxTickets) || maxTickets < 1) {
    throw new ValidationError("maxTickets must be an integer >= 1");
  }
  return Math.min(DEFAULT_MAX_LOTS, maxTickets);
}

/**
 * Partition `1..maxTickets` across `lotCount` lots in output order (spec §8).
 * `base = floor(max / K)`, `extra = max % K`, lot `i` gets `base + (i < extra ? 1 : 0)`.
 */
export function lotRanges(
  maxTickets: number,
  lotCount: number,
): { first: number; last: number }[] {
  if (!Number.isInteger(maxTickets) || maxTickets < 1) {
    throw new ValidationError("maxTickets must be an integer >= 1");
  }
  const maxK = Math.min(maxTickets, MAX_LOTS);
  if (!Number.isInteger(lotCount) || lotCount < 1 || lotCount > maxK) {
    throw new ValidationError(`lotCount must be in [1, ${maxK}]`);
  }

  const base = Math.floor(maxTickets / lotCount);
  const extra = maxTickets % lotCount;
  const ranges: { first: number; last: number }[] = [];
  let cursor = 1;
  for (let i = 0; i < lotCount; i++) {
    const size = base + (i < extra ? 1 : 0);
    ranges.push({ first: cursor, last: cursor + size - 1 });
    cursor += size;
  }
  return ranges;
}

/** `max_price(ev) = ticket_price * (BP + max_resale_surcharge) / BP` (spec §8). */
export function maxPrice(
  ticketPrice: Lovelace,
  maxResaleSurcharge: Bp,
): Lovelace {
  if (ticketPrice < 0n) throw new ValidationError("ticketPrice must be >= 0");
  if (!Number.isInteger(maxResaleSurcharge) || maxResaleSurcharge < 0) {
    throw new ValidationError("maxResaleSurcharge must be an integer >= 0");
  }
  return (ticketPrice * BigInt(BP + maxResaleSurcharge)) / BP_BIG;
}

/** `platform_fee(price) = fee_fixed + price * fee_bp / BP` (spec §8). */
export function platformFee(
  price: Lovelace,
  config: Pick<PlatformConfig, "feeFixed" | "feeBp">,
): Lovelace {
  if (price < 0n) throw new ValidationError("price must be >= 0");
  if (config.feeFixed < 0n) throw new ValidationError("feeFixed must be >= 0");
  if (!Number.isInteger(config.feeBp) || config.feeBp < 0 || config.feeBp > BP) {
    throw new ValidationError(`feeBp must be in [0, ${BP}]`);
  }
  return config.feeFixed + (price * BigInt(config.feeBp)) / BP_BIG;
}

/**
 * Resale fees computed on the ticket's **original** price (spec §8, D-4):
 *   organizer = original_price * resale_fee / BP
 *   platform  = original_price * resale_fee_bp / BP
 */
export function resaleFees(
  originalPrice: Lovelace,
  resaleFeeBp: Bp,
  platformResaleFeeBp: Bp,
): { organizerFee: Lovelace; platformFee: Lovelace } {
  if (originalPrice < 0n) throw new ValidationError("originalPrice must be >= 0");
  return {
    organizerFee: (originalPrice * BigInt(resaleFeeBp)) / BP_BIG,
    platformFee: (originalPrice * BigInt(platformResaleFeeBp)) / BP_BIG,
  };
}

export type ReleaseSharesResult = {
  organizerShare: Lovelace;
  staffShares: { pkh: VerificationKeyHash; amount: Lovelace }[];
  /** Aggregated required payout per PKH, omitting zero-amount entries (§7.0, X-6). */
  aggregatedByPkh: Map<VerificationKeyHash, Lovelace>;
};

/**
 * Escrow release split (spec §7.6 / §8, D-3):
 *   active staff `s`: `total * s.bp / BP` (floor division)
 *   organizer: `total - Σ activeShares` (absent staff and rounding go to organizer)
 */
export function releaseShares(
  total: Lovelace,
  staff: readonly StaffMember[],
  organizerPkh: VerificationKeyHash,
): ReleaseSharesResult {
  if (total < 0n) throw new ValidationError("total must be >= 0");

  const staffShares: { pkh: VerificationKeyHash; amount: Lovelace }[] = [];
  const aggregatedByPkh = new Map<VerificationKeyHash, Lovelace>();
  let staffSum = 0n;

  for (const member of staff) {
    if (!member.active) continue;
    const amount = (total * BigInt(member.payment.bp)) / BP_BIG;
    staffSum += amount;
    staffShares.push({ pkh: member.pkh, amount });
    if (amount > 0n) {
      aggregatedByPkh.set(
        member.pkh,
        (aggregatedByPkh.get(member.pkh) ?? 0n) + amount,
      );
    }
  }

  const organizerShare = total - staffSum;
  if (organizerShare > 0n) {
    aggregatedByPkh.set(
      organizerPkh,
      (aggregatedByPkh.get(organizerPkh) ?? 0n) + organizerShare,
    );
  }

  return { organizerShare, staffShares, aggregatedByPkh };
}

function asciiDecimalHex(n: number): string {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new ValidationError("Ticket number must be a safe integer >= 1");
  }
  return utf8ToHex(String(n));
}

function parseAsciiPositiveInt(hexSuffix: string): number | null {
  if (hexSuffix.length === 0 || hexSuffix.length % 2 !== 0) return null;
  if (!/^[0-9a-f]+$/.test(hexSuffix)) return null;
  let ascii: string;
  try {
    ascii = hexToUtf8(hexSuffix);
  } catch {
    return null;
  }
  // Reject leading zeros ("0", "024") and non-digits (EC-L2-01)
  if (!/^[1-9][0-9]*$/.test(ascii)) return null;
  const num = Number(ascii);
  return Number.isSafeInteger(num) ? num : null;
}

/** CIP-68 user token (222) asset name: `000de140 ++ ascii(n)` (spec §4.1 / §8). */
export function userTokenName(n: number): string {
  return CIP68_USER_LABEL + asciiDecimalHex(n);
}

/** CIP-68 reference NFT (100) asset name: `000643b0 ++ ascii(n)` (spec §4.1 / §8). */
export function referenceTokenName(n: number): string {
  return CIP68_REFERENCE_LABEL + asciiDecimalHex(n);
}

/** Parse ticket number `n` from a CIP-68 222 asset name, or null if invalid. */
export function parseUserTokenNumber(assetNameHex: string): number | null {
  if (!assetNameHex.startsWith(CIP68_USER_LABEL)) return null;
  return parseAsciiPositiveInt(assetNameHex.slice(CIP68_USER_LABEL.length));
}

/** Parse ticket number `n` from a CIP-68 100 asset name, or null if invalid. */
export function parseReferenceTokenNumber(assetNameHex: string): number | null {
  if (!assetNameHex.startsWith(CIP68_REFERENCE_LABEL)) return null;
  return parseAsciiPositiveInt(assetNameHex.slice(CIP68_REFERENCE_LABEL.length));
}
