// End-to-end run of milestones M2 and M3 (docs/plan/README.md §5) on preprod,
// against the deployment in carrot.deployment.json (L2.11).
//
//   CARROT_PREPROD_E2E=1 just -f off-chain/Justfile e2e-preprod
//
// It spends real (test) ADA, so it never runs under `just test` or CI: it is
// not a *.test.ts file and refuses to start without CARROT_PREPROD_E2E=1,
// CARDANO_NETWORK=preprod and a blank INDEXER_URL (Koios).
//
// Wallets: one mnemonic (MNEMONIC in off-chain/.env), one account index per
// role (see ROLES in ./lib.ts). Account 0 is the deploy wallet, whose address
// also holds the reference scripts: it only pays the one funding tx, with its
// inputs chosen by hand (no UTxO with a scriptRef), and never pays again.
//
// Idempotent where it can be: every completed step and its tx hash go to
// e2e-preprod.state.json (gitignored). A re-run skips completed steps. Archive
// the file or set CARROT_E2E_STATE to another path to start a fresh run.

import {
  type NetworkInput,
  pubKeyAddress,
  serializeAddressObj,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import {
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  type TxPlan,
  voucherTokenName,
} from "zanahoria-shared/domain";

import { bundledBlueprint, findSettingsUtxo } from "../carrot/blueprint.js";
import { createCarrotClient } from "../carrot/client.js";
import {
  decodeEscrowDatum,
  decodeEventDatum,
  decodeLotDatum,
  decodeTicketDatum,
} from "../carrot/codec.js";
import type { CarrotDeployment } from "../carrot/deployment.js";
import { referenceTokenName, releaseShares, userTokenName } from "../carrot/formulas.js";
import { decodePlatformSettingsDatum } from "../carrot/platform.js";
import { resolveScripts } from "../carrot/scripts.js";
import { buildBuyTicketParts, type LotCandidate } from "../carrot/tx/buyTicket.js";
import { buildReleaseNextBatchTx, type ReleaseBatch } from "../carrot/tx/release.js";
import {
  createProvider,
  loadCarrotDeployment,
  loadEnv,
  waitUntil,
} from "../node.js";
import { chainTime } from "../settings.js";
import {
  confirm,
  deriveWallets,
  type ExUnitsRow,
  fetchExUnits,
  fundRoles,
  type Role,
  type RoleWallet,
  RunState,
  signAndSubmit,
  sleep,
  withBackoff,
} from "./lib.js";

const ADA = 1_000_000n;
const hex = (s: string) => Buffer.from(s, "utf-8").toString("hex");
const DRINK = hex("DRINK");
const MERCH = hex("MERCH");

function fail(msg: string): never {
  console.error(`e2e-preprod: ${msg}`);
  process.exit(1);
}

if (process.env.CARROT_PREPROD_E2E !== "1") {
  fail("refusing to run without CARROT_PREPROD_E2E=1 (it spends preprod tADA)");
}
const envResult = loadEnv();
if (!envResult.ok) fail(`missing ${envResult.missing.join(", ")}`);
const env = envResult.env;
if (env.network !== "preprod") fail(`CARDANO_NETWORK must be preprod (got ${env.network})`);
if (env.provider.kind !== "koios") fail("INDEXER_URL must be blank: this runner targets Koios");
const koiosToken = env.provider.token;

const deployment: CarrotDeployment =
  loadCarrotDeployment() ?? fail("carrot.deployment.json not found");
if (deployment.network !== "preprod") fail("carrot.deployment.json is not the preprod one");

const provider = createProvider(env.provider);
const network: NetworkInput = "preprod";
const scripts = resolveScripts(bundledBlueprint, deployment);
const state = new RunState(process.env.CARROT_E2E_STATE ?? "e2e-preprod.state.json");
const W = await deriveWallets(provider, env.mnemonic);

// D-12: a known party is paid at its base address (as the app's address book
// would), so payouts land where its MeshWallet sees them; anyone else at the
// enterprise address of its key.
const addressBook = new Map(Object.values(W).map((w) => [w.pkh, w.address]));
function addrOf(pkh: string): string {
  return addressBook.get(pkh) ?? serializeAddressObj(pubKeyAddress(pkh), 0);
}

const clients = Object.fromEntries(
  (Object.keys(W) as Role[]).map((r) => [
    r,
    createCarrotClient({
      provider,
      wallet: W[r].wallet,
      network,
      deployment,
      resolveAddress: addrOf,
    }),
  ]),
) as Record<Role, ReturnType<typeof createCarrotClient>>;

// ---------------------------------------------------------------- tx steps

type Measured = { step: string; txHash: string; fee: number; size: number; redeemers: ExUnitsRow[] };
const measured: Measured[] = [];

async function measure(step: string, txHash: string): Promise<void> {
  try {
    const m = await fetchExUnits(txHash, koiosToken);
    measured.push({ step, txHash, ...m });
    const units = m.redeemers
      .map((r) => `${r.purpose} mem=${r.mem} cpu=${r.steps}`)
      .join(" | ");
    console.log(`    fee ${(m.fee / 1e6).toFixed(6)} tADA, ${m.size} B${units ? `; ${units}` : ""}`);
    state.record(step, { ...state.data.steps[step], ...m, txHash });
  } catch (err) {
    console.warn(`    (could not read ExUnits of ${txHash}: ${(err as Error).message})`);
  }
}

/**
 * Run one tx step once: build (only when not done yet), sign with every
 * signer, submit, wait until `waitAddress` lists it, and read its real cost.
 */
async function step(
  name: string,
  build: () => Promise<TxPlan | string>,
  signers: RoleWallet[],
  extra: Record<string, unknown> = {},
): Promise<string> {
  const prev = state.data.steps[name];
  if (prev?.txHash) {
    console.log(`= ${name}: already done (${prev.txHash})`);
    if (prev.fee === undefined) {
      await confirm(provider, prev.txHash);
      await measure(name, prev.txHash);
    }
    return prev.txHash;
  }
  console.log(`> ${name}`);
  const plan = await withBackoff(build);
  if (typeof plan !== "string") {
    for (const required of plan.requiredSigners) {
      if (!signers.some((signer) => signer.pkh === required)) {
        throw new Error(`${name}: no wallet provided for required signer ${required}`);
      }
    }
  }
  const unsigned = typeof plan === "string" ? plan : plan.unsignedTxHex;
  const txHash = await signAndSubmit(provider, unsigned, signers);
  console.log(`    tx ${txHash}`);
  state.record(name, { txHash, ...extra });
  await confirm(provider, txHash, signers[0]!.address);
  await measure(name, txHash);
  return txHash;
}

async function lovelaceOf(address: string): Promise<bigint> {
  const us = await withBackoff(() => provider.fetchAddressUTxOs(address));
  return us.reduce(
    (a, u) => a + BigInt(u.output.amount.find((x) => x.unit === "lovelace")?.quantity ?? "0"),
    0n,
  );
}

async function balances(label: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const w of Object.values(W)) out[w.role] = Number(await lovelaceOf(w.address)) / 1e6;
  console.log(`  balances (${label}):`, out);
  return out;
}

