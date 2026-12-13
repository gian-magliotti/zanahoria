# Carrot protocol

> **Status: interface contract v0.1 (Phase 0).** Sections 4–8 are the contract
> the four work lines build against (see [`docs/plan/README.md`](../docs/plan/README.md)).
> Changing them requires a PR reviewed by every line that consumes them.
> Source of intent: [`docs/Carrot - Análisis y Diseño.md`](../docs/Carrot%20-%20An%C3%A1lisis%20y%20Dise%C3%B1o.md).
> Deviations from that document are tagged **[D-n]** and justified in
> [`docs/plan/README.md` § Decisiones](../docs/plan/README.md#decisiones-de-diseño-y-ambigüedades-del-documento).

## 1. Overview

Carrot is an event-ticketing and staff revenue-split protocol. An organizer
creates an event on-chain; participants buy CIP-68 tickets whose payment is
held in an escrow until a distribution date, when anyone can split it between
the active staff (by percentage) and the organizer (the rest). Tickets live in
a script, owned through their datum, so resale is only possible through the
contract (capped price, royalties on the original price). Each ticket carries
N vouchers of the types the organizer lists (e.g. drinks, merch), handed out
round-robin by ticket number, that are burned at the bar with the co-signature
of an active staff member. Platform fees and the emergency pause live in a
contracts-library **Settings** instance.

## 2. Actors

| Actor | Identified by | Powers |
|---|---|---|
| Platform admin | key credential of the Settings instance (`propose_auth`/`apply_auth`) | Launch the platform; propose/apply `PlatformConfig` (fees, `paused`). Never moves tickets or funds. |
| Organizer | `EventDatum.organizer` (PKH) | Create event, mark staff absent, update vouchers, cancel (before `event_date`), close lots. Receives the remainder of the escrow. |
| Staff | `StaffMember.pkh` | Co-signs voucher redemptions; scans QRs at the door (off-chain). Receives its percentage if active. |
| Owner | `TicketDatum.owner` (PKH) | List/unlist, redeem vouchers, withdraw, burn, claim refund. |
| Buyer | `buyer` in the redeemer | Buys a ticket (primary or resale). No signature required: a ticket can be bought for someone else. |
| Anyone | — | `Distribute`, `Release`. |

## 3. Naming (design document → code)

The application is written in English. Datum and action names map as follows.

| Document (ES) | Code (EN) | Document (ES) | Code (EN) |
|---|---|---|---|
| `ConfigPlataforma` | `PlatformConfig` | `DatumLote` / `AccionLote` | `LotDatum` / `LotAction` |
| `Moneda` | `Currency` | `Comprar` / `CerrarLote` | `Buy` / `CloseLot` |
| `Pago = Porcentaje` | `Payment = Percentage` | `DatumEscrow` / `AccionEscrow` | `EscrowDatum` / `EscrowAction` |
| `MiembroStaff` | `StaffMember` | `Liberar` / `Reembolsar` | `Release` / `Refund` |
| `EstadoEvento` | `EventStatus` | `DatumEntrada` / `AccionEntrada` | `TicketDatum` / `TicketAction` |
| `EnVenta` / `Cancelado` / `Repartiendo` | `OnSale` / `Cancelled` / `Distributing` | `Publicar` / `Despublicar` | `List` / `Unlist` |
| `DatumEvento` / `AccionEvento` | `EventDatum` / `EventAction` | `ComprarReventa` / `Canjear` / `Retirar` | `BuyResale` / `Redeem` / `Withdraw` |
| `MarcarAusente` / `ActualizarVouchers` | `MarkAbsent` / `UpdateVouchers` | `AccionReferencia.Quemar` | `ReferenceAction.BurnReference` |
| `Cancelar` / `Repartir` | `Cancel` / `Distribute` | `AccionMinteoEvento` + `AccionMinteo` | `MintAction` **[D-1]** |
| `desde` / `hasta` / `vendidas` | `first` / `last` / `sold` | `CrearEvento` / `QuemarLote` | `CreateEvent` / `BurnLot` |
| `dueño` / `publicada` | `owner` / `listed` | `MintearEntrada` / `CanjearVoucher` / `QuemarEntrada` | `MintTicket` / `RedeemVoucher` / `BurnTicket` |
| `fecha_evento` / `fecha_reparto` | `event_date` / `distribution_date` | `cierre_reventa` / `fecha_retiro` | `resale_close` / `withdraw_from` |

## 4. Assets

### 4.1 One policy per event **[D-1]**

Every event has its own minting policy `E = event_policy(seed, event_script, lot_script)`.
`E` is also the event's identifier (`event_policy` in every datum). All the
event's tokens live under `E`:

| Token | Asset name | Quantity | Lives at |
|---|---|---|---|
| Event NFT | `"EVENT"` (`4556454e54`) | 1 | `event` script |
| Lot token | `"LOT"` (`4c4f54`) | K in total, exactly 1 per lot UTxO | `lot` script |
| User token (CIP-68 222) | `#000de140 ++ ascii(n)` | 1 per ticket | `tickets` script, later the owner's wallet |
| Reference NFT (CIP-68 100) | `#000643b0 ++ ascii(n)` | 1 per ticket | `ticket_reference` script |
| Voucher (one token per type) | `"VOUCHER_" ++ code` (`564f55434845525f ++ code`) | `vouchers_per_ticket` per ticket, split by type (§7.3) | next to the 222 |

`ascii(n)` is the decimal representation of the ticket number without leading
zeros (`n ≥ 1`), as ASCII bytes. Example: ticket 24 → 222 name
`000de1403234`, 100 name `000643b03234` **[D-10]**.

A voucher `code` is any byte string of 1 to 16 bytes (`EventDatum.vouchers`),
so a voucher name is 9 to 24 bytes long and starts with `V` (`0x56`): it can
never be mistaken for `EVENT`, `LOT` or a 222/100 name (`0x00…`), and it sorts
after every 222/100 name. `is_voucher_name(name)` is `"VOUCHER_"` followed by a
valid code. Codes' display names and images live off-chain (L4) **[L2.12]**.

### 4.2 Platform Settings NFT

The platform is one instance of contracts-library **Settings** (`settings_typed`
variant, shipped precompiled in `@contracts-library/meshjs`, not in our
blueprint). Its NFT (token name `settings`) identifies the Settings UTxO, whose
`SettingsDatum.current` is a `PlatformSettings` (§5).

## 5. Types (`on-chain/lib/carrot/types.ak`)

```aiken
use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{AssetName, PolicyId}

pub type Bp = Int            // basis points, 10_000 = 100%
pub type Lovelace = Int
pub type PosixMs = Int       // POSIX time in milliseconds

/// Empty policy and name = ADA. The MVP only accepts ADA.
pub type Currency { policy: PolicyId, name: AssetName }

/// Open sum type: fixed amounts or per-sale commissions can be added later.
pub type Payment { Percentage { bp: Bp } }

pub type StaffMember { pkh: VerificationKeyHash, payment: Payment, active: Bool }

pub type EventStatus { OnSale  Cancelled  Distributing }

pub type EventDatum {
  organizer: VerificationKeyHash,
  event_policy: PolicyId,
  currency: Currency,
  ticket_price: Int,              // >= 2_000_000 lovelace
  max_resale_surcharge: Bp,       // resale cap over the original price
  resale_fee: Bp,                 // royalty to the organizer, on the original price
  max_tickets: Int,
  lot_count: Int,                 // K
  vouchers_per_ticket: Int,
  staff: List<StaffMember>,       // <= 10, unique pkhs, sum(bp) <= 10_000
  event_date: PosixMs,
  distribution_date: PosixMs,
  status: EventStatus,
  vouchers: List<ByteArray>,      // <= 10 codes of 1..16 bytes, repeats allowed;
                                  // empty iff vouchers_per_ticket == 0 [L2.12]
}

pub type EventAction {
  MarkAbsent { staff_pkh: VerificationKeyHash }
  UpdateVouchers { vouchers: List<ByteArray>, amount: Int }
  Cancel
  Distribute
}

pub type LotDatum { event_policy: PolicyId, first: Int, last: Int, sold: Int }

pub type LotAction { Buy { buyer: VerificationKeyHash }  CloseLot }

pub type EscrowDatum {
  event_policy: PolicyId,
  buyer: VerificationKeyHash,     // primary buyer, informational
  number: Int,                    // ticket the payment belongs to [D-2]
  amount: Int,                    // informational; accounting uses the UTxO value [D-8]
}

pub type EscrowAction { Release  Refund }

pub type TicketDatum {
  event_policy: PolicyId,
  number: Int,
  owner: VerificationKeyHash,
  organizer: VerificationKeyHash,
  currency: Currency,
  original_price: Int,
  max_price: Int,
  resale_fee: Bp,
  resale_close: PosixMs,          // = event_date
  withdraw_from: PosixMs,         // = distribution_date
  listed: Option<Int>,            // price in currency units
}

pub type TicketAction {
  List { price: Int }
  Unlist
  BuyResale { buyer: VerificationKeyHash }
  Redeem { code: ByteArray, amount: Int }
  Withdraw
}

pub type ReferenceAction { BurnReference }

pub type MintAction { CreateEvent  BurnLot  MintTicket  RedeemVoucher  BurnTicket }

pub type PlatformConfig {
  platform_pkh: VerificationKeyHash,
  fee_bp: Bp,
  fee_fixed: Lovelace,
  resale_fee_bp: Bp,
  paused: Bool,
}

/// `SettingsDatum.current`. `settings_typed` only accepts `Constr(0, [_])`,
/// hence the single-field wrapper.
pub type PlatformSettings { config: PlatformConfig }

/// CIP-68 reference datum (label 100).
pub type Cip68Datum { metadata: Pairs<ByteArray, Data>, version: Int, extra: Data }
```

Encoding: every record is `Constr 0 [fields in declaration order]`. Sum types
use the declaration order as constructor index (`OnSale`=0, `Cancelled`=1,
`Distributing`=2; `CreateEvent`=0 … `BurnTicket`=4; `List`=0 … `Withdraw`=4;
`Buy`=0, `CloseLot`=1; `Release`=0, `Refund`=1; `MarkAbsent`=0 … `Distribute`=3).
`Option`: `Some(x)` = `Constr 0 [x]`, `None` = `Constr 1 []`. `Bool`:
`False` = `Constr 0 []`, `True` = `Constr 1 []`.

**Test vectors.** `spec/vectors/*.json` hold sample values and their CBOR hex.
The on-chain side produces them (`aiken check`) and asserts them; the
off-chain side asserts that its encoders produce the same bytes. A vector
mismatch is a contract break.

## 6. Scripts and parameters

| Script (blueprint title prefix) | Purposes | Parameters | Redeemer |
|---|---|---|---|
| `ticket_reference.ticket_reference` | spend | — | `ReferenceAction` |
| `escrow.escrow` | spend, withdraw, publish | — | `EscrowAction` |
| `tickets.tickets` | spend | `settings_policy: PolicyId`, `settings_name: AssetName` | `TicketAction` |
| `lot.lot` | spend | `settings_policy`, `settings_name`, `tickets_script: ScriptHash`, `reference_script: ScriptHash`, `escrow_script: ScriptHash` | `LotAction` |
| `event.event` | spend | — | `EventAction` |
| `event_policy.event_policy` | mint | `seed: OutputReference`, `event_script: ScriptHash`, `lot_script: ScriptHash` | `MintAction` |

Parameters are applied off-chain in this order (no cycles): `ticket_reference`,
`escrow`, `tickets`, `lot`, `event`, then `event_policy` once per event.

**Canonical address** of a script `h`: payment credential `Script(h)`, no stake
credential. Every output a validator *creates* must use the canonical address.

The escrow script's stake credential must be registered once per deployment
(withdraw-zero; its `publish` handler only accepts registration).

## 7. Validator rules

### 7.0 Conventions

- `signed_by(pkh)`: `contracts_library/authorization.is_authorized(VerificationKey(pkh), …)`.
- `paid_to(pkh)`: sum of the lovelace of all outputs whose **payment
  credential** is `VerificationKey(pkh)` (any stake credential) **[D-12]**. When
  a rule requires payments to several parties, requirements are aggregated per
  PKH before comparing (`paid_to(p) ≥ Σ required(p)`). A required amount of 0
  requires no output **[X-6]**.
- `before(t)`: the validity range has a finite upper bound and lies entirely
  before `t`. `after(t)`: finite lower bound and the range lies entirely at or
  after `t`. Infinite bounds fail.
- `event_ref(E)`: the reference input holding `E."EVENT"`, decoded as
  `EventDatum`. Authentic by construction (the NFT is unique and never leaves
  the `event` script).
- `config()`: `PlatformSettings.config` read with
  `contracts_library/settings/utils.get_settings_datum` from the reference
  input holding the settings NFT given by the validator's parameters.
- **Continuation** of a spent script UTxO: exactly one output at the same
  address that holds the same authenticating token; inline datum; same
  `reference_script`; lovelace not lower; non-ADA value as stated by the rule.
- `ticket_price ≥ 2_000_000`, `MAX_STAFF = 10`, `MAX_LOTS = 20`, `BP = 10_000`.

### 7.1 `event_policy` (mint)

| Redeemer | Must hold |
|---|---|
| `CreateEvent` | `seed` is spent. `mint(E) = {EVENT: 1, LOT: K}` exactly. One output holds `EVENT`: canonical `event_script` address, no other `E` token, inline `EventDatum d` with: `d.event_policy = E`, `status = OnSale`, `currency = ADA`, `ticket_price ≥ 2 ADA`, `max_tickets ≥ 1`, `1 ≤ lot_count = K ≤ min(max_tickets, MAX_LOTS)`, `valid_vouchers(d.vouchers, d.vouchers_per_ticket)` (§8), `0 ≤ resale_fee ≤ BP`, `max_resale_surcharge ≥ 0`, `len(staff) ≤ MAX_STAFF`, unique staff pkhs, `d.organizer` and every staff pkh 28 bytes long (a key of another length can never sign), every member `active`, every `bp ≥ 0` **[D-18]**, `Σ bp ≤ BP`, `event_date ≤ distribution_date`, `before(event_date)`; signed by `d.organizer`. Exactly K outputs hold one `LOT` each: canonical `lot_script` address, no other `E` token, `LotDatum{event_policy = E, sold = 0}`; taken **in output order** their ranges satisfy `first₀ = 1`, `firstᵢ₊₁ = lastᵢ + 1`, `firstᵢ ≤ lastᵢ`, `last_K = max_tickets`. |
| `BurnLot` | Every `E` quantity in `mint` is negative and named `LOT`. (Conditions are enforced by `lot.CloseLot`.) |
| `MintTicket` | Exactly one input holds `E.LOT` (so `lot.Buy` runs). `mint(E)` is exactly `{222(n): 1, 100(n): 1}` for a single `n`, plus zero or more voucher names (`is_voucher_name`, §4.1), each with quantity `≥ 1`. (The number, and which voucher types and how many, are checked by `lot.Buy`; without a `LOT` input no voucher can be minted.) |
| `RedeemVoucher` | `mint(E) = {voucher_name: −q}` with `q > 0` for a **single** voucher type (`is_voucher_name`), nothing else. |
| `BurnTicket` | Every `E` quantity is negative; names are only `222(n)`, `100(n)` and voucher names of any type; every `222(n)` is `−1` and is paired with `100(n)` at `−1`, and vice versa. |

### 7.2 `event` (spend)

Common: the spent input holds `d.event_policy."EVENT"`; continuation keeps
`EVENT`, the same non-ADA value and `reference_script`; the continuation
datum equals `d` except for the field each rule changes.

| Redeemer | Must hold |
|---|---|
| `MarkAbsent{staff_pkh}` | `signed_by(d.organizer)`, `d.status = OnSale`, `before(d.distribution_date)`, `staff_pkh` is an active member; the new staff list is the same list, in the same order, with that member `active = False`. |
| `UpdateVouchers{vouchers, amount}` *(stretch)* | `signed_by(d.organizer)`, `d.status = OnSale`, `valid_vouchers(vouchers, amount)` (§8, the same rule as `CreateEvent`); only `vouchers_per_ticket := amount` and `vouchers := vouchers` change. It applies to future sales only: tickets already sold keep their vouchers, and the round continues by ticket number with the new list. |
| `Cancel` | `signed_by(d.organizer)`, `d.status = OnSale`, `before(d.event_date)` **[D-6]**; `status → Cancelled`. |
| `Distribute` | `d.status = OnSale`, `after(d.distribution_date)`; `status → Distributing`. No signature. |

### 7.3 `lot` (spend)

Common: the spent input holds exactly one `d.event_policy."LOT"`;
`ev = event_ref(d.event_policy)`.

| Redeemer | Must hold |
|---|---|
| `Buy{buyer}` | `!config().paused`; `buyer` is 28 bytes long; `ev.status = OnSale` (sales stay open after `event_date`, for door sales, until `Distribute`; the organizer can stop them earlier with `CloseLot`); the tx has exactly **one** input at `lot_script` **[X-9]** (the validator reads `lot_script` from the spent input's own address) and none at `tickets_script` or `escrow_script`, so a primary sale never shares a transaction with a resale or an escrow movement that could count the same platform fee output (issue #1); `d.sold < d.last − d.first + 1`; let `n = d.first + d.sold`, `V = ticket_vouchers(ev, n)` (§8). Continuation: same value (lovelace not lower), datum `d` with `sold + 1`. `mint(E) = {222(n): 1, 100(n): 1} ∪ V`. **Ticket output** (the one holding `E.222(n)`): canonical `tickets_script` address, non-ADA value exactly `{E.222(n): 1} ∪ V`, no reference script, inline `TicketDatum` equal to `{event_policy: E, number: n, owner: buyer, organizer: ev.organizer, currency: ev.currency, original_price: ev.ticket_price, max_price: max_price(ev), resale_fee: ev.resale_fee, resale_close: ev.event_date, withdraw_from: ev.distribution_date, listed: None}`. **Reference output** (holding `E.100(n)`): canonical `reference_script` address, non-ADA value exactly `{E.100(n): 1}`, inline datum that decodes as `Cip68Datum` **[D-9]**. **Escrow output**: canonical `escrow_script` address, ADA only, no reference script, lovelace `≥ ev.ticket_price`, inline `EscrowDatum{event_policy: E, buyer, number: n, amount: ev.ticket_price}`. **Platform fee**: `paid_to(config().platform_pkh) ≥ platform_fee(ev.ticket_price)`. |
| `CloseLot` | `signed_by(ev.organizer)`; `d.sold = d.last − d.first + 1` **or** `after(ev.event_date)` **or** `ev.status = Cancelled`; `mint(E).LOT = −(E.LOT held by the inputs)`, which is one per lot input, and no output holds `E.LOT` (several lots may close in one tx) **[D-11]**. |

The off-chain SDK closes up to 16 eligible lots per transaction to leave
room in the execution budget. Submit and confirm each batch before building
the next one from the remaining lots.

### 7.4 `tickets` (spend)

Common: the spent input holds exactly one `d.event_policy.222(d.number)`
(otherwise it can never be spent: garbage or a copied datum, EC-L2-05).
Continuation = the single output holding that 222, with the §7.0 checks (same
address, stake credential included; inline datum decoding as `TicketDatum`;
same `reference_script`; lovelace not lower). "Same value" means the same
non-ADA value (the 222 and the vouchers); lovelace may only grow.

| Redeemer | Must hold |
|---|---|
| `List{price}` | `signed_by(d.owner)`; `!config().paused`; `0 ≤ price ≤ d.max_price`; `before(d.resale_close)`; continuation with the same value and `d` with `listed = Some(price)`. Re-listing at a new price is allowed. |
| `Unlist` | `signed_by(d.owner)`; `d.listed ≠ None`; continuation with the same value and `listed = None`. Never reads Settings. |
| `BuyResale{buyer}` | `d.listed = Some(price)`; `before(d.resale_close)`; `ev = event_ref(E)` with `ev.status = OnSale` and `before(ev.event_date)` (L2.10: once the event is cancelled a listed ticket carries a refund of `original_price` **[D-2]**, so it could otherwise be bought below that and refunded in the same tx at the seller's expense; the authenticated `ev.event_date` also stops the resale of a 222 re-deposited with a forged datum after `Withdraw`, EC-L2-14); `!config().paused` **[D-5]**; exactly one input at the tickets script (its payment credential, any stake credential) **[X-9]**; aggregated payments: `d.owner ← price`, `d.organizer ← original_price × resale_fee / BP` **[D-4]**, `config().platform_pkh ← original_price × config().resale_fee_bp / BP` (`resale_fees`, §8: on `original_price`, never on the resale price; a total of 0 needs no output, so `price = 0` is a transfer that still pays the fees); continuation with the same value and `d` with `owner = buyer`, `listed = None`, every other field unchanged. `buyer` does not sign (§2). **Known gap:** unlike `lot.Buy`, the length of `buyer` is not checked, so a key that is not 28 bytes long locks the ticket for good (no one can sign `Unlist`, `Redeem` or `Withdraw` for it); only the payer loses, and the SDK only takes a valid key. Adding the check changes the `tickets` hash (#2). |
| `Redeem{code, amount}` | `amount > 0`; the input holds at least `amount` of `E.voucher_token_name(code)`; `d.listed = None`; `signed_by(d.owner)`; `ev = event_ref(E)` with `ev.status = OnSale` and `before(ev.distribution_date)`; some member `s` of `ev.staff` with `s.active`, `s.pkh ≠ d.owner`, `signed_by(s.pkh)` **[D-7]**; exactly one input at the tickets script; `mint(E) = {voucher_token_name(code): −amount}` exactly (one type per tx); continuation with the same datum and the input value minus `amount` of that type, every other voucher type intact **[L2.12]**. |
| `Withdraw` | `signed_by(d.owner)`; `after(d.withdraw_from)` **or** `event_ref(E).status = Cancelled`; no output whose payment credential is the tickets script (any stake credential) holds the 222: the ticket leaves the contract. A listed ticket can be withdrawn (the listing ends). The event is read only when the date has not been reached. Never reads Settings. |

The preprod flow builds `Withdraw` using the current owner recorded in the
ticket datum. After that transaction confirms, the holder can spend the
withdrawn 222 together with the matching 100 at `ticket_reference` to burn
the pair.

### 7.5 `ticket_reference` (spend)

`BurnReference`: among the assets of the spent input there is exactly one
whose name is a canonical `100(n)` (§4.1), of whatever policy `P`, and its
quantity is 1; the same tx mints `P.100(n) = −1` and `P.222(n) = −1`. The
datum is never read and no signature is required: whoever holds the 222 can
burn the pair.
Any UTxO at this address without such a token can never be spent.

### 7.6 `escrow` (spend, withdraw, publish)

- **spend** (`EscrowDatum d`, `EscrowAction`):
  - `Release`: the tx withdraws from the escrow's own stake credential
    (`is_authorized(Script(own_hash), …)`), so the batch rule below runs once.
  - `Refund` **[D-2]**: `event_ref(d.event_policy).status = Cancelled` and
    some **other** input of the tx holds `d.event_policy.222(d.number)` (the
    refund follows the ticket: from the wallet, or the ticket UTxO spent with
    `Withdraw`). The tx builder (the ticket holder) chooses the outputs.
- **withdraw** (`Release`): let `ins` = inputs whose payment credential is the
  escrow script (any stake credential). `ins ≠ []`, all hold only ADA and an
  inline `EscrowDatum` with the same `event_policy E`; every other input of
  the tx has a `VerificationKey` payment credential (wallet inputs only, e.g.
  the executor's fees), so no other script spent in the same tx (such as a
  `tickets.BuyResale` of another event) can count the same payout outputs
  (double satisfaction); `ev = event_ref(E)` with `ev.status = Distributing`;
  `total = Σ lovelace(ins)`; for each active member `s`:
  `share(s) = total × s.bp / BP`; `organizer_share = total − Σ share(s)`
  (absent members and rounding go to the organizer **[D-3]**); aggregated per
  PKH, `paid_to(p) ≥ Σ share(p)`. `withdraw` with `Refund` always fails.
- An escrow UTxO without datum can never be spent.
- **publish**: `contracts_library/withdraw_zero.accept_registration`.

## 8. Shared formulas (identical on- and off-chain, covered by vectors)

All operands are non-negative integers; `/` is floor division.

| Name | Definition |
|---|---|
| `default_lot_count(max)` | `min(10, max)` |
| `lot_ranges(max, K)` | `base = max / K`, `extra = max % K`; lot `i` (0-based) has `base + (i < extra ? 1 : 0)` tickets; `first₀ = 1`. E.g. `(25, 10)` → sizes `3,3,3,3,3,2,2,2,2,2`. |
| `max_price(ev)` | `ticket_price × (BP + max_resale_surcharge) / BP` |
| `platform_fee(price)` | `fee_fixed + price × fee_bp / BP` |
| `resale_fees(t)` | organizer `original_price × resale_fee / BP`; platform `original_price × resale_fee_bp / BP` |
| `release_shares(total, staff)` | active `s`: `total × s.bp / BP`; organizer: `total − Σ` |
| `user_token_name(n)` / `reference_token_name(n)` | `000de140 ++ ascii(n)` / `000643b0 ++ ascii(n)` |
| `voucher_token_name(code)` | `"VOUCHER_" ++ code` (`564f55434845525f ++ code`) |
| `valid_vouchers(vouchers, k)` | `k ≥ 0`; `len(vouchers) ≤ 10`; every code 1 to 16 bytes (repeats allowed); `vouchers = []` iff `k = 0` |
| `ticket_vouchers(ev, n)` | for `i` in `0..k−1` (`k = ev.vouchers_per_ticket`), one `voucher_token_name(ev.vouchers[((n−1)·k + i) mod len(ev.vouchers)])`, repeats summed. E.g. `vouchers = [DRINK, DRINK, MERCH]`, `k = 1` → tickets 1, 2, 3, 4 get DRINK, DRINK, MERCH, DRINK. On-chain it is computed per code, not per voucher: with `full = k / len`, `rest = k mod len`, `s = (n−1)·k mod len`, code `j` gets `full + (1 if (j − s) mod len < rest)`, so the cost depends on `len ≤ 10` and not on `k`. |
| Buyer's management cost (off-chain only) | `platform_fee(price)` + min-UTxO of the ticket output + min-UTxO of the reference output (plus fee padding up to min-UTxO when needed) |

## 9. Transactions

| Tx | Spends (redeemer) | Reference inputs | Mint (`E`) | Outputs | Signers / validity |
|---|---|---|---|---|---|
| Launch platform | admin seed | — | Settings NFT | Settings UTxO (`PlatformSettings`) | admin |
| Update platform | Settings (`Propose` → `Apply`) | — | — | Settings continuation | admin; `apply_delay` **[D-17]** |
| Register escrow stake | — | — | — | registration certificate (escrow `publish`) | anyone, once |
| Create event | seed | — | `EVENT +1`, `LOT +K` (`CreateEvent`) | event UTxO, K lot UTxOs (in range order) | organizer; `before(event_date)` |
| Buy | lot (`Buy`) | event, Settings | `222 +1`, `100 +1`, `ticket_vouchers(ev, n)` (`MintTicket`) | lot continuation, ticket, reference, escrow, platform fee | buyer pays |
| Mark absent / Update vouchers / Cancel | event | — | — | event continuation | organizer |
| Distribute | event (`Distribute`) | — | — | event continuation | anyone; `after(distribution_date)` |
| Release (batch of up to 40) | escrow UTxOs of one event (`Release`) + withdraw-0 escrow (`Release`); every other input is a wallet input | event (`Distributing`) | — | payouts aggregated per PKH to the active staff and the organizer (a share of 0 needs no output) | anyone |
| Close lots | lots (`CloseLot`) | event | `LOT −k` (`BurnLot`) | — | organizer |
| List / Unlist | ticket | Settings (List only) | — | ticket continuation | owner |
| Buy resale | ticket (`BuyResale`), the only input at `tickets` | Settings, event (`OnSale`) | — | ticket continuation, seller, organizer, platform | buyer pays; `before(resale_close)` and `before(ev.event_date)` |
| Redeem vouchers | ticket (`Redeem`, not listed), the only input at `tickets` | event (`OnSale`) | `VOUCHER_code −q`, one type (`RedeemVoucher`) | ticket continuation | owner + active staff ≠ owner; `before(ev.distribution_date)` |
| Withdraw | ticket (`Withdraw`) | event (only to withdraw a cancelled event's ticket before `withdraw_from`) | — | the 222 and its vouchers, anywhere but the tickets script (normally the owner's wallet) | owner; `after(withdraw_from)` unless the event is cancelled |
| Burn ticket | 100 UTxO (`BurnReference`) + 222 from wallet (or the ticket UTxO spent with `Withdraw` in the same tx) | — | `222 −1`, `100 −1`, and the vouchers left, any amount of each type (`BurnTicket`; the SDK burns them all) | holder's wallet | holder (no rule requires a signature: spending the 222 does) |
| Claim refund | escrow (`Refund`) + ticket (`Withdraw`) or 222 from wallet | event | optional `BurnTicket` | holder's wallet | holder |

## 10. Invariants

1. **Event uniqueness.** At most one `EVENT` per policy (seed is spent once).
2. **Supply.** At most `max_tickets` tickets per event; numbers are unique (lot
   ranges partition `1..max_tickets`; each lot counter only grows by one per sale).
3. **Every ticket is paid.** Each `222` mint coincides with an escrow output
   `≥ ticket_price` for that number and the platform fee.
4. **Escrow exits.** Escrow value leaves only through `Release` (status
   `Distributing`, shares per §8) or `Refund` (status `Cancelled`, by whoever
   holds that ticket's 222).
5. **The platform cannot move tickets or funds.** No rule is satisfied by
   `platform_pkh`'s signature; Settings only gates `Buy`, `List`, `BuyResale`.
6. **Pause/close safety.** No value-returning action (`Unlist`, `Withdraw`,
   `Redeem`, `Release`, `Refund`, `CloseLot`, `BurnTicket`, `BurnReference`)
   reads Settings, so pausing or closing Settings can never freeze user value.
7. **Custody.** A 222 leaves the tickets script only through `Withdraw`
   (owner, after `withdraw_from` or cancellation); ownership changes only
   through a paid `BuyResale` before `resale_close` (and the event's
   `event_date`) with the event `OnSale`.
8. **Immutable metadata.** A 100 token never moves; it is only burned together
   with its 222.
9. **Frozen staff.** Once `Distributing` (or `Cancelled`) the event datum has
   no further transitions.
10. **No stranded user value.** Ticket min-ADA is recoverable (`Withdraw` +
    `BurnTicket`), lot min-ADA via `CloseLot`. Known exception: the event
    UTxO's min-ADA **[D-19]**.

## 11. Out of scope (MVP) and extension points

Free events; currencies other than ADA (`Currency` already in the datums);
fixed-amount or per-sale staff payments (`Payment` is a sum type); ticket
tiers; early payouts with withheld reserves; investor tokens; closing the
event UTxO (`CloseEvent`).
