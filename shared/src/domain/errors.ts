/** Base class for all typed Carrot domain and SDK errors. */
export class CarrotError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class BlueprintMissingError extends CarrotError {
  constructor(
    message = "No blueprint was bundled. Build the on-chain component first (`just build-on-chain`).",
  ) {
    super("BLUEPRINT_MISSING", message);
  }
}

export class PlatformPausedError extends CarrotError {
  constructor(message = "Platform is currently paused.") {
    super("PLATFORM_PAUSED", message);
  }
}

export class SoldOutError extends CarrotError {
  constructor(eventPolicy: string) {
    super("SOLD_OUT", `Event ${eventPolicy} is sold out.`);
  }
}

export class LotContentionError extends CarrotError {
  constructor(eventPolicy: string, attempts: number) {
    super(
      "LOT_CONTENTION",
      `Failed to acquire an available lot for event ${eventPolicy} after ${attempts} attempt(s).`,
    );
  }
}

export class StaleReferenceError extends CarrotError {
  constructor(message = "Referenced on-chain UTxO has changed; rebuild the transaction.") {
    super("STALE_REFERENCE", message);
  }
}

export class ResalePriceExceedsCapError extends CarrotError {
  constructor(price: bigint, maxPrice: bigint) {
    super(
      "RESALE_PRICE_EXCEEDS_CAP",
      `Resale price ${price} exceeds maximum allowed price ${maxPrice}.`,
    );
  }
}

export class TicketListedError extends CarrotError {
  constructor(eventPolicy: string, number: number) {
    super(
      "TICKET_LISTED",
      `Ticket #${number} of event ${eventPolicy} is currently listed for resale.`,
    );
  }
}

export class TicketNotListedError extends CarrotError {
  constructor(eventPolicy: string, number: number) {
    super(
      "TICKET_NOT_LISTED",
      `Ticket #${number} of event ${eventPolicy} is not listed for resale.`,
    );
  }
}

export class TicketNotFoundError extends CarrotError {
  constructor(eventPolicy: string, number: number) {
    super("TICKET_NOT_FOUND", `Ticket #${number} of event ${eventPolicy} was not found.`);
  }
}

export class EventNotFoundError extends CarrotError {
  constructor(eventPolicy: string) {
    super("EVENT_NOT_FOUND", `Event ${eventPolicy} was not found.`);
  }
}

export class InvalidEventStateError extends CarrotError {
  constructor(message: string) {
    super("INVALID_EVENT_STATE", message);
  }
}

export class UnauthorizedError extends CarrotError {
  constructor(message: string) {
    super("UNAUTHORIZED", message);
  }
}

export class RefundPendingError extends CarrotError {
  constructor(eventPolicy: string, number: number) {
    super(
      "REFUND_PENDING",
      `Ticket #${number} of cancelled event ${eventPolicy} has an unclaimed escrow refund. Claim it before burning.`,
    );
  }
}

export class SignDataUnsupportedError extends CarrotError {
  constructor(message = "The connected wallet does not support CIP-30 signData.") {
    super("SIGN_DATA_UNSUPPORTED", message);
  }
}

export class ValidationError extends CarrotError {
  constructor(message: string) {
    super("VALIDATION_ERROR", message);
  }
}