async function eventOf(eventPolicy: string) {
  const ev = await withBackoff(() => clients.organizer.getEvent(eventPolicy));
  if (!ev) throw new Error(`event ${eventPolicy} not found`);
  return ev;
}

async function waitChain(label: string, time: number): Promise<void> {
  const now = await chainTime(provider);
  if (now >= time) return;
  console.log(`  waiting ${Math.ceil((time - now) / 1000)} s for ${label}…`);
  await waitUntil(provider, time + 1_000);
}

function check(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`check failed: ${msg}`);
  console.log(`  ✓ ${msg}`);
}

const results: { criterion: string; ok: boolean; note?: string }[] = [];
async function criterion(name: string, fn: () => Promise<string | void>): Promise<void> {
  const key = `passed.${name}`;
  const previous = state.get<{ note?: string }>(key);
  if (previous) {
    results.push({ criterion: name, ok: true, ...previous });
    return;
  }
  try {
    const note = (await fn()) ?? undefined;
    state.set(key, { note });
    results.push({ criterion: name, ok: true, note });
  } catch (err) {
    console.error(`  ✗ ${name}: ${(err as Error).stack ?? err}`);
    results.push({ criterion: name, ok: false, note: (err as Error).message });
  }
}

// ------------------------------------------------------------ 0. funding

