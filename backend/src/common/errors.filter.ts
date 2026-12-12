// Maps domain errors from the CarrotClient to HTTP answers.
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

/** HTTP status for each L3 CarrotError code (shared/src/domain/errors.ts). */
const STATUS: Record<string, number> = {
  EVENT_NOT_FOUND: 404,
  TICKET_NOT_FOUND: 404,
  SOLD_OUT: 409,
  LOT_CONTENTION: 409,
  STALE_REFERENCE: 409,
  PLATFORM_PAUSED: 423,
  INVALID_EVENT_STATE: 409,
  RESALE_PRICE_EXCEEDS_CAP: 422,
  TICKET_LISTED: 409,
  TICKET_NOT_LISTED: 409,
  REFUND_PENDING: 409,
  UNAUTHORIZED: 403,
  VALIDATION_ERROR: 400,
  BLUEPRINT_MISSING: 503,
  SIGN_DATA_UNSUPPORTED: 400,
};

/** Duck-typed so it works even if two copies of the shared package get loaded. */
const isCarrotError = (e: unknown): e is Error & { code: string } =>
  e instanceof Error && typeof (e as { code?: unknown }).code === "string" && (e as unknown as { code: string }).code in STATUS;

@Catch()
export class AllErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger("Errors");

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      const status = err.getStatus();
      res.status(status).json(typeof body === "string" ? { statusCode: status, error: err.name, message: body } : body);
      return;
    }
    if (isCarrotError(err)) {
      const status = STATUS[err.code] ?? 400;
      res.status(status).json({ statusCode: status, error: err.code, message: err.message });
      return;
    }
    this.log.error(err);
    res.status(500).json({ statusCode: 500, error: "Internal Server Error", message: "unexpected error" });
  }
}
