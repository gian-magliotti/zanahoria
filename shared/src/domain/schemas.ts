import { z } from "zod";

import {
  ADA_CURRENCY,
  BP,
  HASH_28_HEX_LENGTH,
  MAX_LOTS,
  MAX_STAFF,
  MAX_VOUCHER_CODE_BYTES,
  MAX_VOUCHER_CODES,
  MIN_TICKET_PRICE,
} from "./constants.js";

export const hexHash28Schema = z
  .string()
  .regex(
    new RegExp(`^[0-9a-f]{${HASH_28_HEX_LENGTH}}$`),
    `Expected ${HASH_28_HEX_LENGTH} lowercase hex characters (28 bytes)`,
  );

export const policyIdSchema = hexHash28Schema;
export const pkhSchema = hexHash28Schema;

export const assetNameSchema = z
  .string()
  .regex(/^([0-9a-f]{2})*$/, "Expected even-length lowercase hex asset name");

/** A voucher code (L2.12): 1 to 16 bytes, hex. */
export const voucherCodeSchema = z
  .string()
  .regex(
    new RegExp(`^([0-9a-f]{2}){1,${MAX_VOUCHER_CODE_BYTES}}$`),
    `Expected a voucher code of 1 to ${MAX_VOUCHER_CODE_BYTES} bytes (lowercase hex)`,
  );

export const voucherCodesSchema = z.array(voucherCodeSchema).max(MAX_VOUCHER_CODES);

/** `vouchers` is empty iff `vouchersPerTicket == 0` (spec §7.1, L2.12). */
function validateVoucherList(
  vouchers: readonly string[],
  vouchersPerTicket: number,
  ctx: z.RefinementCtx,
): void {
  if ((vouchers.length === 0) !== (vouchersPerTicket === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["vouchers"],
      message: "vouchers must be empty if and only if vouchersPerTicket is 0",
    });
  }
}

export const currencySchema = z.object({
  policy: z.union([z.literal(""), policyIdSchema]),
  name: assetNameSchema,
});

export const adaCurrencySchema = z
  .object({
    policy: z.literal(""),
    name: z.literal(""),
  })
  .describe("ADA currency (MVP only accepts ADA)");

export const paymentSchema = z.object({
  kind: z.literal("Percentage"),
  bp: z.number().int().min(0).max(BP),
});

export const staffMemberInputSchema = z.object({
  pkh: pkhSchema,
  payment: paymentSchema,
});

export const staffMemberSchema = staffMemberInputSchema.extend({
  active: z.boolean(),
});

export const eventStatusSchema = z.enum(["OnSale", "Cancelled", "Distributing"]);

export const platformConfigSchema = z.object({
  platformPkh: pkhSchema,
  feeBp: z.number().int().min(0).max(BP),
  feeFixed: z.bigint().min(0n),
  resaleFeeBp: z.number().int().min(0).max(BP),
  paused: z.boolean(),
});

function validateStaffList(
  staff: { pkh: string; payment: { kind: "Percentage"; bp: number } }[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  let totalBp = 0;
  for (let i = 0; i < staff.length; i++) {
    const member = staff[i]!;
    if (seen.has(member.pkh)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["staff", i, "pkh"],
        message: `Duplicate staff PKH: ${member.pkh}`,
      });
    }
    seen.add(member.pkh);
    totalBp += member.payment.bp;
  }
  if (totalBp > BP) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["staff"],
      message: `Sum of staff percentages (${totalBp} bp) exceeds ${BP} bp (100%)`,
    });
  }
}