const startBalances = await balances("start");
state.data.vars.startBalances ??= startBalances;

// Built and submitted by fundRoles, which chooses the deploy wallet's inputs
// by hand (never a UTxO with a scriptRef or a protected out ref).
if (state.done("fund-roles")) {
  console.log(`= fund-roles: already done (${state.data.steps["fund-roles"]!.txHash})`);
} else {
  console.log("> fund-roles");
  const txHash = await fundRoles({
    provider,
    network,
    deploy: W.deploy,
    deployment,
    payments: [
      { address: W.organizer.address, lovelace: 60n * ADA, count: 4 },
      { address: W.buyer1.address, lovelace: 16n * ADA, count: 30 },
      { address: W.buyer1.address, lovelace: 60n * ADA },
      { address: W.buyer2.address, lovelace: 30n * ADA, count: 4 },
      { address: W.staff1.address, lovelace: 10n * ADA },
      { address: W.staff2.address, lovelace: 10n * ADA },
      { address: W.executor.address, lovelace: 25n * ADA, count: 2 },
    ],
  });
  console.log(`    tx ${txHash}`);
  state.record("fund-roles", { txHash });
  await confirm(provider, txHash, W.executor.address);
  await measure("fund-roles", txHash);
}

// --------------------------------------------- helpers bound to the scenario

async function createEvent(
  name: string,
  input: (now: number) => Parameters<(typeof clients)["organizer"]["createEvent"]>[0],
): Promise<string> {
  const key = `${name}.policy`;
  const existing = state.get<string>(key);
  if (existing && state.done(`${name}.create`)) return existing;
  let policy = "";
  await step(
    `${name}.create`,
    async () => {
      const now = await chainTime(provider);
      const plan = await clients.organizer.createEvent(input(now));
      policy = plan.eventPolicy;
      state.set(key, policy); // before submit: a killed run still knows it
      return plan;
    },
    [W.organizer],
  );
  state.set(key, policy);
  console.log(`    event policy ${policy}`);
  return policy;
}

async function buy(name: string, eventPolicy: string, buyer: RoleWallet): Promise<number> {
  const key = `${name}.number`;
  const existing = state.get<number>(key);
  if (existing !== undefined && state.done(name)) return existing;
  let n = 0;
  await step(
    name,
    async () => {
      const plan = await clients[buyer.role].buyTicket(eventPolicy, { pkh: buyer.pkh });
      n = plan.number;
      state.set(key, n);
      return plan;
    },
    [buyer],
  );
  state.set(key, n);
  console.log(`    ticket #${n}`);
  return n;
}

async function ticketUtxoOf(eventPolicy: string, n: number): Promise<UTxO> {
  const us = await withBackoff(() =>
    provider.fetchAddressUTxOs(scripts.tickets.address, eventPolicy + userTokenName(n)),
  );
  const u = us.find((x) => x.output.plutusData !== undefined);
  if (!u) throw new Error(`ticket #${n} not at the tickets script`);
  return u;
}

async function eventUtxoOf(eventPolicy: string): Promise<UTxO> {
  const us = await withBackoff(() =>
    provider.fetchAddressUTxOs(scripts.event.address, eventPolicy + EVENT_TOKEN_NAME),
  );
  const u = us.find((x) => x.output.plutusData !== undefined);
  if (!u) throw new Error(`event ${eventPolicy} not found`);
  return u;
}

const qty = (u: UTxO, unit: string) =>
  BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");

/** Redeem `amount` vouchers of one type (`code`) with the owner + a staff co-signature. */
async function redeem(
  name: string,
  eventPolicy: string,
  n: number,
  code: string,
  amount: number,
  owner: RoleWallet,
  staff: RoleWallet,
): Promise<void> {
  await step(
    name,
    () => clients[owner.role].buildRedeem(eventPolicy, n, amount, staff.pkh, code),
    [owner, staff],
  );
}

/**
 * Buy `target` tickets of `eventPolicy` in rounds: one tx per lot with
 * capacity, each paid by its own ADA-only UTxO of `buyer`, all submitted in
 * the same block window.
 */
