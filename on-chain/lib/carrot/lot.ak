//// Rules of the lot validator (spec/carrot.md §7.3). Each lot UTxO holds one
//// `E."LOT"` and a range of ticket numbers with its own counter, so up to K
//// purchases fit in one block.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/fuzz
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use carrot/cip68.{lot_token_name, reference_token_name, user_token_name}
use carrot/fixtures/base.{
  buyer, distribution_date, drink, escrow_script, event_date, event_policy,
  event_ref_input, food, key_output, long_pkh, lot_script, merch, mock_input,
  mock_ref, other_policy, platform_pkh, reference_script, sample_config,
  settings_input, settings_name, settings_policy, short_pkh, signed_only_by,
  stranger, tickets_script, with_input, with_settings, with_validity,
}
use carrot/fixtures/event.{
  close_lots_tx, lot_input, lot_output, new_event, one_hour,
}
use carrot/fixtures/lot.{
  buy_tx, escrow_datum, escrow_output, round_vouchers, ticket_datum,
  ticket_output,
}
use carrot/platform
use carrot/ticket_mint
use carrot/types.{
  Cancelled, Cip68Datum, Distributing, EscrowDatum, EventDatum, LotDatum, OnSale,
  PlatformConfig, TicketDatum,
}
use carrot/utils

/// §7.3 common rule: the spent lot input holds exactly one
/// `datum.event_policy."LOT"`. Junk sent to the lot address is never
/// spendable.
fn holds_one_lot(output: Output, datum: LotDatum) -> Bool {
  assets.quantity_of(output.value, datum.event_policy, lot_token_name) == 1
}

/// `CloseLot` (§7.3, D-11): the organizer closes a lot that is sold out, or
/// any lot once the event date has passed or the event is cancelled. Every
/// `LOT` spent is burned and none is recreated, so several lots of the same
/// event can close in one transaction. Never reads Settings (invariant 6).
pub fn validate_close_lot(
  datum: LotDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
  let policy = datum.event_policy
  let event = utils.event_ref(tx, policy)
  let lots_spent = list.foldl(
    tx.inputs,
    0,
    fn(input, total) {
      total + assets.quantity_of(input.output.value, policy, lot_token_name)
    },
  )
  and {
    holds_one_lot(own_input.output, datum),
    utils.signed_by(tx, event.organizer),
    or {
      datum.sold == datum.last - datum.first + 1,
      utils.after(tx.validity_range, event.event_date),
      event.status == Cancelled,
    },
    assets.quantity_of(tx.mint, policy, lot_token_name) == -lots_spent,
    list.all(
      tx.outputs,
      fn(output) {
        assets.quantity_of(output.value, policy, lot_token_name) == 0
      },
    ),
  }
}

/// `max_price(ev)` (§8): `ticket_price × (BP + max_resale_surcharge) / BP`,
/// floor division.
pub fn max_price(event: EventDatum) -> Int {
  event.ticket_price * ( utils.bp + event.max_resale_surcharge ) / utils.bp
}

/// The `TicketDatum` a primary sale of ticket `n` to `buyer` must create
/// (§7.3): every field comes from the event, never from the buyer.
pub fn expected_ticket_datum(
  event: EventDatum,
  n: Int,
  buyer: VerificationKeyHash,
) -> TicketDatum {
  TicketDatum {
    event_policy: event.event_policy,
    number: n,
    owner: buyer,
    organizer: event.organizer,
    currency: event.currency,
    original_price: event.ticket_price,
    max_price: max_price(event),
    resale_fee: event.resale_fee,
    resale_close: event.event_date,
    withdraw_from: event.distribution_date,
    listed: None,
  }
}

/// The lot validator's parameters (§6), in order.
pub type LotParams {
  settings_policy: PolicyId,
  settings_name: AssetName,
  tickets_script: ScriptHash,
  reference_script: ScriptHash,
  escrow_script: ScriptHash,
}

/// `Buy{buyer}` (§7.3): sells ticket `n = first + sold` of this lot. Reads
/// Settings only here (invariant 6) and allows a single lot input per
/// transaction (X-9). The lot script hash comes from the spent input's own
/// address, so it needs no parameter. It also refuses any input at the
/// tickets or escrow script (issue #1): a primary sale never shares a
/// transaction with a resale or an escrow movement, so two rules never count
/// the same platform fee output. `buyer` must be 28 bytes long, and the
/// escrow output carries no reference script.
pub fn validate_buy(
  params: LotParams,
  datum: LotDatum,
  buyer: VerificationKeyHash,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let config = platform.read_config(
    tx,
    params.settings_policy,
    params.settings_name,
  )
  expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
  let own = own_input.output
  expect Script(lot_script) = own.address.payment_credential
  let policy = datum.event_policy
  let event = utils.event_ref(tx, policy)
  let n = datum.first + datum.sold
  let user_name = cip68.user_token_name(n)
  let reference_name = cip68.reference_token_name(n)
  let continuation = utils.continuing_output(
    tx.outputs,
    own,
    policy,
    lot_token_name,
  )
  expect InlineDatum(next) = continuation.datum
  let next_lot: Data = LotDatum { ..datum, sold: datum.sold + 1 }
  let tickets: Assets = utils.ticket_vouchers(
    policy,
    event.vouchers,
    event.vouchers_per_ticket,
    n,
  )
    |> assets.add(policy, user_name, 1)
  let minted: Assets = tickets |> assets.add(policy, reference_name, 1)
  and {
    !config.paused,
    utils.is_pkh(buyer),
    event.status == OnSale,
    holds_one_lot(own, datum),
    utils.count_inputs_at(tx.inputs, lot_script) == 1,
    utils.count_inputs_at(tx.inputs, params.tickets_script) == 0,
    utils.count_inputs_at(tx.inputs, params.escrow_script) == 0,
    datum.sold < datum.last - datum.first + 1,
    next == next_lot,
    assets.tokens(tx.mint, policy) == assets.tokens(minted, policy),
    ticket_output_ok(
      tx.outputs,
      params.tickets_script,
      policy,
      user_name,
      tickets,
      expected_ticket_datum(event, n, buyer),
    ),
    reference_output_ok(
      tx.outputs,
      params.reference_script,
      policy,
      reference_name,
    ),
    escrow_output_ok(
      tx.outputs,
      params.escrow_script,
      EscrowDatum {
        event_policy: policy,
        buyer,
        number: n,
        amount: event.ticket_price,
      },
    ),
    utils.paid_to(tx.outputs, config.platform_pkh) >= platform.platform_fee(
      config,
      event.ticket_price,
    ),
  }
}