export const createEventInputSchema = z
  .object({
    organizer: pkhSchema,
    currency: adaCurrencySchema.default(ADA_CURRENCY),
    ticketPrice: z
      .bigint()
      .min(MIN_TICKET_PRICE, `ticketPrice must be at least ${MIN_TICKET_PRICE} lovelace (2 ADA)`),
    maxResaleSurcharge: z.number().int().min(0),
    resaleFee: z.number().int().min(0).max(BP),
    maxTickets: z.number().int().min(1),
    lotCount: z.number().int().min(1).max(MAX_LOTS).optional(),
    vouchersPerTicket: z.number().int().min(0),
    vouchers: voucherCodesSchema.optional(),
    staff: z.array(staffMemberInputSchema).max(MAX_STAFF),
    eventDate: z.number().int().positive(),
    distributionDate: z.number().int().positive(),
  })
  .superRefine((val, ctx) => {
    const maxAllowedLots = Math.min(val.maxTickets, MAX_LOTS);
    if (val.lotCount !== undefined && val.lotCount > maxAllowedLots) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lotCount"],
        message: `lotCount (${val.lotCount}) must be <= min(maxTickets, ${MAX_LOTS}) = ${maxAllowedLots}`,
      });
    }
    if (val.eventDate > val.distributionDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["distributionDate"],
        message: "eventDate must be <= distributionDate",
      });
    }
    if (val.vouchers !== undefined) validateVoucherList(val.vouchers, val.vouchersPerTicket, ctx);
    validateStaffList(val.staff, ctx);
  });

export const eventDatumSchema = z
  .object({
    organizer: pkhSchema,
    eventPolicy: policyIdSchema,
    currency: currencySchema,
    ticketPrice: z.bigint().min(MIN_TICKET_PRICE),
    maxResaleSurcharge: z.number().int().min(0),
    resaleFee: z.number().int().min(0).max(BP),
    maxTickets: z.number().int().min(1),
    lotCount: z.number().int().min(1).max(MAX_LOTS),
    vouchersPerTicket: z.number().int().min(0),
    staff: z.array(staffMemberSchema).max(MAX_STAFF),
    eventDate: z.number().int().positive(),
    distributionDate: z.number().int().positive(),
    status: eventStatusSchema,
    vouchers: voucherCodesSchema,
  })
  .superRefine((val, ctx) => {
    const maxAllowedLots = Math.min(val.maxTickets, MAX_LOTS);
    if (val.lotCount > maxAllowedLots) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lotCount"],
        message: `lotCount (${val.lotCount}) must be <= ${maxAllowedLots}`,
      });
    }
    if (val.eventDate > val.distributionDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["distributionDate"],
        message: "eventDate must be <= distributionDate",
      });
    }
    validateVoucherList(val.vouchers, val.vouchersPerTicket, ctx);
    validateStaffList(val.staff, ctx);
  });

export const lotDatumSchema = z
  .object({
    eventPolicy: policyIdSchema,
    first: z.number().int().min(1),
    last: z.number().int().min(1),
    sold: z.number().int().min(0),
  })
  .superRefine((val, ctx) => {
    if (val.first > val.last) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["last"],
        message: "Lot first must be <= last",
      });
    }
    const capacity = val.last - val.first + 1;
    if (val.sold > capacity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sold"],
        message: `Lot sold (${val.sold}) exceeds capacity (${capacity})`,
      });
    }
  });

export const escrowDatumSchema = z.object({
  eventPolicy: policyIdSchema,
  buyer: pkhSchema,
  number: z.number().int().min(1),
  amount: z.bigint().min(0n),
});

export const ticketDatumSchema = z
  .object({
    eventPolicy: policyIdSchema,
    number: z.number().int().min(1),
    owner: pkhSchema,
    organizer: pkhSchema,
    currency: currencySchema,
    originalPrice: z.bigint().min(MIN_TICKET_PRICE),
    maxPrice: z.bigint().min(MIN_TICKET_PRICE),
    resaleFee: z.number().int().min(0).max(BP),
    resaleClose: z.number().int().positive(),
    withdrawFrom: z.number().int().positive(),
    listed: z.bigint().min(0n).nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.maxPrice < val.originalPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxPrice"],
        message: "maxPrice must be >= originalPrice",
      });
    }
    if (val.listed !== null && val.listed > val.maxPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["listed"],
        message: "listed price must be <= maxPrice",
      });
    }
  });