async function bulkBuy(name: string, eventPolicy: string, buyer: RoleWallet, target: number) {
  const hashes: string[] = state.get<string[]>(`${name}.hashes`) ?? [];
  for (let round = 1; round <= 10; round++) {
    const ev = await eventOf(eventPolicy);
    if (ev.soldCount >= target) break;
    const [eventUtxo, lotUtxos, settingsUtxo, buyerUtxos] = await Promise.all([
      eventUtxoOf(eventPolicy),
      withBackoff(() =>
        provider.fetchAddressUTxOs(scripts.lot.address, eventPolicy + LOT_TOKEN_NAME),
      ),
      withBackoff(() => findSettingsUtxo(provider, scripts.settingsRef)),
      withBackoff(() => provider.fetchAddressUTxOs(buyer.address)),
    ]);
    const event = decodeEventDatum(eventUtxo.output.plutusData!);
    const config = decodePlatformSettingsDatum(settingsUtxo!.output.plutusData!).state.current;
    const lots: LotCandidate[] = lotUtxos
      .filter((u) => u.output.plutusData)
      .map((u) => ({ utxo: u, datum: decodeLotDatum(u.output.plutusData!) }))
      .filter((l) => l.datum.sold < l.datum.last - l.datum.first + 1);
    const funds = buyerUtxos.filter(
      (u) => u.output.amount.length === 1 && qty(u, "lovelace") >= 9n * ADA,
    );
    const count = Math.min(lots.length, funds.length, target - ev.soldCount);
    if (count === 0) throw new Error(`bulk buy: no lot or no funding UTxO (lots ${lots.length}, funds ${funds.length})`);
    console.log(`> ${name} round ${round}: ${count} parallel buys (sold ${ev.soldCount}/${target})`);
    const platformAddress = addrOf(config.platformPkh);
    const submitted: string[] = [];
    for (let i = 0; i < count; i++) {
      const lot = lots[i]!;
      const { parts, number } = buildBuyTicketParts({
        event,
        eventUtxo,
        settingsUtxo: settingsUtxo!,
        lot: lot.datum,
        lotUtxo: lot.utxo,
        config,
        buyer: { pkh: buyer.pkh },
        platformAddress,
        scripts,
        lotReferenceScript: deployment.referenceScripts.lot,
      });
      const built = await withBackoff(() =>
        new TxBuilder({ network, provider }).build(parts, {
          payer: { changeAddress: buyer.address, utxos: [funds[i]!] },
        }),
      );
      try {
        const h = await signAndSubmit(provider, built.tx, [buyer]);
        submitted.push(h);
        console.log(`    #${number} tx ${h}`);
      } catch (err) {
        console.warn(`    #${number} submit failed: ${(err as Error).message.slice(0, 200)}`);
      }
    }
    for (const h of submitted) await confirm(provider, h);
    hashes.push(...submitted);
    state.set(`${name}.hashes`, hashes);
  }
  if (hashes[0] && !state.done(`${name}.sample`)) {
    state.record(`${name}.sample`, { txHash: hashes[0] });
    await measure(`${name}.sample`, hashes[0]);
  }
  return hashes;
}