/// The output holding `policy.user_name`: canonical tickets address, non-ADA
/// value exactly `tickets`, no reference script, inline `expected` datum.
fn ticket_output_ok(
  outputs: List<Output>,
  tickets_script: ScriptHash,
  policy: PolicyId,
  user_name: AssetName,
  tickets: Assets,
  expected: TicketDatum,
) -> Bool {
  expect Some(output) = list.find(
    outputs,
    fn(output) { assets.quantity_of(output.value, policy, user_name) == 1 },
  )
  let expected_data: Data = expected
  and {
    output.address == utils.canonical_address(tickets_script),
    assets.without_lovelace(output.value) == tickets,
    output.reference_script == None,
    output.datum == InlineDatum(expected_data),
  }
}

/// The output holding `policy.reference_name`: canonical reference address,
/// non-ADA value exactly that token, inline datum that is a `Cip68Datum`
/// (D-9; its metadata is not checked on-chain).
fn reference_output_ok(
  outputs: List<Output>,
  reference_script: ScriptHash,
  policy: PolicyId,
  reference_name: AssetName,
) -> Bool {
  expect Some(output) = list.find(
    outputs,
    fn(output) { assets.quantity_of(output.value, policy, reference_name) == 1 },
  )
  expect InlineDatum(raw) = output.datum
  expect _: Cip68Datum = raw
  and {
    output.address == utils.canonical_address(reference_script),
    assets.without_lovelace(output.value) == assets.from_asset(
      policy,
      reference_name,
      1,
    ),
  }
}

/// Some output at the canonical escrow address holds only ADA, at least the
/// ticket price, and the inline `expected` datum. The datum names the event
/// and the ticket number, so one escrow output cannot pay for two sales.
fn escrow_output_ok(
  outputs: List<Output>,
  escrow_script: ScriptHash,
  expected: EscrowDatum,
) -> Bool {
  let expected_data: Data = expected
  let escrow_address = utils.canonical_address(escrow_script)
  list.any(
    outputs,
    fn(output) {
      and {
        output.address == escrow_address,
        output.reference_script == None,
        output.datum == InlineDatum(expected_data),
        assets.without_lovelace(output.value) == assets.zero,
        assets.lovelace_of(output.value) >= expected.amount,
      }
    },
  )
}

fn on_sale() -> EventDatum {
  new_event(25, 10, [])
}

/// Runs the lot validator for the lot spent at `mock_ref(20 + index)`.
fn run_close(datum: LotDatum, index: Int, tx: Transaction) -> Bool {
  validate_close_lot(datum, mock_ref(20 + index), tx)
}

fn lot_datum(first: Int, last: Int, sold: Int) -> LotDatum {
  LotDatum { event_policy, first, last, sold }
}

/// Valid validity range that ends before the event date.
fn before_event(tx: Transaction) -> Transaction {
  tx
    |> with_validity(
        Some(event_date - 2 * one_hour),
        Some(event_date - one_hour),
      )
}

// --- CloseLot: the three conditions -------------------------------------------

test close_lot_sold_out_before_the_event() {
  let tx = close_lots_tx([lot_input(0, 1, 3, 3)], on_sale()) |> before_event
  run_close(lot_datum(1, 3, 3), 0, tx)
}

test close_lot_after_the_event_date() {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(lot_datum(1, 3, 1), 0, tx)
}

test close_lot_exactly_at_the_event_date() {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
    |> with_validity(Some(event_date), Some(event_date + one_hour))
  run_close(lot_datum(1, 3, 1), 0, tx)
}

test close_lot_of_a_cancelled_event() {
  let cancelled = EventDatum { ..on_sale(), status: Cancelled }
  let tx = close_lots_tx([lot_input(0, 1, 3, 0)], cancelled) |> before_event
  run_close(lot_datum(1, 3, 0), 0, tx)
}

test close_three_lots_in_one_transaction() {
  let lots = [
    lot_input(0, 1, 3, 3),
    lot_input(1, 4, 6, 1),
    lot_input(2, 7, 9, 0),
  ]
  let tx = close_lots_tx(lots, on_sale())
  and {
    run_close(lot_datum(1, 3, 3), 0, tx),
    run_close(lot_datum(4, 6, 1), 1, tx),
    run_close(lot_datum(7, 9, 0), 2, tx),
  }
}

test close_lot_does_not_read_settings() {
  // Invariant 6: the transactions above carry no Settings reference input.
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  list.length(tx.reference_inputs) == 1 && run_close(lot_datum(1, 3, 1), 0, tx)
}

