import { deserializeAddress } from "@meshsdk/core";
import type { PlatformConfig } from "zanahoria-shared/domain";

import { bundledBlueprint, hasBundledBlueprint } from "./carrot/blueprint.js";
import { deployCarrot } from "./carrot/deploy.js";
import { createCarrotProvider, resolveProviderConfig } from "./carrot/provider.js";
import { listEvents } from "./carrot/queries.js";
import { resolveScripts } from "./carrot/scripts.js";
import {
  CARROT_DEPLOYMENT_FILE,
  type CarrotEnv,
  createPlatformFromEnv,
  createWalletFromEnv,
  loadCarrotDeployment,
  loadEnv,
  resolveNetwork,
  saveCarrotDeployment,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";

// Runnable entry point for `just dev` / `npm start` and the Carrot platform &
// deploy commands (L3.4). Degrades gracefully when the blueprint or env vars
// are missing.
//
//   npm start                                                      # status
//   npx tsx src/cli.ts deploy [applyDelayMs]                       # idempotent deploy
//   npx tsx src/cli.ts platform                                    # read PlatformConfig
//   npx tsx src/cli.ts platform-propose <feeBp> <feeFixed> <resaleFeeBp> <paused>
//   npx tsx src/cli.ts platform-apply                              # apply pending proposal
//   npx tsx src/cli.ts pause | unpause                             # toggle paused

function formatConfig(c: PlatformConfig): string {
  return (
    `platformPkh=${c.platformPkh}, feeBp=${c.feeBp}, ` +
    `feeFixed=${c.feeFixed} lovelace, resaleFeeBp=${c.resaleFeeBp}, paused=${c.paused}`
  );
}

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log(
      "Build the on-chain component first:  just -f ../on-chain/Justfile build",
    );
  } else {
    const validators = bundledBlueprint?.validators ?? [];
    console.log(`Bundled on-chain blueprint (${validators.length} validator(s)):`);
    for (const v of validators) {
      console.log(`  ${v.title}: ${v.compiledCode.length} hex chars`);
    }
    console.log("");
  }

  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }

  const deployment = loadCarrotDeployment();
  if (deployment === null) {
    console.log(`Environment ready. No ${CARROT_DEPLOYMENT_FILE} yet; deploy with:`);
    console.log("  just -f off-chain/Justfile deploy");
    return;
  }

  const { platform } = await createPlatformFromEnv({ env: env.env, deployment });
  try {
    const state = await platform.read();
    console.log(`Platform (${deployment.network}): ${formatConfig(state.current)}`);
    if (state.pending) {
      const at = new Date(state.pending.applyAfter).toISOString();
      console.log(`  pending: ${formatConfig(state.pending.config)} (apply after ${at})`);
    }
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
  }
}

function requireEnv(): CarrotEnv {
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(
      `Missing required configuration: ${env.missing.join(", ")}. ` +
        "See .env.example.",
    );
  }
  return env.env;
}

async function connectPlatform() {
  const env = requireEnv();
  const deployment = loadCarrotDeployment();
  if (deployment === null) {
    throw new Error(
      `No Carrot deployment (${CARROT_DEPLOYMENT_FILE} missing). Deploy first: ` +
        "just -f off-chain/Justfile deploy",
    );
  }
  return createPlatformFromEnv({ env, deployment });
}

async function deploy(applyDelay: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  }

  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) {
    throw new Error("Wallet change address has no payment key hash.");
  }

  const existing = loadCarrotDeployment();
  const network = await resolveNetwork(env, provider);
  const deploymentNetwork = env.provider.kind === "yaci" ? "devnet" : env.network;

  const defaultConfig: PlatformConfig = {
    platformPkh: pubKeyHash,
    feeBp: 400,
    feeFixed: 0n,
    resaleFeeBp: 300,
    paused: false,
  };

  const { deployment, actionsTaken } = await deployCarrot({
    provider,
    wallet,
    network,
    deploymentNetwork,
    blueprint: bundledBlueprint,
    config: defaultConfig,
    applyDelay,
    existing,
    hooks: {
      waitForTx: (txHash) => waitForTx(provider, txHash, address),
      // Checkpoint after each confirmed tx: a failure midway keeps the
      // progress, and the next run resumes from it.
      onProgress: (progress) => saveCarrotDeployment(progress),
    },
  });

  saveCarrotDeployment(deployment);

  if (
    !actionsTaken.launchedSettings &&
    actionsTaken.deployedReferenceScripts.length === 0 &&
    !actionsTaken.registeredEscrowStake
  ) {
    console.log(`Deployment already up to date (${CARROT_DEPLOYMENT_FILE}).`);
    return;
  }

  console.log(`Carrot deployed to ${deployment.network} (${CARROT_DEPLOYMENT_FILE}):`);
  if (actionsTaken.launchedSettings) {
    console.log(`  Settings launched (seed: ${deployment.settings.seedUtxo.txHash}#${deployment.settings.seedUtxo.outputIndex})`);
  }
  if (actionsTaken.deployedReferenceScripts.length > 0) {
    console.log(`  Reference scripts published: ${actionsTaken.deployedReferenceScripts.join(", ")}`);
  }
  if (actionsTaken.registeredEscrowStake) {
    console.log("  Escrow stake credential registered.");
  }
}