/** Release every escrow of an event in batches, checking each payout against §8. */
async function releaseAll(name: string, eventPolicy: string): Promise<number> {
  let batches = 0;
  for (let i = 1; i <= 10; i++) {
    const stepName = `${name}.batch${i}`;
    if (state.done(stepName)) {
      batches++;
      continue;
    }
    let batch: ReleaseBatch | null = null;
    const escrowScript = deployment.referenceScripts.escrow;
    if (!escrowScript) throw new Error("no escrow reference script in the deployment");
    const escrowRef = (
      await withBackoff(() => provider.fetchUTxOs(escrowScript.txHash, escrowScript.outputIndex))
    )[0];
    const res = await withBackoff(() =>
      buildReleaseNextBatchTx({
        provider,
        wallet: W.executor.wallet,
        network,
        scripts,
        eventPolicy,
        escrowStakeRegistered: deployment.escrowStakeRegistered,
        escrowReferenceUtxo: escrowRef,
        addressByPkh: addressBook,
      }),
    );
    if (!res) break;
    batch = res.batch;
    console.log(
      `  batch ${i}: ${batch.utxos.length} escrow UTxO(s), total ${batch.total}, ` +
        `organizer ${batch.organizerShare}, staff ${batch.staffShares.map((s) => `${s.pkh.slice(0, 8)}=${s.amount}`).join(", ")}`,
    );
    const txHash = await step(stepName, async () => res.built.tx, [W.executor], {
      inputs: batch.utxos.length,
      total: batch.total.toString(),
    });
    // §8 check: recompute the shares from the batch total and the event
    // datum, and compare with the outputs that landed on chain.
    const ev = decodeEventDatum((await eventUtxoOf(eventPolicy)).output.plutusData!);
    const expected = releaseShares(batch.total, ev.staff, ev.organizer);
    const outs = await withBackoff(() => provider.fetchUTxOs(txHash));
    for (const [pkh, amount] of expected.aggregatedByPkh) {
      const pad = batch.paddingByPkh.get(pkh) ?? 0n;
      const got = outs
        .filter((o) => o.output.address === addrOf(pkh))
        .reduce((a, o) => a + qty(o, "lovelace"), 0n);
      check(got === amount + pad, `batch ${i}: ${pkh.slice(0, 8)} got ${got} = §8 share ${amount}${pad ? ` + padding ${pad}` : ""}`);
    }
    batches++;
  }
  return batches;
}

async function closeAllLots(name: string, eventPolicy: string): Promise<void> {
  for (let batch = 1; ; batch++) {
    const stepName = `${name}.batch${batch}`;
    if (state.done(stepName)) {
      await step(stepName, () => clients.organizer.closeLots(eventPolicy), [W.organizer]);
      continue;
    }
    if ((await eventOf(eventPolicy)).lots.length === 0) return;
    await step(stepName, () => clients.organizer.closeLots(eventPolicy), [W.organizer]);
  }
}

// ===================================================================== M2

console.log("\n=== M2: list, unlist, resale, redeem by type, QR, withdraw, burn ===");

// Event A: 4 tickets in one lot, vouchers [DRINK, DRINK, MERCH] × 2 per ticket,
// two staff. Dates leave room for the resale (before eventDate) and the
// redemptions (before distributionDate), then withdraw after it.
const evA = await createEvent("A", (now) => ({
  organizer: W.organizer.pkh,
  ticketPrice: 2n * ADA,
  maxResaleSurcharge: 5_000,
  resaleFee: 500,
  maxTickets: 4,
  lotCount: 1,
  vouchersPerTicket: 2,
  vouchers: [DRINK, DRINK, MERCH],
  staff: [
    { pkh: W.staff1.pkh, payment: { kind: "Percentage", bp: 1_000 } },
    { pkh: W.staff2.pkh, payment: { kind: "Percentage", bp: 500 } },
  ],
  eventDate: now + 14 * 60_000,
  distributionDate: now + 18 * 60_000,
}));

const a1 = await buy("A.buy1", evA, W.buyer1);
const a2 = await buy("A.buy2", evA, W.buyer1);

await criterion("M2 · Buy con vouchers por tipo (round-robin §8)", async () => {
  for (const n of [a1, a2]) {
    // Read once, right after the buy: a re-run sees them after the redemptions.
    let seen = state.get<[string, string]>(`A.vouchers.${n}`);
    if (!seen) {
      const u = await ticketUtxoOf(evA, n);
      seen = [
        qty(u, evA + voucherTokenName(DRINK)).toString(),
        qty(u, evA + voucherTokenName(MERCH)).toString(),
      ];
      state.set(`A.vouchers.${n}`, seen);
    }
    const [drink, merch] = seen.map(BigInt) as [bigint, bigint];
    // k = 2, [DRINK, DRINK, MERCH]: ticket n gets codes (n−1)·2 and (n−1)·2+1 mod 3:
    // #1 → DRINK×2, #2 → MERCH+DRINK, #3 → DRINK+MERCH, #4 → DRINK×2.
    const expect: Record<number, [bigint, bigint]> = { 1: [2n, 0n], 2: [1n, 1n], 3: [1n, 1n], 4: [2n, 0n] };
    check(drink === expect[n]![0] && merch === expect[n]![1], `ticket #${n} holds DRINK×${drink} MERCH×${merch}`);
  }
});