// --- CloseLot: negatives ---------------------------------------------------------

test close_lot_unsold_before_the_event_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 2)], on_sale()) |> before_event
  run_close(lot_datum(1, 3, 2), 0, tx)
}

test close_lot_one_ms_before_the_event_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
    |> with_validity(Some(event_date - 1), Some(event_date + one_hour))
  run_close(lot_datum(1, 3, 1), 0, tx)
}

test close_lot_without_organizer_signature_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(
    lot_datum(1, 3, 1),
    0,
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test close_lot_without_burning_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(lot_datum(1, 3, 1), 0, Transaction { ..tx, mint: assets.zero })
}

test close_lot_burning_one_of_two_lots_fails() fail {
  let lots = [lot_input(0, 1, 3, 1), lot_input(1, 4, 6, 1)]
  let tx = close_lots_tx(lots, on_sale())
  run_close(
    lot_datum(1, 3, 1),
    0,
    Transaction {
      ..tx,
      mint: assets.from_asset(event_policy, lot_token_name, -1),
    },
  )
}

test close_lot_recreating_the_lot_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(
    lot_datum(1, 3, 1),
    0,
    Transaction { ..tx, mint: assets.zero, outputs: [lot_output(1, 3, 1)] },
  )
}

// The burn is right (LOT -1), so only the rule that no output holds E.LOT
// rejects it.
test close_lot_with_a_lot_in_an_output_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(
    lot_datum(1, 3, 1),
    0,
    Transaction { ..tx, outputs: [lot_output(1, 3, 1), ..tx.outputs] },
  )
}

test close_lot_without_the_event_reference_fails() fail {
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], on_sale())
  run_close(lot_datum(1, 3, 1), 0, Transaction { ..tx, reference_inputs: [] })
}

test close_lot_with_the_event_of_another_policy_fails() fail {
  let other = EventDatum { ..on_sale(), event_policy: other_policy }
  let tx = close_lots_tx([lot_input(0, 1, 3, 1)], other)
  run_close(lot_datum(1, 3, 1), 0, tx)
}

test close_lot_spending_a_utxo_without_the_lot_token_fails() fail {
  // Junk at the lot address carrying a lot datum: never spendable.
  let junk = transaction.Input {
    ..lot_input(0, 1, 3, 1),
    output: transaction.Output {
      ..lot_output(1, 3, 1),
      value: assets.from_lovelace(1_500_000),
    },
  }
  let tx = close_lots_tx([junk], on_sale())
  run_close(lot_datum(1, 3, 1), 0, Transaction { ..tx, mint: assets.zero })
}

// --- Buy -----------------------------------------------------------------------

/// Runs `Buy{buyer}` for the lot spent at `mock_ref(20)`.
fn run_buy(datum: LotDatum, tx: Transaction) -> Bool {
  validate_buy(lot_params(), datum, buyer, mock_ref(20), tx)
}

/// Lot [1, 3] with one ticket sold: the sale is ticket 2.
fn buy_lot() -> LotDatum {
  lot_datum(1, 3, 1)
}

fn valid_buy() -> Transaction {
  buy_tx(on_sale(), 1, 3, 1)
}

/// Replaces output `index` of `tx`.
fn replace_output(tx: Transaction, index: Int, output: Output) -> Transaction {
  Transaction {
    ..tx,
    outputs: list.indexed_map(
      tx.outputs,
      fn(i, current) {
        if i == index {
          output
        } else {
          current
        }
      },
    ),
  }
}

fn output_at(tx: Transaction, index: Int) -> Output {
  expect Some(output) = list.at(tx.outputs, index)
  output
}

/// Outputs of `buy_tx`, by position.
const continuation_at = 0

const ticket_at = 1

const reference_at = 2

const escrow_at = 3

const fee_at = 4

fn with_ticket_datum(tx: Transaction, datum: TicketDatum) -> Transaction {
  replace_output(
    tx,
    ticket_at,
    Output { ..output_at(tx, ticket_at), datum: InlineDatum(datum) },
  )
}

fn with_escrow_datum(tx: Transaction, datum: EscrowDatum) -> Transaction {
  replace_output(
    tx,
    escrow_at,
    Output { ..output_at(tx, escrow_at), datum: InlineDatum(datum) },
  )
}

fn with_settings_config(tx: Transaction, config: PlatformConfig) -> Transaction {
  expect [_settings, event] = tx.reference_inputs
  Transaction { ..tx, reference_inputs: [settings_input(config), event] }
}

// Happy paths

test buy_with_two_vouchers() {
  run_buy(buy_lot(), valid_buy())
}

test buy_without_vouchers() {
  let event = EventDatum { ..on_sale(), vouchers_per_ticket: 0, vouchers: [] }
  let tx = buy_tx(event, 1, 3, 1)
  // No voucher entry anywhere.
  assets.quantity_of(tx.mint, event_policy, drink) == 0 && run_buy(
    buy_lot(),
    tx,
  )
}

test buy_first_ticket_of_a_lot() {
  run_buy(lot_datum(4, 6, 0), buy_tx(on_sale(), 4, 6, 0))
}

test buy_last_ticket_of_a_lot() {
  run_buy(lot_datum(4, 6, 2), buy_tx(on_sale(), 4, 6, 2))
}

test buy_with_exact_platform_fee() {
  // 500_000 + 10_000_000 × 250 / 10_000 = 750_000 lovelace.
  let tx = valid_buy()
  output_at(tx, fee_at) == key_output(platform_pkh, 750_000) && run_buy(
    buy_lot(),
    tx,
  )
}

