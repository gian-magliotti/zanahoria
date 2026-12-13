// Provides the CarrotClient (DI, L4.4): L3's in-memory mock (CARROT_CHAIN=mock)
// or L3's real client (CARROT_CHAIN=real, see real-client.ts).
import { Global, Logger, Module, type Provider } from "@nestjs/common";
import { createMockCarrotClient, type MockCarrotClient } from "zanahoria-off-chain";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "../config.js";
import { CARROT_CLIENT, CHAIN_PROVIDER, CLOCK, type Clock, CONFIG, RECENT_CHAIN, TICKET_EVENT_SOURCE, WALLET_ACTIVITY } from "../tokens.js";
import { CardanoTicketEvents, readerOf } from "./cardano-events.js";
import { ChainController } from "./chain.controller.js";
import { ProviderController } from "./provider.controller.js";
import { createRealClients, pickProvider, type ProviderUpstream, realClientOptions, contractAddresses } from "./real-client.js";
import { SharingTime } from "./shared-reads.js";
import { WalletActivity } from "./wallet-activity.js";
import { MockChainLog, type TicketEventSource } from "./ticket-events.js";

export const MOCK_ADMIN = Symbol("MOCK_ADMIN");
const MOCK_LOG = Symbol("MOCK_LOG");
const CLIENTS = Symbol("CLIENTS");
type Clients = Record<"fresh" | "recent", CarrotClient>;

export interface ChainOverrides {
  client?: CarrotClient;
  eventSource?: TicketEventSource;
  /** The mock behind `client` (tests), for the admin stand-in. */
  mockAdmin?: MockCarrotClient;
}

export function chainProviders(over: ChainOverrides = {}): Provider[] {
  return [
    {
      provide: SharingTime,
      inject: [CONFIG],
      // On a local devnet the web sends transactions by itself, so we don't hear of them; it has no limits either.
      useFactory: (cfg: AppConfig) => new SharingTime(Date.now, realClientOptions(process.env, cfg.network).indexerUrl ? 1_000 : undefined),
    },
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
      provide: CLIENTS,
      inject: [CONFIG, MOCK_ADMIN, MOCK_LOG, CHAIN_PROVIDER, SharingTime],
      useFactory: async (cfg: AppConfig, mock: MockCarrotClient | null, log: MockChainLog | null, provider: ProviderUpstream | null, sharing: SharingTime): Promise<Clients> => {
        if (over.client) return { fresh: over.client, recent: over.client };
        // Real chain (L4.12): L3's client, built in real-client.ts.
        if (cfg.chain === "real") return createRealClients(realClientOptions(process.env, cfg.network), provider, sharing);
        const client = log && mock ? log.wrap(mock) : mock!;
        return { fresh: client, recent: client };
      },
    },
    { provide: CARROT_CLIENT, inject: [CLIENTS], useFactory: (c: Clients) => c.fresh },
    { provide: RECENT_CHAIN, inject: [CLIENTS], useFactory: (c: Clients) => c.recent },
    {
      provide: WALLET_ACTIVITY,
      inject: [CONFIG, CHAIN_PROVIDER],
      useFactory: async (cfg: AppConfig, provider: ProviderUpstream | null): Promise<WalletActivity | null> => {
        const addresses = provider && (await contractAddresses(realClientOptions(process.env, cfg.network)));
        return addresses && new WalletActivity(readerOf(provider), addresses);
      },
    },
    {
      provide: TICKET_EVENT_SOURCE,
      inject: [CONFIG, MOCK_LOG, CHAIN_PROVIDER, RECENT_CHAIN],
      // A local devnet has no history: it goes away with the devnet.
      useFactory: async (
        cfg: AppConfig,
        log: MockChainLog | null,
        provider: ProviderUpstream | null,
        chain: CarrotClient,
      ): Promise<TicketEventSource | null> => {
        if (over.eventSource ?? log) return over.eventSource ?? log;
        const addresses = provider && (await contractAddresses(realClientOptions(process.env, cfg.network)));
        if (!addresses) return null;
        return new CardanoTicketEvents(readerOf(provider), addresses, async () => new Set((await chain.listEvents()).map((e) => e.eventPolicy)));
      },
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
      exports: [SharingTime, WALLET_ACTIVITY, CARROT_CLIENT, RECENT_CHAIN, TICKET_EVENT_SOURCE, MOCK_ADMIN],
    };
  }
}