// Ticket with two voucher types, for the per-type redemptions.
// Decided from the vouchers each ticket got at purchase (kept in the state).
const [mixed, single] =
  state.get<[string, string]>(`A.vouchers.${a1}`)?.[1] !== "0" ? [a1, a2] : [a2, a1];

await criterion("M2 · Publicar, despublicar y comprar en reventa (con fees)", async () => {
  await step("A.list1", () => clients.buyer1.listTicket(evA, single, 2_500_000n), [W.buyer1]);
  if (!state.done("A.unlist")) {
    check((await clients.organizer.getTicket(evA, single))?.listed === 2_500_000n, `ticket #${single} listed at 2.5 tADA`);
  }
  await step("A.unlist", () => clients.buyer1.unlistTicket(evA, single), [W.buyer1]);
  if (!state.done("A.list2")) {
    check((await clients.organizer.getTicket(evA, single))?.listed === null, `ticket #${single} unlisted`);
  }
  await step("A.list2", () => clients.buyer1.listTicket(evA, single, 3_000_000n), [W.buyer1]);
  let fees = state.get<[string, string]>("A.resaleFees");
  if (!fees) {
    const quote = await clients.buyer2.quoteResale(evA, single);
    fees = [quote.organizerFee.toString(), quote.platformFee.toString()];
    state.set("A.resaleFees", fees);
  }
  const [organizerFee, platformFee] = fees.map(BigInt) as [bigint, bigint];
  const txHash = await step("A.buyResale", () => clients.buyer2.buyResale(evA, single, { pkh: W.buyer2.pkh }), [W.buyer2]);
  const t = await clients.organizer.getTicket(evA, single);
  check(t?.owner === W.buyer2.pkh && t.listed === null, `ticket #${single} now owned by buyer2, unlisted`);
  const outs = await withBackoff(() => provider.fetchUTxOs(txHash));
  const paid = (addr: string) =>
    outs.filter((o) => o.output.address === addr).reduce((a, o) => a + qty(o, "lovelace"), 0n);
  // §8 resale_fees: on original_price (2 tADA): organizer 5 % = 0.1, platform 1 % = 0.02,
  // each padded up to min-UTxO by the builder.
  check(paid(addrOf(W.buyer1.pkh)) >= 3_000_000n, "seller received the 3 tADA price");
  check(paid(addrOf(W.organizer.pkh)) >= organizerFee, `organizer fee ≥ ${organizerFee}`);
  check(paid(addrOf(W.deploy.pkh)) >= platformFee, `platform fee ≥ ${platformFee}`);
  return `organizerFee ${organizerFee}, platformFee ${platformFee}`;
});

await criterion("M2 · QR firmado y verificado", async () => {
  const signerFor = (w: RoleWallet) => ({
    signData: async (payloadHex: string) => {
      const sig = await w.wallet.signData(payloadHex, w.address);
      return { signature: sig.signature, key: sig.key };
    },
  });
  const qr = await clients.buyer2.createTicketQr(signerFor(W.buyer2), evA, single);
  const ok = await clients.staff1.verifyTicketQr(qr, { now: Date.now(), maxAgeMs: 120_000, skewMs: 60_000 });
  check(ok.valid && ok.owner === W.buyer2.pkh, `QR of #${single} by buyer2 is valid`);
  const stale = await clients.buyer1.createTicketQr(signerFor(W.buyer1), evA, single);
  const bad = await clients.staff1.verifyTicketQr(stale, { now: Date.now(), maxAgeMs: 120_000, skewMs: 60_000 });
  check(!bad.valid && bad.reason === "not_owner", "QR of the same ticket by the previous owner is rejected (not_owner)");
});

