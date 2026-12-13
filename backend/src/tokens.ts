// DI tokens. Every constructor parameter is injected with @Inject(TOKEN), so the
// app does not depend on emitDecoratorMetadata (vitest/esbuild do not emit it).
export const CONFIG = Symbol("CONFIG");
export const DB = Symbol("DB");
export const CARROT_CLIENT = Symbol("CARROT_CLIENT");
/** The public chain provider in use; null on the mock chain and on a local devnet. */
export const CHAIN_PROVIDER = Symbol("CHAIN_PROVIDER");
/** Reads what an address did on the real chain; null on the mock chain and on a local devnet. */
export const WALLET_ACTIVITY = Symbol("WALLET_ACTIVITY");
export const CLOCK = Symbol("CLOCK");
export const SIGNATURE_VERIFIER = Symbol("SIGNATURE_VERIFIER");
export const TICKET_EVENT_SOURCE = Symbol("TICKET_EVENT_SOURCE");

export type Clock = () => number;