test buy_with_more_lovelace_in_the_continuation() {
  let tx = valid_buy()
  let richer = Output {
    ..output_at(tx, continuation_at),
    value: assets.merge(
      output_at(tx, continuation_at).value,
      assets.from_lovelace(1),
    ),
  }
  run_buy(buy_lot(), replace_output(tx, continuation_at, richer))
}

// Platform and event state

test buy_while_paused_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_settings_config(
          PlatformConfig { ..sample_config(), paused: True },
        ),
  )
}

test buy_without_settings_reference_fails() fail {
  let tx = valid_buy()
  expect [_settings, event] = tx.reference_inputs
  run_buy(buy_lot(), Transaction { ..tx, reference_inputs: [event] })
}

test buy_cancelled_event_fails() fail {
  let event = EventDatum { ..on_sale(), status: Cancelled }
  run_buy(buy_lot(), buy_tx(event, 1, 3, 1))
}

test buy_distributing_event_fails() fail {
  let event = EventDatum { ..on_sale(), status: Distributing }
  run_buy(buy_lot(), buy_tx(event, 1, 3, 1))
}

test buy_without_event_reference_fails() fail {
  let tx = valid_buy()
  expect [settings, _event] = tx.reference_inputs
  run_buy(buy_lot(), Transaction { ..tx, reference_inputs: [settings] })
}

test buy_with_the_event_of_another_policy_fails() fail {
  let tx = valid_buy()
  expect [settings, _event] = tx.reference_inputs
  let foreign = EventDatum { ..on_sale(), event_policy: other_policy }
  run_buy(
    buy_lot(),
    Transaction { ..tx, reference_inputs: [settings, event_ref_input(foreign)] },
  )
}

// Lot input and counter

test buy_with_two_lot_inputs_fails() fail {
  // X-9: a second lot of the same event in the same transaction.
  run_buy(buy_lot(), valid_buy() |> with_input(lot_input(1, 4, 6, 0)))
}

test buy_from_a_sold_out_lot_fails() fail {
  // Lot [1, 3] with 3 sold: the next number would be 4, outside the lot.
  run_buy(lot_datum(1, 3, 3), buy_tx(on_sale(), 1, 3, 3))
}

test buy_another_number_fails() fail {
  // Mint, ticket, reference and escrow are for ticket 3 while the lot's next
  // number is 2; the lot input and its continuation are the valid ones.
  let tx = buy_tx(on_sale(), 1, 3, 2)
  run_buy(
    buy_lot(),
    Transaction { ..tx, inputs: valid_buy().inputs }
      |> replace_output(continuation_at, lot_output(1, 3, 2)),
  )
}

test buy_spending_a_utxo_without_the_lot_token_fails() fail {
  let tx = valid_buy()
  let junk = Input {
    ..lot_input(0, 1, 3, 1),
    output: Output {
      ..lot_output(1, 3, 1),
      value: assets.from_lovelace(1_500_000),
    },
  }
  expect [_lot, wallet] = tx.inputs
  run_buy(buy_lot(), Transaction { ..tx, inputs: [junk, wallet] })
}

// Continuation

test buy_continuation_changes_first_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> replace_output(continuation_at, lot_output(2, 3, 2)),
  )
}

test buy_continuation_changes_last_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> replace_output(continuation_at, lot_output(1, 4, 2)),
  )
}

test buy_continuation_adds_two_sales_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> replace_output(continuation_at, lot_output(1, 3, 3)),
  )
}

test buy_continuation_keeps_sold_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> replace_output(continuation_at, lot_output(1, 3, 1)),
  )
}

test buy_continuation_without_the_lot_token_fails() fail {
  let tx = valid_buy()
  let stripped = Output {
    ..output_at(tx, continuation_at),
    value: assets.from_lovelace(1_500_000),
  }
  run_buy(buy_lot(), replace_output(tx, continuation_at, stripped))
}

test buy_continuation_at_another_address_fails() fail {
  let tx = valid_buy()
  let moved = Output {
    ..output_at(tx, continuation_at),
    address: address.from_verification_key(stranger),
  }
  run_buy(buy_lot(), replace_output(tx, continuation_at, moved))
}

test buy_continuation_with_less_lovelace_fails() fail {
  let tx = valid_buy()
  let poorer = Output {
    ..output_at(tx, continuation_at),
    value: assets.from_lovelace(1_499_999)
      |> assets.add(event_policy, lot_token_name, 1),
  }
  run_buy(buy_lot(), replace_output(tx, continuation_at, poorer))
}

// Mint

test buy_minting_a_second_ticket_fails() fail {
  let tx = valid_buy()
  let extra = tx.mint
    |> assets.add(event_policy, user_token_name(3), 1)
    |> assets.add(event_policy, reference_token_name(3), 1)
  run_buy(buy_lot(), Transaction { ..tx, mint: extra })
}

test buy_minting_more_vouchers_fails() fail {
  let tx = valid_buy()
  run_buy(
    buy_lot(),
    Transaction { ..tx, mint: tx.mint |> assets.add(event_policy, drink, 1) },
  )
}

test buy_minting_no_vouchers_fails() fail {
  let tx = valid_buy()
  run_buy(
    buy_lot(),
    Transaction { ..tx, mint: tx.mint |> assets.add(event_policy, drink, -2) },
  )
}

// Ticket output

test buy_ticket_at_another_address_fails() fail {
  let tx = valid_buy()
  let moved = Output {
    ..output_at(tx, ticket_at),
    address: address.from_verification_key(buyer),
  }
  run_buy(buy_lot(), replace_output(tx, ticket_at, moved))
}

