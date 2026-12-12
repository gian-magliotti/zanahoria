// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { createMockCarrotClient, ProtocolSettings } from "zanahoria-off-chain";
//
// Node-only helpers (reading configuration from environment variables,
// persisting the Settings deployment) live behind the "zanahoria-off-chain/node"
// subpath so they never reach a browser bundle.
export * from "./carrot/blueprint.js";
export * from "./carrot/client.js";
export * from "./carrot/codec.js";
export * from "./carrot/deploy.js";
export * from "./carrot/deployment.js";
export * from "./carrot/formulas.js";
export * from "./carrot/mock.js";
export * from "./carrot/platform.js";
export * from "./carrot/provider.js";
export * from "./carrot/qr.js";
export * from "./carrot/queries.js";
export * from "./carrot/quote.js";
export * from "./carrot/scripts.js";
export * from "./carrot/tx/buyTicket.js";
export * from "./carrot/tx/createEvent.js";
export * from "./carrot/tx/eventAdmin.js";
export * from "./carrot/tx/payer.js";
export * from "./carrot/tx/release.js";
export * from "./carrot/tx/resale.js";
export * from "./carrot/tx/tickets.js";
export * from "./settings.js";
