// Provides the CarrotClient (DI, L4.4): L3's in-memory mock (CARROT_CHAIN=mock)
// or L3's real client (CARROT_CHAIN=real, see real-client.ts).
import { Global, Logger, Module, type Provider } from "@nestjs/common";
import { createMockCarrotClient, type MockCarrotClient } from "zanahoria-off-chain";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CHAIN_PROVIDER, CLOCK, type Clock, CONFIG, TICKET_EVENT_SOURCE } from "../tokens.js";
import { ChainController } from "./chain.controller.js";
import { ProviderController } from "./provider.controller.js";
import { createRealClient, pickProvider, type ProviderUpstream, realClientOptions } from "./real-client.js";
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
        return cfg.chain === "real" ? null : createMockCarrotClient({ now });
      },
    },
    {
      provide: CHAIN_PROVIDER,
      inject: [CONFIG],
      useFactory: async (cfg: AppConfig): Promise<ProviderUpstream | null> => {
        const opts = realClientOptions(process.env, cfg.network);
        if (over.client || cfg.chain !== "real" || opts.indexerUrl) return null;
        const log = new Logger("ChainProvider");
        const picked = await pickProvider(opts, (m) => log.warn(m));
        log.log(`reading ${cfg.network} from ${picked.name}`);
        return picked;
      },
    },
    {
      provide: CARROT_CLIENT,
      inject: [CONFIG, MOCK_ADMIN, MOCK_LOG, CHAIN_PROVIDER],
      useFactory: async (cfg: AppConfig, mock: MockCarrotClient | null, log: MockChainLog | null, provider: ProviderUpstream | null): Promise<CarrotClient> => {
        if (over.client) return over.client;
        // Real chain (L4.12): L3's client, built in real-client.ts.
        if (cfg.chain === "real") return createRealClient(realClientOptions(process.env, cfg.network), provider);
        return log && mock ? log.wrap(mock) : mock!;
      },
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
      controllers: [ChainController, ProviderController],
      providers,
      exports: [CARROT_CLIENT, TICKET_EVENT_SOURCE, MOCK_ADMIN],
    };
  }
}
