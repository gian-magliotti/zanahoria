# Carrot

Event ticketing on Cardano: escrowed ticket payments, capped resale and automatic staff payouts.

Carrot is a ticketing platform where the rules of a ticket are kept by a
contract instead of by an intermediary: how much it can be resold for, how much
the organizer earns from resales, when the money is released and how it is
split between the staff and the organizer. Fans get the ticket price back if
the event is cancelled, and the platform charges a 2.5% fee by default.

The project (`zanahoria`) was built for the [alwaystrue hackathon](https://alwaystrue.io/hackathon),
starting from [cardano-init](https://github.com/input-output-hk/cardano-init),
with the platform's fees and emergency pause kept in IOG's
[contracts-library](https://github.com/input-output-hk/contracts-library).
The business case is in the [pitch](docs/pitch/carrot-pitch.pdf).

## Table of Contents

- [What Carrot does](#what-carrot-does)
- [Why it matters](#why-it-matters)
- [Business model](#business-model)
- [Try it](#try-it)
- [Team](#team)
- [For developers](#for-developers)
  - [Security](#security)
  - [Install](#install)
  - [Usage](#usage)
  - [Architecture](#architecture)
  - [Components](#components)
  - [Network](#network)
  - [Contributing](#contributing)
  - [License](#license)

## What Carrot does

Take an organizer who sells 1,000 tickets for a festival:

1. **The organizer creates the event**: the price, how many tickets, who works
   at it and what percentage each staff member earns, the maximum resale price
   and the organizer's royalty, and the vouchers each ticket includes (say, two
   drinks).
2. **A fan buys a ticket** from the web app. The payment does not go to the
   organizer yet: the contract keeps it until the distribution date the
   organizer chose.
3. **If the fan cannot go, they resell it** through Carrot, never above the
   maximum price. The organizer earns the royalty they chose on every resale.
4. **On the night**, the staff scan the ticket at the door, and at the bar the
   fan spends a voucher with a staff member's approval.
5. **After the distribution date, the money is split**: each staff member who
   worked gets their percentage and the organizer gets the rest. Anyone can
   start the payout, so nobody has to be trusted to do it. **If the organizer
   cancels before the event**, every ticket holder takes back the ticket price.

| Actor | What Carrot lets them do |
|---|---|
| Organizer | Create an event (price, lots, staff and their percentages, resale cap and royalty, vouchers), mark staff absent, cancel before the event, close lots. Receives what is left of the escrow. |
| Participant | Buy a ticket (for themselves or someone else), list it for resale up to the cap, redeem vouchers, take the ticket to their wallet after the distribution date, claim a refund if the event is cancelled. |
| Staff | Co-sign voucher redemptions at the bar and scan tickets at the door. Receives its percentage of the escrow if active. |
| Platform | Set the fees and pause sales through Settings. Receives the platform fees; it can never move tickets or escrowed funds. |

## Why it matters

Ticket fees are high and hard to see. In a sample of events, the U.S. Government
Accountability Office found that primary and secondary ticketing companies
charged total fees averaging **27%** and **31%** of the ticket's price
([GAO-18-347](https://www.gao.gov/products/GAO-18-347), 2018; the same figures
are in the Congressional Research Service report
[R48179](https://www.everycrsreport.com/files/2025-04-22_R48179_cd0e6982c75e41850c007457526ff96c2371fa63.html),
2025). Since May 12,
2025, U.S. rules require live-event tickets to show their total price up front
([FTC](https://www.ftc.gov/business-guidance/resources/rule-unfair-or-deceptive-fees-frequently-asked-questions)).

With Carrot:

- **The fee is small and known in advance**: 2.5% of the price by default, plus
  the Cardano network fee.
- **The organizer sets the resale rules** (maximum price and royalty), and the
  contract enforces them on every resale.
- **The money waits in the contract**, not in anyone's account, until it is
  split or refunded.
- **The platform cannot touch tickets or ticket money**, and pausing the
  platform never freezes what belongs to fans, staff or organizers.

## Business model

Carrot earns a fee on every sale, paid in the same transaction as the sale:

- **Primary sale**: `fee_fixed + price × fee_bp / 10 000`. The platform
  launches with 2.5% of the price and no fixed part.
- **Resale**: 1% of the ticket's original price.
- **The buyer pays the network fee**, so a sale costs the platform nothing on
  chain. The platform admin can change the fees later: a change is proposed
  first and applies after a waiting period set when the platform is launched
  (zero on the preprod test deployment).

| Illustrative event (our assumptions, not a projection) | |
|---|---|
| 1,000 tickets × 20 ADA | 20,000 ADA sold |
| Primary fees (2.5%) | 500 ADA |
| 200 resales (1% of 20 ADA each) | 40 ADA |
| **Platform revenue for the event** | **540 ADA** |

The [pitch](docs/pitch/carrot-pitch.pdf) covers the market, the competition and
the plan, with a source for every figure.

## Try it

Run the portals for fans, organizers, staff and the platform against the
preprod deployment below, with one command:

```bash
just frontend      # then open http://localhost:3000
```

Sign in with a CIP-30 browser wallet set to preprod, funded with test ADA from
the [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
The app reads the chain through Koios's public tier; for a higher rate limit,
copy `web/.env.example` to `web/.env.local` and add a Blockfrost, Demeter or
Koios key. To look around without a wallet, `CARROT_CHAIN=mock just frontend`
runs the app on a simulated chain with demo accounts. Setup details are in
[Run the app](#run-the-app).

### Preprod deployment

Carrot is deployed on **preprod** (network id 0). The values below were checked
against the chain through [Koios](https://koios.rest) and recomputed from the
current blueprint and [`off-chain/carrot.deployment.json`](off-chain/carrot.deployment.json).
[`docs/deploy/preprod.md`](docs/deploy/preprod.md) lists the deployment
transactions and the reference-script UTxOs.

| Script | Hash / policy ID | Address |
|---|---|---|
| Platform Settings (contracts-library) | NFT policy `d7563a73f2d27afc368a0b039f3be77de19022557eeb469c1b3da603`, token `settings` | `addr_test1wrt4vwnn7tf84lpk3g9s88emua77rypz24lwk35urv76vqchg8wxy` |
| `event` | `9237a3361d9aff272c63cb37f56386a21f4e5d64d2fc4d35054eac1f` | `addr_test1wzfr0gekrkd07fevv09n0atrs63p7njavnf0cnf4q482c8cyu3wx9` |
| `lot` | `a747df0e0146afaf5f2b094f3ecae22c370154958da11f11997bebfd` | `addr_test1wzn50hcwq9r2lt6l9vy570k2ugkrwq25jkx6z8c3n9a7hlglm5gzq` |
| `tickets` | `461286b3e1a21d658a398a55a3464a7d22f7c76fe6c88af888e068c9` | `addr_test1wprp9p4nux3p6ev28x99tg6xff7j9a78dlnv3zhc3rsx3jgqp2hpy` |
| `ticket_reference` | `4e5421307418a32cf6bf41ca527d67387648d5125ddbd10c91eac057` | `addr_test1wp89ggfswsv2xt8khaqu55navuu8vjx4zfwah5gvj84vq4cht3gmp` |
| `escrow` | `fa6363652f012b69afbdc9b303cdc803d0505237bb095b31c35c8ede` | `addr_test1wraxxcm99uqjk6d0hhymxq7deqpaq5zjx7asjke3cdwgahst2783n` |
| `escrow` stake credential (registered) | same as `escrow` | `stake_test17raxxcm99uqjk6d0hhymxq7deqpaq5zjx7asjke3cdwgahstzqlxe` |
| `event_policy` | one policy ID per event | none: it is a minting policy |

`event_policy` is parameterized by the event's seed UTxO and the `event` and
`lot` hashes, so every event has its own policy ID.
`just -f off-chain/Justfile events` lists every Carrot event on preprod.

The ticket life cycle (milestone M2) and the payouts and refunds (M3) were run
end to end on preprod against these scripts;
[`docs/deploy/preprod.md`](docs/deploy/preprod.md) lists every transaction with
its execution units. The events of the last full run:

| Event policy ID | Used for |
|---|---|
| `46f1db02bb6b8a1c2f90e0aa24f2f88179f2f46edfc0d161faedcdd7` | M2: resale with fees, voucher redemption, withdraw and burn |
| `a9d06e5368c004a097b4a52cabc131ab2898e87b2d33a95a6ca2d9ae` | M3: 44 tickets in 20 lots, paid out from 44 escrows in 2 batches |
| `4544bdedd0704ab4a26527327fe285715f16873e74e897f979b0b903` | M3: cancellation and refunds, one of them after a resale |

The platform runs with `fee_bp = 250`, `fee_fixed = 0`, `resale_fee_bp = 100`
and sales not paused. Any of these can be looked up on
[Cardanoscan preprod](https://preprod.cardanoscan.io).

## Team

| Line | Scope | Member |
|---|---|---|
| L1 | On-chain: platform, events, lots and primary sale | Franco Emanuel Morales ([@FrancoMorales1](https://github.com/FrancoMorales1)) |
| L2 | On-chain: CIP-68 tickets, vouchers, resale and escrow | Iván Adolfo Ahumada ([@i-ahumada](https://github.com/i-ahumada)) |
| L3 | Off-chain SDK (MeshJS) | Ezequiel Arce ([@EzequielArce](https://github.com/EzequielArce)) |
| L4 | App: API (NestJS) and web (Next.js) | Gian Franco Magliotti ([@gian-magliotti](https://github.com/gian-magliotti)) |

## For developers

The rest of this README is for people who build, run or review the code. The
protocol is specified in [`spec/carrot.md`](spec/carrot.md): its datums,
validators, transactions, formulas and invariants.

### Security

The validators are written in Aiken (Plutus V3) and follow the rules of
[`spec/carrot.md`](spec/carrot.md) §7. The protocol keeps these invariants
(§10):

- **One event per policy, bounded supply.** Each event has its own minting
  policy, created by spending a seed UTxO once. Its lots split the ticket
  numbers `1..max_tickets` without gaps or overlaps, and each number is sold once.
- **Every ticket is paid.** Minting a ticket requires, in the same transaction,
  an escrow output of at least the ticket price for that number and the
  platform fee.
- **Escrow exits.** Escrowed ADA leaves only through `Release` (after the
  distribution date, split as §8 says) or `Refund` (after a cancellation, to
  whoever holds that ticket).
- **The platform cannot move tickets or funds.** No rule accepts the platform
  key's signature in place of the organizer's or the owner's.
- **Pausing never freezes user value.** Settings only gates `Buy`, `List` and
  `BuyResale`; no action that returns value to a user reads it.
- **Custody.** A ticket leaves the contract only through `Withdraw`, by its
  owner, and changes owner only through a paid resale.

Some of these rules exist to stop *double satisfaction*, where two scripts in
one transaction count the same payment: a primary sale cannot share a
transaction with a resale or an escrow movement, and a `Release` accepts no
other script input. The organizer, staff and primary-sale buyer keys must be
28 bytes long, since a key of another length can never sign.

Each rule has positive and negative unit tests, the formulas and several rules
have property tests (with [`aiken-lang/fuzz`](https://github.com/aiken-lang/fuzz)),
and the CBOR encodings in [`spec/vectors/`](spec/vectors/) are asserted both by
the Aiken tests and by the off-chain encoders. Findings from the deferred tests
are logged in [`docs/testing/hallazgos-l2.md`](docs/testing/hallazgos-l2.md).

The contracts have **not been audited**, and contracts-library is pre-release
(v0.1.0): its behavior and script hashes may change between v0.x versions.

### Install

You need:

- [`just`](https://just.systems).
- [Aiken](https://aiken-lang.org) **v1.1.24** (pinned in [`on-chain/aiken.toml`](on-chain/aiken.toml)).
- [Node.js](https://nodejs.org) 22 (the version CI uses).
- For the devnet end-to-end tests: [Yaci DevKit](https://devkit.yaci.xyz)
  (`npm install -g @bloxbean/yaci-devkit@0.12.0`, the version CI uses). Without
  it, those tests are skipped.
- Optional: Docker, to run the app against a real Postgres instead of the
  embedded one.

```bash
git clone https://github.com/gian-magliotti/zanahoria.git
cd zanahoria
just build
```

### Usage

#### Build and test

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
```

#### Run the app

Carrot's portals (participants, organizers, staff, platform) run with one command:

```bash
just frontend        # builds backend + web, then serves http://localhost:3000 (API on :4000), on preprod
```

- Config (optional): copy `web/.env.example` to `web/.env.local`. It holds a preprod provider key (Blockfrost, Demeter or Koios; only the API reads it, and without one it uses Koios's public tier) and the optional UTXOS project id for Google/email sign-in.
- Chain: by default (`CARROT_CHAIN=real`) the app builds and submits real transactions against the preprod deployment, signed with a CIP-30 wallet or UTXOS sign-in. `CARROT_CHAIN=mock just frontend` runs it on a simulated chain kept by the API, with demo accounts on the sign-in page.
- Database: embedded Postgres (PGlite) by default; `docker compose up -d` plus `DATABASE_URL` uses a real Postgres.
- End-to-end tests of the portals: `just -f web/Justfile e2e` (Playwright).

##### Hosted demo (Render, free)

[`render.yaml`](render.yaml) deploys the API and the web as two free Render services, on preprod.

1. Render → **New → Blueprint** → pick this repository. Render reads `render.yaml`.
2. When asked, fill in:
   - `BACKEND_URL` (web): the API's URL, e.g. `https://carrot-api.onrender.com`.
   - `APP_DOMAIN` (API): the web's host, e.g. `carrot-web.onrender.com`.
   - `KOIOS_API_KEY` (API, optional): without a provider key the API shares Koios's public rate limit with Render's other apps.
   - `NEXT_PUBLIC_UTXOS_PROJECT_ID` (web, optional): enables Google/email sign-in. Whitelist the web's URL in the UTXOS dashboard.
3. Once both are live, open the web's URL. Free services sleep after 15 minutes without traffic, and the first visit takes about 50 s.

Events, tickets and money live on preprod; the API keeps users and the events' names and pictures in Render Postgres (`carrot-db`, free for 30 days). For a demo without wallets, set `CARROT_CHAIN=mock` and `CARROT_PUBLIC_DEMO=1` on the API and `NEXT_PUBLIC_CARROT_CHAIN=mock` on the web. That simulated chain lives in memory: on restart it starts over with the demo event.

#### Operate the platform

The off-chain component has the commands that deploy and run the platform
(from the project root, prefix them with `just -f off-chain/Justfile`):

```bash
just -f off-chain/Justfile deploy             # launch Settings, publish the reference scripts, register the escrow stake credential; writes carrot.deployment.json
just -f off-chain/Justfile platform           # show the current PlatformConfig and any pending proposal
just -f off-chain/Justfile platform-propose <feeBp> <feeFixed> <resaleFeeBp> <paused>
just -f off-chain/Justfile platform-apply     # apply a proposal once its delay has elapsed
just -f off-chain/Justfile pause              # stop Buy, List and BuyResale
just -f off-chain/Justfile unpause
just -f off-chain/Justfile events             # list the Carrot events on chain
CARROT_PREPROD_E2E=1 just -f off-chain/Justfile e2e-preprod   # run M2 and M3 end to end on preprod (spends test ADA)
```

#### Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to the public Koios API for `CARDANO_NETWORK` (`KOIOS_API_KEY` is optional; without it Koios is rate-limited). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

### Architecture

```
zanahoria/
├── Justfile             # build / test / clean for every component, plus `just frontend`
├── on-chain/            # Aiken validators (produce blueprint/plutus.json)
├── blueprint/           # CIP-57 Plutus blueprint, written by the on-chain build
├── off-chain/           # MeshJS SDK and CLI: transactions, queries, deployment
├── shared/              # Domain types and API contracts shared by the SDK, the API and the web
├── backend/             # API (NestJS + Postgres)
├── web/                 # Portals for participants, organizers, staff and the platform (Next.js)
├── devnet/              # Yaci DevKit: local devnet and end-to-end tests
├── spec/                # Protocol specification and CBOR/formula vectors
├── docs/                # Design document, work plan, preprod deployment, testing notes and the pitch
├── render.yaml          # Hosted demo on Render
└── AGENTS.md            # Guidance for AI coding agents (CLAUDE.md imports it)
```

On-chain and off-chain code meet only through the blueprint and the root
`.env` (connection details); see [`AGENTS.md`](AGENTS.md).

### Components

#### On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

#### Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

#### Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

### Network

The active network is controlled by a single variable — `CARDANO_NETWORK` in [`.env`](.env) — which every component reads at runtime. This project is generated for **preview**:

```bash
CARDANO_NETWORK=preview
```
The preprod deployment and `just frontend` target **preprod** (`just frontend`
sets `CARDANO_NETWORK=preprod` for the API). To target a different network, edit that one line to `preview`, `preprod`, or `mainnet` and re-run your component's `just` task. Public networks are reached through [Koios](https://koios.rest); a `KOIOS_API_KEY` (e.g. free tier) is optional and only raises the rate limit — set it in `off-chain/.env.local`.

### Contributing

The specification is the contract between the four lines: read
[`spec/carrot.md`](spec/carrot.md) before changing a validator or a transaction,
and update it in the same pull request. The work plan per line is in
[`docs/plan/`](docs/plan/README.md). Pull requests go to `main` and need
`just build` and `just test` to pass in CI, which also runs the devnet
end-to-end tests and the portals' Playwright tests. Questions and proposals go in the
[issues](https://github.com/gian-magliotti/zanahoria/issues).

### License

[MIT](LICENSE).
