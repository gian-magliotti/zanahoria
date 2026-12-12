// Provides the CarrotClient (DI, L4.4): L3's in-memory mock until L3 ships the
// real client (L4.12: swap here, by configuration).
import { Global, Module, type Provider } from "@nestjs/common";
import { createMockCarrotClient, type MockCarrotClient } from "zanahoria-off-chain";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, TICKET_EVENT_SOURCE } from "../tokens.js";
import { MockChainLog, type TicketEventSource } from "./ticket-events.js";

export const MOCK_ADMIN = Symbol("MOCK_ADMIN");
const MOCK_LOG = Symbol("MOCK_LOG");

export interface ChainOverrides {
  client?: CarrotClient;
  eventSource?: TicketEventSource;
  /** The mock behind `client` (tests), for the admin stand-in. */
  mockAdmin?: MockCarrotClient;
}

export function chainProviders(over: ChainOverrides = {}): Provider[] {
  return [
    {
      provide: MOCK_LOG,
      inject: [CONFIG],
      useFactory: (cfg: AppConfig) => (cfg.chain === "mock" ? new MockChainLog() : null),
    },
    {
      provide: MOCK_ADMIN,
      inject: [CONFIG, CLOCK],
      useFactory: (cfg: AppConfig, now: Clock): MockCarrotClient | null => {
        if (over.client) return over.mockAdmin ?? null;
        if (cfg.chain === "real") {
          throw new Error(
            "CARROT_CHAIN=real needs L3's createCarrotClient (L4.12), which is not merged yet. Use CARROT_CHAIN=mock.",
          );
        }
        return createMockCarrotClient({ now });
      },
    },
    {
      provide: CARROT_CLIENT,
      inject: [MOCK_ADMIN, MOCK_LOG],
      useFactory: (mock: MockCarrotClient | null, log: MockChainLog | null): CarrotClient =>
        over.client ?? (log && mock ? log.wrap(mock) : mock!),
    },
    {
      provide: TICKET_EVENT_SOURCE,
      inject: [MOCK_LOG],
      useFactory: (log: MockChainLog | null): TicketEventSource | null => over.eventSource ?? log,
    },
  ];
}

@Global()
@Module({})
export class ChainModule {
  static register(over: ChainOverrides = {}) {
    const providers = chainProviders(over);
    return {
      module: ChainModule,
      providers,
      exports: [CARROT_CLIENT, TICKET_EVENT_SOURCE, MOCK_ADMIN],
    };
  }
}
