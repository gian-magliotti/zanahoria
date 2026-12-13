import { type DynamicModule, Global, Module } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { AuthGuard } from "./auth/session.js";
import { meshSignatureVerifier, type SignatureVerifier } from "./auth/verifier.js";
import { type ChainOverrides, ChainModule } from "./chain/chain.module.js";
import { DevChainController } from "./chain/dev-chain.controller.js";
import { CheckInsController, CheckInsService, UsedTicketsController } from "./checkins/checkins.js";
import { TicketCodes } from "./checkins/ticket-code.js";
import type { AppConfig } from "./config.js";
import type { Db } from "./db/db.js";
import { EventsController } from "./events/events.controller.js";
import { EventsService } from "./events/events.service.js";
import { HealthController } from "./health/health.controller.js";
import { RedemptionsController, RedemptionsService } from "./redemptions/redemptions.js";
import { DemoSeed } from "./seed.js";
import { IndexerService } from "./tickets/indexer.service.js";
import { TicketsController, TicketsService, TransactionsController } from "./tickets/tickets.controller.js";
import { CLOCK, type Clock, CONFIG, DB, SIGNATURE_VERIFIER } from "./tokens.js";
import { PeopleController, PeopleService } from "./people/people.js";

export interface AppDeps extends ChainOverrides {
  config: AppConfig;
  db: Db;
  clock?: Clock;
  verifier?: SignatureVerifier;
}

/** Config, DB, clock and verifier, visible to every module (ChainModule included). */
@Global()
@Module({})
export class CoreModule {
  static register(deps: AppDeps): DynamicModule {
    const providers = [
      { provide: CONFIG, useValue: deps.config },
      { provide: DB, useValue: deps.db },
      { provide: CLOCK, useValue: deps.clock ?? (() => Date.now()) },
      { provide: SIGNATURE_VERIFIER, useValue: deps.verifier ?? meshSignatureVerifier },
    ];
    return { module: CoreModule, providers, exports: [CONFIG, DB, CLOCK, SIGNATURE_VERIFIER] };
  }
}

@Module({})
export class AppModule {
  static register(deps: AppDeps): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreModule.register(deps), ChainModule.register({ client: deps.client, eventSource: deps.eventSource, mockAdmin: deps.mockAdmin })],
      controllers: [
        HealthController,
        AuthController,
        EventsController,
        TicketsController,
        TransactionsController,
        CheckInsController,
        UsedTicketsController,
        RedemptionsController,
        DevChainController,
        PeopleController,
      ],
      providers: [
        AuthGuard,
        AuthService,
        EventsService,
        IndexerService,
        TicketsService,
        CheckInsService,
        TicketCodes,
        RedemptionsService,
        DemoSeed,
        PeopleService,
      ],
    };
  }
}