test buy_ticket_at_a_staked_tickets_address_fails() fail {
  let tx = valid_buy()
  let staked = Output {
    ..output_at(tx, ticket_at),
    address: Address {
      payment_credential: Script(tickets_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  run_buy(buy_lot(), replace_output(tx, ticket_at, staked))
}

test buy_ticket_with_an_extra_token_fails() fail {
  let tx = valid_buy()
  let extra = Output {
    ..output_at(tx, ticket_at),
    value: output_at(tx, ticket_at).value |> assets.add(other_policy, "JUNK", 1),
  }
  run_buy(buy_lot(), replace_output(tx, ticket_at, extra))
}

test buy_ticket_without_its_vouchers_fails() fail {
  let tx = valid_buy()
  let bare = Output {
    ..output_at(tx, ticket_at),
    value: output_at(tx, ticket_at).value
      |> assets.add(event_policy, drink, -2),
  }
  run_buy(buy_lot(), replace_output(tx, ticket_at, bare))
}

test buy_ticket_with_a_reference_script_fails() fail {
  let tx = valid_buy()
  let scripted = Output {
    ..output_at(tx, ticket_at),
    reference_script: Some(lot_script),
  }
  run_buy(buy_lot(), replace_output(tx, ticket_at, scripted))
}

test buy_ticket_owned_by_someone_else_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> with_ticket_datum(ticket_datum(on_sale(), 2, stranger)),
  )
}

// The buyer is stored as plain bytes in the ticket and escrow datums: with
// another length than 28 nobody could ever sign for the ticket, so it could
// not be used, resold or refunded. buy_for changes only the key, so the
// 28-byte case passes.
fn buy_for(key: VerificationKeyHash) -> Bool {
  let tx = valid_buy()
    |> with_ticket_datum(ticket_datum(on_sale(), 2, key))
    |> with_escrow_datum(
        EscrowDatum { ..escrow_datum(on_sale(), 2), buyer: key },
      )
  validate_buy(lot_params(), buy_lot(), key, mock_ref(20), tx)
}

test buy_for_another_28_byte_key() {
  buy_for(stranger)
}

test buy_for_a_key_of_27_bytes_fails() fail {
  buy_for(short_pkh)
}

test buy_for_a_key_of_29_bytes_fails() fail {
  buy_for(long_pkh)
}

test buy_ticket_with_max_price_rounded_up_fails() fail {
  // 2_000_001 × 12_000 / 10_000 = 2_400_001.2: the floor is 2_400_001.
  let event = EventDatum { ..on_sale(), ticket_price: 2_000_001 }
  let tx = buy_tx(event, 1, 3, 1)
  run_buy(
    buy_lot(),
    tx
      |> with_ticket_datum(
          TicketDatum { ..ticket_datum(event, 2, buyer), max_price: 2_400_002 },
        ),
  )
}

test buy_ticket_with_max_price_floored() {
  let event = EventDatum { ..on_sale(), ticket_price: 2_000_001 }
  let tx = buy_tx(event, 1, 3, 1)
  ticket_datum(event, 2, buyer).max_price == 2_400_001 && run_buy(buy_lot(), tx)
}

test buy_ticket_already_listed_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_ticket_datum(
          TicketDatum {
            ..ticket_datum(on_sale(), 2, buyer),
            listed: Some(12_000_000),
          },
        ),
  )
}

test buy_ticket_with_another_resale_close_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_ticket_datum(
          TicketDatum {
            ..ticket_datum(on_sale(), 2, buyer),
            resale_close: event_date + 1,
          },
        ),
  )
}

test buy_ticket_with_another_withdraw_from_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_ticket_datum(
          TicketDatum {
            ..ticket_datum(on_sale(), 2, buyer),
            withdraw_from: distribution_date - 1,
          },
        ),
  )
}

// Reference output

test buy_without_reference_output_fails() fail {
  let tx = valid_buy()
  run_buy(
    buy_lot(),
    Transaction {
      ..tx,
      outputs: list.filter(
        tx.outputs,
        fn(o) { o != output_at(tx, reference_at) },
      ),
    },
  )
}

test buy_reference_at_another_address_fails() fail {
  let tx = valid_buy()
  let moved = Output {
    ..output_at(tx, reference_at),
    address: address.from_script(tickets_script),
  }
  run_buy(buy_lot(), replace_output(tx, reference_at, moved))
}

test buy_reference_datum_not_cip68_fails() fail {
  let tx = valid_buy()
  let wrong = Output {
    ..output_at(tx, reference_at),
    datum: InlineDatum(ticket_datum(on_sale(), 2, buyer)),
  }
  run_buy(buy_lot(), replace_output(tx, reference_at, wrong))
}

// Escrow output

test buy_without_escrow_fails() fail {
  let tx = valid_buy()
  run_buy(
    buy_lot(),
    Transaction {
      ..tx,
      outputs: list.filter(tx.outputs, fn(o) { o != output_at(tx, escrow_at) }),
    },
  )
}

test buy_escrow_below_the_price_fails() fail {
  let tx = valid_buy()
  let short = Output {
    ..output_at(tx, escrow_at),
    value: assets.from_lovelace(9_999_999),
  }
  run_buy(buy_lot(), replace_output(tx, escrow_at, short))
}

test buy_escrow_with_a_token_fails() fail {
  let tx = valid_buy()
  let tokened = Output {
    ..output_at(tx, escrow_at),
    value: output_at(tx, escrow_at).value |> assets.add(other_policy, "JUNK", 1),
  }
  run_buy(buy_lot(), replace_output(tx, escrow_at, tokened))
}