async function printPlatform(): Promise<void> {
  const { platform } = await connectPlatform();
  const state = await platform.read();
  console.log(`Current: ${formatConfig(state.current)}`);
  if (state.pending) {
    const at = new Date(state.pending.applyAfter).toISOString();
    console.log(`Pending: ${formatConfig(state.pending.config)} (apply after ${at})`);
  } else {
    console.log("Pending: none");
  }
}

async function proposePlatform(args: string[]): Promise<void> {
  if (args.length < 4) {
    throw new Error("usage: platform-propose <feeBp> <feeFixed> <resaleFeeBp> <paused>");
  }
  const feeBp = Number(args[0]);
  const feeFixed = BigInt(args[1]!);
  const resaleFeeBp = Number(args[2]);
  const paused = args[3] === "true";

  const { platform, provider, wallet } = await connectPlatform();
  const address = await wallet.getChangeAddress();
  const current = await platform.getPlatformConfig();

  const nextConfig: PlatformConfig = {
    ...current,
    feeBp,
    feeFixed,
    resaleFeeBp,
    paused,
  };
  const proposal = await platform.proposeConfig(nextConfig);
  await proposal.built.sign();
  await proposal.built.submit();
  await waitForTx(provider, proposal.built.txHash, address);

  console.log(`Proposed: ${formatConfig(nextConfig)}`);
  console.log(`  tx: ${proposal.built.txHash}`);
  console.log(`  apply after: ${new Date(proposal.applyAfter).toISOString()}`);
}

async function applyPlatform(): Promise<void> {
  const { platform, provider, wallet } = await connectPlatform();
  const address = await wallet.getChangeAddress();
  const state = await platform.read();
  if (!state.pending) {
    console.log("No pending platform config proposal to apply.");
    return;
  }

  console.log(`Waiting until ${new Date(state.pending.applyAfter).toISOString()} to apply…`);
  await waitUntil(provider, state.pending.applyAfter);

  const built = await platform.applyConfig();
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);

  console.log(`Applied: ${formatConfig(state.pending.config)}`);
  console.log(`  tx: ${built.txHash}`);
}

async function setPaused(paused: boolean): Promise<void> {
  const { platform, provider, wallet } = await connectPlatform();
  const address = await wallet.getChangeAddress();
  const state = await platform.read();

  if (state.current.paused === paused && state.pending === null) {
    console.log(`Already paused = ${paused}; nothing to do.`);
    return;
  }

  let applyAfter: number;
  if (state.pending?.config.paused === paused) {
    applyAfter = state.pending.applyAfter;
    console.log(`paused = ${paused} is already proposed; applying it.`);
  } else {
    const nextConfig: PlatformConfig = { ...state.current, paused };
    const proposal = await platform.proposeConfig(nextConfig);
    await proposal.built.sign();
    await proposal.built.submit();
    console.log(`Proposed paused = ${paused}.`);
    console.log(`  tx: ${proposal.built.txHash}`);
    await waitForTx(provider, proposal.built.txHash, address);
    applyAfter = proposal.applyAfter;
  }

  console.log(`Waiting until ${new Date(applyAfter).toISOString()} to apply…`);
  await waitUntil(provider, applyAfter);

  const apply = await platform.applyConfig();
  await apply.sign();
  await apply.submit();
  await waitForTx(provider, apply.txHash, address);
  console.log(`Applied: paused = ${paused}.`);
  console.log(`  tx: ${apply.txHash}`);
}

async function printEvents(): Promise<void> {
  const deployment = loadCarrotDeployment();
  if (deployment === null) {
    throw new Error(
      `No Carrot deployment (${CARROT_DEPLOYMENT_FILE} missing). Deploy first: ` +
        "just -f off-chain/Justfile deploy",
    );
  }
  loadEnv();
  const provider = createCarrotProvider(resolveProviderConfig(process.env));
  const scripts = resolveScripts(bundledBlueprint, deployment);
  const events = await listEvents(provider, {
    eventAddress: scripts.event.address,
    lotAddress: scripts.lot.address,
    ticketsAddress: scripts.tickets.address,
  });
  if (events.length === 0) {
    console.log("No on-chain events found.");
    return;
  }
  for (const ev of events) {
    console.log(
      `${ev.eventPolicy}  status=${ev.status}  sold=${ev.soldCount}/${ev.maxTickets}  price=${ev.ticketPrice} lovelace`,
    );
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case undefined:
    case "status":
      await printStatus();
      break;
    case "deploy": {
      const delay = Number(args[0] ?? "0");
      if (!Number.isSafeInteger(delay) || delay < 0) {
        throw new Error("usage: deploy [applyDelayMs]");
      }
      await deploy(delay);
      break;
    }
    case "platform":
      await printPlatform();
      break;
    case "platform-propose":
      await proposePlatform(args);
      break;
    case "platform-apply":
      await applyPlatform();
      break;
    case "events":
      await printEvents();
      break;
    case "pause":
      await setPaused(true);
      break;
    case "unpause":
      await setPaused(false);
      break;
    default:
      throw new Error(
        `Unknown command "${command}". ` +
          "Use: status | deploy | platform | platform-propose | platform-apply | events | pause | unpause",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