await criterion("M2 · Canjear con co-firma del staff (Redeem { code, amount } por tipo)", async () => {
  await redeem("A.redeem.merch", evA, mixed, MERCH, 1, W.buyer1, W.staff1);
  await redeem("A.redeem.drink", evA, mixed, DRINK, 1, W.buyer1, W.staff2);
  const u = await ticketUtxoOf(evA, mixed);
  check(qty(u, evA + voucherTokenName(MERCH)) === 0n && qty(u, evA + voucherTokenName(DRINK)) === 0n,
    `ticket #${mixed}: MERCH and DRINK redeemed, one type per tx`);
  await redeem("A.redeem.drink2", evA, single, DRINK, 1, W.buyer2, W.staff1);
  const v = await ticketUtxoOf(evA, single);
  check(qty(v, evA + voucherTokenName(DRINK)) === 1n, `ticket #${single}: 1 of 2 DRINK redeemed by the resale buyer`);
});

// ===================================================================== M3 (funds)

console.log("\n=== M3: mark absent, distribute, release > 40 in 2 batches, close lots ===");

const B_TICKETS = 44;
const evB = await createEvent("B", (now) => ({
  organizer: W.organizer.pkh,
  ticketPrice: 2n * ADA,
  maxResaleSurcharge: 0,
  resaleFee: 0,
  maxTickets: B_TICKETS,
  lotCount: 20,
  vouchersPerTicket: 0,
  staff: [
    { pkh: W.staff1.pkh, payment: { kind: "Percentage", bp: 1_000 } },
    { pkh: W.staff2.pkh, payment: { kind: "Percentage", bp: 500 } },
  ],
  eventDate: now + 6 * 60_000,
  distributionDate: now + 9 * 60_000,
}));

await criterion("M3 · Marcar ausente", async () => {
  await step("B.markAbsent", () => clients.organizer.markAbsent(evB, W.staff2.pkh), [W.organizer]);
  const ev = await eventOf(evB);
  check(ev.staff.find((s) => s.pkh === W.staff2.pkh)?.active === false, "staff2 is absent");
});

await bulkBuy("B.bulk", evB, W.buyer1, B_TICKETS);
check((await eventOf(evB)).soldCount === B_TICKETS, `event B sold ${B_TICKETS} tickets`);

// ===================================================================== M3 (cancel)

console.log("\n=== M3: cancel, refunds (also after a resale), close lots ===");

const evC = await createEvent("C", (now) => ({
  organizer: W.organizer.pkh,
  ticketPrice: 2n * ADA,
  maxResaleSurcharge: 5_000,
  resaleFee: 500,
  maxTickets: 4,
  lotCount: 2,
  vouchersPerTicket: 1,
  vouchers: [DRINK],
  staff: [{ pkh: W.staff1.pkh, payment: { kind: "Percentage", bp: 1_000 } }],
  eventDate: now + 60 * 60_000,
  distributionDate: now + 70 * 60_000,
}));
const c1 = await buy("C.buy1", evC, W.buyer1);
const c2 = await buy("C.buy2", evC, W.buyer1);
const c3 = await buy("C.buy3", evC, W.buyer2);
await step("C.list", () => clients.buyer1.listTicket(evC, c1, 2_000_000n), [W.buyer1]);
await step("C.buyResale", () => clients.buyer2.buyResale(evC, c1, { pkh: W.buyer2.pkh }), [W.buyer2]);

await criterion("M3 · Cancelar", async () => {
  await step("C.cancel", () => clients.organizer.cancelEvent(evC), [W.organizer]);
  check((await eventOf(evC)).status === "Cancelled", "event C is Cancelled");
});

await criterion("M3 · Cada dueño reclama su reembolso (incluso después de una reventa)", async () => {
  await step("C.refund.resold", () => clients.buyer2.claimRefund(evC, c1), [W.buyer2]);
  await step("C.refund.locked", () => clients.buyer1.claimRefund(evC, c2), [W.buyer1]);
  await step("C.withdraw.cancelled", () => clients.buyer2.withdrawTicket(evC, c3), [W.buyer2]);
  await step("C.refund.wallet", () => clients.buyer2.claimRefund(evC, c3), [W.buyer2]);
  await step("C.burn.afterRefund", () => clients.buyer2.burnTicket(evC, c3), [W.buyer2]);
  const escrows = (await withBackoff(() => provider.fetchAddressUTxOs(scripts.escrow.address))).filter((u) => {
    try {
      return decodeEscrowDatum(u.output.plutusData!).eventPolicy === evC;
    } catch {
      return false;
    }
  });
  check(escrows.length === 0, "event C has no escrow left: all 3 refunds claimed (#" + c1 + " after a resale)");
});