test buy_escrow_with_a_stake_credential_fails() fail {
  let tx = valid_buy()
  let staked = Output {
    ..output_at(tx, escrow_at),
    address: Address {
      payment_credential: Script(escrow_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  run_buy(buy_lot(), replace_output(tx, escrow_at, staked))
}

// A reference script on the escrow UTxO would make every later Release or
// Refund of this ticket pay for its bytes.
test buy_escrow_with_a_reference_script_fails() fail {
  let tx = valid_buy()
  let scripted = Output {
    ..output_at(tx, escrow_at),
    reference_script: Some(lot_script),
  }
  run_buy(buy_lot(), replace_output(tx, escrow_at, scripted))
}

test buy_escrow_for_another_number_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_escrow_datum(
          EscrowDatum { ..escrow_datum(on_sale(), 2), number: 3 },
        ),
  )
}

test buy_escrow_for_another_buyer_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_escrow_datum(
          EscrowDatum { ..escrow_datum(on_sale(), 2), buyer: stranger },
        ),
  )
}

test buy_escrow_for_another_event_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy()
      |> with_escrow_datum(
          EscrowDatum {
            ..escrow_datum(on_sale(), 2),
            event_policy: other_policy,
          },
        ),
  )
}

// Platform fee

test buy_with_platform_fee_one_lovelace_short_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> replace_output(fee_at, key_output(platform_pkh, 749_999)),
  )
}

test buy_paying_the_fee_to_a_script_with_the_platform_hash_fails() fail {
  let tx = valid_buy()
  let to_script = Output {
    ..output_at(tx, fee_at),
    address: address.from_script(platform_pkh),
  }
  run_buy(buy_lot(), replace_output(tx, fee_at, to_script))
}

/// The lot validator's parameters with the test script hashes.
fn lot_params() -> LotParams {
  LotParams {
    settings_policy,
    settings_name,
    tickets_script,
    reference_script,
    escrow_script,
  }
}

// Issue #1: a primary sale never shares the transaction with a resale or an
// escrow movement, so two rules never count the same platform fee output.

test buy_together_with_a_ticket_input_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> with_input(mock_input(31, ticket_output(on_sale(), 7))),
  )
}

test buy_together_with_an_escrow_input_fails() fail {
  run_buy(
    buy_lot(),
    valid_buy() |> with_input(mock_input(32, escrow_output(on_sale(), 7))),
  )
}

// --- Buy composed with event_policy.MintTicket (L2.2) -------------------------
// A real purchase runs `lot.Buy` and `event_policy.MintTicket` on the same
// transaction: both must accept it.

test buy_passes_lot_and_mint_ticket() {
  let tx = valid_buy()
  run_buy(buy_lot(), tx) && ticket_mint.validate_mint_ticket(event_policy, tx)
}

test buy_without_vouchers_passes_lot_and_mint_ticket() {
  let event = EventDatum { ..on_sale(), vouchers_per_ticket: 0, vouchers: [] }
  let tx = buy_tx(event, 1, 3, 1)
  run_buy(buy_lot(), tx) && ticket_mint.validate_mint_ticket(event_policy, tx)
}

// --- Voucher types, round-robin (L2.12) -----------------------------------------
// Ticket `n` gets `vouchers[((n-1)·per_ticket + i) mod len]` for `i` in
// `0..per_ticket-1`, repeats summed. Expected values are written out.

fn round_event(vouchers: List<ByteArray>, per_ticket: Int) -> EventDatum {
  EventDatum { ..on_sale(), vouchers, vouchers_per_ticket: per_ticket }
}

/// Lot `[1, 20]` with `n - 1` sold, so the sale is ticket `n`.
fn round_buy(event: EventDatum, n: Int) -> Transaction {
  buy_tx(event, 1, 20, n - 1)
}

/// The sale of ticket `n` passes `lot.Buy` and `MintTicket`, and mints
/// exactly `expected` vouchers besides the pair; the ticket output holds them.
fn sells_with(event: EventDatum, n: Int, expected: Assets) -> Bool {
  let tx = round_buy(event, n)
  let pair = assets.from_asset(event_policy, user_token_name(n), 1)
    |> assets.add(event_policy, reference_token_name(n), 1)
  and {
    tx.mint == assets.merge(pair, expected),
    assets.without_lovelace(output_at(tx, ticket_at).value) == assets.merge(
      assets.from_asset(event_policy, user_token_name(n), 1),
      expected,
    ),
    run_buy(lot_datum(1, 20, n - 1), tx),
    ticket_mint.validate_mint_ticket(event_policy, tx),
  }
}

fn vouchers_of(entries: List<(AssetName, Int)>) -> Assets {
  list.foldl(
    entries,
    assets.zero,
    fn((name, q), acc) { assets.add(acc, event_policy, name, q) },
  )
}

test buy_round_empty_list() {
  sells_with(round_event([], 0), 5, assets.zero)
}

test buy_round_single_type() {
  list.all(
    [1, 2, 7],
    fn(n) {
      sells_with(round_event(["DRINK"], 3), n, vouchers_of([(drink, 3)]))
    },
  )
}

/// The issue's example: of every 3 tickets, 2 bring DRINK and 1 MERCH; ticket
/// 4 starts the round again.
test buy_round_full_cycle() {
  let event = round_event(["DRINK", "DRINK", "MERCH"], 1)
  and {
    sells_with(event, 1, vouchers_of([(drink, 1)])),
    sells_with(event, 2, vouchers_of([(drink, 1)])),
    sells_with(event, 3, vouchers_of([(merch, 1)])),
    sells_with(event, 4, vouchers_of([(drink, 1)])),
    sells_with(event, 6, vouchers_of([(merch, 1)])),
  }
}

