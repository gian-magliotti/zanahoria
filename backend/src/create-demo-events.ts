// Creates the demo events (demo-events.ts) on the network of CARDANO_NETWORK and
// records their policies in assets/demo/on-chain.json, so every install shows
// their names and pictures. Run it again to resume after a failure.
//
//   CARDANO_NETWORK=preprod just -f backend/Justfile demo-events [staffPkh...]
//
// Signs with the MNEMONIC of off-chain/.env, who becomes the organizer. Staff can't
// be added later, so the organizer is also staff: one wallet can scan tickets and
// redeem vouchers. Each staff member gets 10 % of the sales.
import { writeFile } from "node:fs/promises";
import { createCarrotClient } from "zanahoria-off-chain";
import { addressPubKeyHash, createWalletFromEnv, loadCarrotDeployment, loadEnv, waitForTx } from "zanahoria-off-chain/node";
import { DEMO_EVENTS, demoEventInput, ON_CHAIN_DEMO_FILE, type OnChainDemo, readOnChainDemo } from "./demo-events.js";

async function main() {
  const loaded = loadEnv(["../off-chain/.env.local", "../off-chain/.env", "../.env"]);
  if (!loaded.ok) throw new Error(`Missing configuration: ${loaded.missing.join(", ")}. See off-chain/.env.example.`);
  const { network } = loaded.env;
  const deployment = loadCarrotDeployment("../off-chain/carrot.deployment.json");
  if (deployment?.network !== network) throw new Error(`Carrot isn't deployed on ${network}: set CARDANO_NETWORK.`);

  const { wallet, provider } = await createWalletFromEnv(loaded.env);
  const address = await wallet.getChangeAddress();
  const organizer = addressPubKeyHash(address);
  const staff = [...new Set([organizer, ...process.argv.slice(2)])].map((pkh) => ({ pkh, payment: { kind: "Percentage" as const, bp: 1_000 } }));
  const client = createCarrotClient({ provider, wallet, network, deployment });

  const saved = await readOnChainDemo();
  if (saved && (saved.network !== network || saved.organizer !== organizer)) {
    throw new Error(`assets/demo/on-chain.json belongs to another organizer or network (${saved.network}).`);
  }
  const demo: OnChainDemo = saved ?? { network, organizer, events: {} };
  console.log(`Organizer ${address} on ${network}`);

  // The contracts every event uses, if this wallet holds them: never spend them.
  const contracts = (await wallet.getUtxos()).filter((u) => u.output.scriptRef).map((u) => u.input.txHash);

  for (const e of DEMO_EVENTS) {
    if (demo.events[e.slug]) {
      console.log(`• ${e.name}: already created`);
      continue;
    }
    const plan = await client.createEvent(demoEventInput(e, organizer, staff));
    if (contracts.some((hash) => plan.unsignedTxHex.includes(hash))) {
      throw new Error(`${e.name}: the transaction would spend a published contract. Nothing was sent.`);
    }
    const txHash = await client.submit(await wallet.signTx(plan.unsignedTxHex, false));
    // Saved before the confirmation: a timeout must not create the event twice.
    demo.events[e.slug] = plan.eventPolicy;
    await writeFile(ON_CHAIN_DEMO_FILE, `${JSON.stringify(demo, null, 2)}\n`);
    console.log(`… ${e.name}: ${txHash}`);
    await waitForTx(provider, txHash, address);
    console.log(`✓ ${e.name}: ${plan.eventPolicy}`);
  }
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