await criterion("M3 · Cerrar los lotes (evento cancelado)", async () => {
  await closeAllLots("C.closeLots", evC);
  check((await eventOf(evC)).lots.length === 0, "event C has no lots left");
});

// ============================================== M2 tail: withdraw and burn

console.log("\n=== M2: withdraw after the date and burn 222 + 100 ===");
await waitChain("event A distributionDate", (await eventOf(evA)).distributionDate);

await criterion("M2 · Retirar después de la fecha y quemar el par 222 + 100", async () => {
  let owner = state.get<Role>("A.withdraw.owner");
  if (!owner) {
    const ticket = decodeTicketDatum((await ticketUtxoOf(evA, mixed)).output.plutusData!);
    owner = Object.values(W).find((wallet) => wallet.pkh === ticket.owner)?.role;
    if (owner !== "buyer1" && owner !== "buyer2") throw new Error("unexpected ticket owner");
    state.set("A.withdraw.owner", owner);
  }
  const holder = W[owner];
  const unit = evA + userTokenName(mixed);
  if (!state.done("A.burn")) {
    await step("A.withdraw", () => clients[owner].withdrawTicket(evA, mixed), [holder]);
    const held = await withBackoff(() => provider.fetchAddressUTxOs(holder.address, unit));
    check(held.length === 1 && qty(held[0]!, unit) === 1n, `222 of #${mixed} reached ${owner}`);
  }
  await step("A.burn", () => clients[owner].burnTicket(evA, mixed), [holder]);
  const [user, reference] = await Promise.all([
    withBackoff(() => provider.fetchAddressUTxOs(holder.address, unit)),
    withBackoff(() => provider.fetchAddressUTxOs(scripts.ticketReference.address, evA + referenceTokenName(mixed))),
  ]);
  check(user.length === 0 && reference.length === 0, `222 + 100 of #${mixed} burned`);
});

// ====================================================== M3 tail: payouts

console.log("\n=== M3: distribute and release ===");
await waitChain("event B distributionDate", (await eventOf(evB)).distributionDate);

await criterion("M3 · Repartir (Distribute)", async () => {
  await step("B.distribute", () => clients.executor.distribute(evB), [W.executor]);
  check((await eventOf(evB)).status === "Distributing", "event B is Distributing");
});

await criterion("M3 · Liberar más de 40 UTxOs en 2 batches con montos de §8", async () => {
  const n = await releaseAll("B.release", evB);
  check(n === 2, `event B released in ${n} batches`);
  return `${n} batches`;
});

await criterion("M3 · Cerrar los lotes (después de la fecha)", async () => {
  await closeAllLots("B.closeLots", evB);
  check((await eventOf(evB)).lots.length === 0, "event B has no lots left");
});

await criterion("Extra · Evento A: Distribute, Release con padding y CloseLot sin vender todo", async () => {
  await step("A.distribute", () => clients.executor.distribute(evA), [W.executor]);
  await releaseAll("A.release", evA);
  await closeAllLots("A.closeLots", evA);
});

// ================================================================ summary

const endBalances = await balances("end");
console.log("\n=== Results ===");
for (const r of results) console.log(`${r.ok ? "✅" : "❌"} ${r.criterion}${r.note ? ` — ${r.note}` : ""}`);
console.log("\n=== ExUnits (Koios tx_info) ===");
for (const m of measured) {
  for (const r of m.redeemers) console.log(`${m.step}\t${r.purpose}\tmem ${r.mem}\tcpu ${r.steps}`);
  const tot = m.redeemers.reduce((a, r) => ({ mem: a.mem + r.mem, steps: a.steps + r.steps }), { mem: 0, steps: 0 });
  console.log(`${m.step}\tTOTAL (${m.redeemers.length} redeemers)\tmem ${tot.mem}\tcpu ${tot.steps}\tfee ${m.fee}\tsize ${m.size}\t${m.txHash}`);
}
state.set("endBalances", endBalances);
state.set("results", results);
if (results.some((r) => !r.ok)) process.exit(1);