/// A ticket's window wraps around the end of the list.
test buy_round_window_wraps_the_list() {
  let event = round_event(["DRINK", "MERCH", "FOOD"], 2)
  and {
    // Indices 0, 1.
    sells_with(event, 1, vouchers_of([(drink, 1), (merch, 1)])),
    // Indices 2, 3 → FOOD, DRINK.
    sells_with(event, 2, vouchers_of([(food, 1), (drink, 1)])),
    // Indices 4, 5 → MERCH, FOOD.
    sells_with(event, 3, vouchers_of([(merch, 1), (food, 1)])),
    // Indices 6, 7: the round starts again.
    sells_with(event, 4, vouchers_of([(drink, 1), (merch, 1)])),
  }
}

/// A repeated code adds up within one ticket.
test buy_round_repeated_codes_add_up() {
  let event = round_event(["DRINK", "MERCH", "DRINK"], 3)
  sells_with(event, 1, vouchers_of([(drink, 2), (merch, 1)]))
}

/// More vouchers per ticket than codes: whole rounds plus a remainder.
test buy_round_more_per_ticket_than_codes() {
  let event = round_event(["DRINK", "MERCH"], 5)
  and {
    // Indices 0..4: D M D M D.
    sells_with(event, 1, vouchers_of([(drink, 3), (merch, 2)])),
    // Indices 5..9: M D M D M.
    sells_with(event, 2, vouchers_of([(drink, 2), (merch, 3)])),
  }
}

/// The buyer swaps its DRINK for a MERCH (mint and ticket output agree).
test buy_round_minting_a_type_that_is_not_its_own_fails() fail {
  let event = round_event(["DRINK", "MERCH"], 1)
  // Ticket 1 gets DRINK.
  let tx = round_buy(event, 1)
  let swapped = tx.mint
    |> assets.add(event_policy, drink, -1)
    |> assets.add(event_policy, merch, 1)
  let ticket = output_at(tx, ticket_at)
  let moved = Output {
    ..ticket,
    value: ticket.value
      |> assets.add(event_policy, drink, -1)
      |> assets.add(event_policy, merch, 1),
  }
  run_buy(
    lot_datum(1, 20, 0),
    Transaction { ..replace_output(tx, ticket_at, moved), mint: swapped },
  )
}

/// The buyer mints, on top of its own, a type that the round gives to the
/// next ticket. `MintTicket` alone accepts it; `lot.Buy` does not.
test buy_round_minting_an_extra_type_fails() {
  let event = round_event(["DRINK", "MERCH"], 1)
  let tx = round_buy(event, 1)
  let ticket = output_at(tx, ticket_at)
  let extra = Output {
    ..ticket,
    value: ticket.value |> assets.add(event_policy, merch, 1),
  }
  let cheat = Transaction {
    ..replace_output(tx, ticket_at, extra),
    mint: tx.mint |> assets.add(event_policy, merch, 1),
  }
  and {
    ticket_mint.validate_mint_ticket(event_policy, cheat),
    !run_buy(lot_datum(1, 20, 0), cheat),
  }
}

/// The mint is right but the ticket output keeps another type.
test buy_round_ticket_output_with_another_type_fails() fail {
  let event = round_event(["DRINK", "MERCH"], 1)
  let tx = round_buy(event, 2)
  let ticket = output_at(tx, ticket_at)
  let moved = Output {
    ..ticket,
    value: ticket.value
      |> assets.add(event_policy, merch, -1)
      |> assets.add(event_policy, drink, 1),
  }
  run_buy(lot_datum(1, 20, 1), replace_output(tx, ticket_at, moved))
}

/// The sale of ticket `n` built without enumerating the vouchers one by one
/// (`buy_tx` does, through `round_vouchers`), so a test's ExUnits are close
/// to the validator's own cost: a sale without vouchers, plus the vouchers
/// from `utils.ticket_vouchers`, with `event` as the event reference.
fn cheap_round_buy(event: EventDatum, n: Int) -> Transaction {
  let tx = round_buy(
    EventDatum { ..event, vouchers_per_ticket: 0, vouchers: [] },
    n,
  )
  let vouchers = utils.ticket_vouchers(
    event_policy,
    event.vouchers,
    event.vouchers_per_ticket,
    n,
  )
  let ticket = output_at(tx, ticket_at)
  expect [settings, _event] = tx.reference_inputs
  Transaction {
    ..replace_output(
      tx,
      ticket_at,
      Output { ..ticket, value: assets.merge(ticket.value, vouchers) },
    ),
    mint: assets.merge(tx.mint, vouchers),
    reference_inputs: [settings, event_ref_input(event)],
  }
}

fn ten_codes() -> List<ByteArray> {
  ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]
}

/// ExUnits: ten codes and 1_000_000 vouchers per ticket. The round is
/// computed per code, so the cost does not grow with `vouchers_per_ticket`.
test buy_round_ten_codes_1_000_000_per_ticket() {
  let event = round_event(ten_codes(), 1_000_000)
  let tx = cheap_round_buy(event, 7)
  and {
    assets.quantity_of(tx.mint, event_policy, "VOUCHER_A") == 100_000,
    run_buy(lot_datum(1, 20, 6), tx),
  }
}

/// ExUnits baseline for the test above.
test buy_round_ten_codes_one_per_ticket() {
  run_buy(lot_datum(1, 20, 6), cheap_round_buy(round_event(ten_codes(), 1), 7))
}

test buy_round_one_code_one_per_ticket() {
  run_buy(lot_datum(1, 20, 6), cheap_round_buy(round_event(["A"], 1), 7))
}

test buy_round_without_vouchers() {
  run_buy(lot_datum(1, 20, 6), cheap_round_buy(round_event([], 0), 7))
}

/// `cheap_round_buy` builds the same tx as `round_buy`.
test cheap_round_buy_is_round_buy() {
  let event = round_event(["DRINK", "MERCH", "DRINK"], 4)
  cheap_round_buy(event, 5) == round_buy(event, 5)
}

/// `utils.ticket_vouchers` (per code) agrees with the voucher-by-voucher
/// enumeration of the spec (`fixtures/lot.round_vouchers`).
test prop_round_matches_the_enumeration(
  (codes, per_ticket, n) via fuzz.tuple3(
    fuzz.list_between(
      fuzz.one_of(["DRINK", "MERCH", "FOOD", "A", "ABCDEFGHIJKLMNOP"]),
      1,
      10,
    ),
    fuzz.int_between(0, 40),
    fuzz.int_between(1, 1_000),
  ),
) {
  utils.ticket_vouchers(event_policy, codes, per_ticket, n) == round_vouchers(
    codes,
    per_ticket,
    n,
  )
}

// ------------------------------------------------------------------ vectors
// Asserted against the max_price vectors of spec/vectors/formulas.json.

fn max_price_of(ticket_price: Int, max_resale_surcharge: Int) -> Int {
  max_price(
    EventDatum { ..new_event(25, 10, []), ticket_price, max_resale_surcharge },
  )
}

test vector_max_price_twenty_percent() {
  max_price_of(10_000_000, 2_000) == 12000000
}

test vector_max_price_no_surcharge() {
  max_price_of(2_000_000, 0) == 2000000
}

test vector_max_price_rounds_down() {
  max_price_of(2_000_001, 333) == 2066601
}

test vector_max_price_double() {
  max_price_of(5_000_000, 10_000) == 10000000
}

// Asserted against the ticket_vouchers vectors of spec/vectors/formulas.json
// (L2.12): `[code, quantity]` per type, in ascending order of the code.

fn ticket_vouchers_of(
  codes: List<ByteArray>,
  per_ticket: Int,
  n: Int,
) -> Pairs<ByteArray, Int> {
  utils.ticket_vouchers(event_policy, codes, per_ticket, n)
    |> assets.tokens(event_policy)
    |> dict.to_pairs
    |> list.map(fn(Pair(name, q)) { Pair(bytearray.drop(name, 8), q) })
}

test vector_ticket_vouchers_empty() {
  ticket_vouchers_of([], 0, 7) == []
}

test vector_ticket_vouchers_cycle_ticket_3() {
  ticket_vouchers_of([#"4452494e4b", #"4452494e4b", #"4d45524348"], 1, 3) == [
    Pair(#"4d45524348", 1),
  ]
}

test vector_ticket_vouchers_cycle_ticket_4() {
  ticket_vouchers_of([#"4452494e4b", #"4452494e4b", #"4d45524348"], 1, 4) == [
    Pair(#"4452494e4b", 1),
  ]
}

test vector_ticket_vouchers_window_wraps() {
  ticket_vouchers_of([#"4452494e4b", #"4d45524348", #"464f4f44"], 2, 2) == [
    Pair(#"4452494e4b", 1), Pair(#"464f4f44", 1),
  ]
}

test vector_ticket_vouchers_repeats_add_up() {
  ticket_vouchers_of([#"4452494e4b", #"4d45524348", #"4452494e4b"], 3, 1) == [
    Pair(#"4452494e4b", 2), Pair(#"4d45524348", 1),
  ]
}

test vector_ticket_vouchers_more_than_codes() {
  ticket_vouchers_of([#"4452494e4b", #"4d45524348"], 5, 2) == [
    Pair(#"4452494e4b", 2), Pair(#"4d45524348", 3),
  ]
}

// ------------------------------------------------------------ invariants
// spec/carrot.md §10. 2: supply; 5: the platform cannot act for the
// organizer; 6: CloseLot never reads Settings.

test invariant_2_a_lot_sells_each_of_its_numbers_once() {
  // Lot [4, 6]: sales 0, 1 and 2 mint tickets 4, 5 and 6, in that order.
  list.all(
    [0, 1, 2],
    fn(sold) {
      let tx = buy_tx(on_sale(), 4, 6, sold)
      and {
        assets.quantity_of(tx.mint, event_policy, user_token_name(4 + sold)) == 1,
        run_buy(lot_datum(4, 6, sold), tx),
      }
    },
  )
}

test invariant_2_a_sold_out_lot_sells_nothing() fail {
  run_buy(lot_datum(4, 6, 3), buy_tx(on_sale(), 4, 6, 3))
}

test invariant_5_platform_cannot_close_lots() fail {
  run_close(
    lot_datum(1, 3, 3),
    0,
    close_lots_tx([lot_input(0, 1, 3, 3)], on_sale())
      |> signed_only_by(platform_pkh),
  )
}

test invariant_6_close_lot_works_while_paused() {
  run_close(
    lot_datum(1, 3, 3),
    0,
    close_lots_tx([lot_input(0, 1, 3, 3)], on_sale())
      |> with_settings(PlatformConfig { ..sample_config(), paused: True }),
  )
}
