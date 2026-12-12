//// Invariant tests (spec/carrot.md §10, plan L2.10): every invariant of §10,
//// each checked on whole transactions through the public rule functions and
//// the shared fixtures. The L2.10 PR covered 3, 4, 6, 7, 8 and 10 (one
//// positive and the key negatives each); the deferred coverage of #25 adds 1,
//// 2, 5 and 9, `CloseLot` for 6 and property tests for 3 and 4. The per-rule
//// edge cases live next to each rule.

use aiken/collection/list
use aiken/fuzz
use cardano/assets.{Assets}
use cardano/transaction.{Input, Output, Transaction}
use carrot/cip68.{reference_token_name, user_token_name}
use carrot/escrow.{validate_escrow_spend, validate_release}
use carrot/event.{validate_event} as event_rules
use carrot/event_mint.{validate_burn_lot}
use carrot/fixtures/base.{
  buyer, distribution_date, drink, escrow_script, event_date, event_policy,
  key_output, mock_input, mock_ref, mock_tx, organizer, reference_script,
  sample_config, script_output, settings_name, settings_policy, staff_a,
  stranger, tickets_script, with_event_ref, with_input, with_mint, with_output,
  with_settings, with_signer, with_validity,
}
use carrot/fixtures/escrow.{
  cancelled_event, distributing_event, escrow_batch, escrow_utxo, refund_tx,
  release_tx, wallet_ticket_utxo,
} as escrow_fixtures
use carrot/fixtures/event.{close_lots_tx, event_spend_tx, lot_input, new_event}
use carrot/fixtures/lot as lot_fixtures
use carrot/lot.{LotParams, validate_buy, validate_close_lot}
use carrot/ticket_mint.{validate_burn_ticket, validate_mint_ticket}
use carrot/ticket_reference.{validate_burn_reference}
use carrot/tickets.{
  validate_buy_resale, validate_list, validate_redeem, validate_unlist,
  validate_withdraw,
}
use carrot/types.{
  EscrowDatum, EventDatum, LotDatum, Percentage, Refund, Release, StaffMember,
  TicketDatum,
}

// --- Builders (minimal copies, pattern of carrot/tests/tickets) --------------

const number: Int = 24

/// The test event (`OnSale`) with `staff_a` active at 10 %.
fn event() -> EventDatum {
  new_event(
    100,
    1,
    [
      StaffMember {
        pkh: staff_a,
        payment: Percentage { bp: 1_000 },
        active: True,
      },
    ],
  )
}

/// Ticket 24 as a primary sale to `buyer` leaves it, `listed` as given.
fn ticket(listed: Option<Int>) -> TicketDatum {
  TicketDatum { ..lot_fixtures.ticket_datum(event(), number, buyer), listed }
}

fn ticket_value(vouchers: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, user_token_name(number), 1)
    |> assets.add(event_policy, drink, vouchers)
}

fn ticket_input(datum: TicketDatum, vouchers: Int) -> Input {
  mock_input(0, script_output(tickets_script, ticket_value(vouchers), datum))
}

fn ticket_next(datum: TicketDatum, vouchers: Int) -> Output {
  script_output(tickets_script, ticket_value(vouchers), datum)
}

/// The reference UTxO of ticket 24 (`E.100(24)`) as input `mock_ref(1)`.
fn reference_input() -> Input {
  mock_input(
    1,
    script_output(
      reference_script,
      assets.from_lovelace(1_500_000)
        |> assets.add(event_policy, reference_token_name(number), 1),
      lot_fixtures.sample_cip68_datum(number),
    ),
  )
}

/// `BurnTicket` mint of ticket 24's pair plus `vouchers`.
fn burn_pair(vouchers: Int) -> Assets {
  assets.from_asset(event_policy, user_token_name(number), -1)
    |> assets.add(event_policy, reference_token_name(number), -1)
    |> assets.add(event_policy, drink, -vouchers)
}

/// The ticket's whole value, out of the contract, to `buyer`'s wallet.
fn to_owner_wallet(vouchers: Int) -> Output {
  Output { ..key_output(buyer, 0), value: ticket_value(vouchers) }
}

/// No reference input holds the Settings NFT.
fn without_settings_ref(tx: Transaction) -> Bool {
  !list.any(
    tx.reference_inputs,
    fn(input) {
      assets.quantity_of(input.output.value, settings_policy, settings_name) > 0
    },
  )
}

fn lot_params() -> LotParams {
  LotParams {
    settings_policy,
    settings_name,
    tickets_script,
    reference_script,
    escrow_script,
  }
}

// --- Invariant 3: every ticket is paid ----------------------------------------
// Each 222 mint coincides with an escrow output ≥ ticket_price for that
// number and the platform fee. The 222 can only be minted by `MintTicket`,
// which requires a lot input, so `lot.Buy` always runs.

fn primary_event() -> EventDatum {
  new_event(25, 10, [])
}

fn primary_sale(tx: Transaction) -> Bool {
  and {
    validate_buy(
      lot_params(),
      LotDatum { event_policy, first: 1, last: 3, sold: 1 },
      buyer,
      mock_ref(20),
      tx,
    ),
    validate_mint_ticket(event_policy, tx),
  }
}

/// Replaces output `index` of `tx` by `output`.
fn replace_output(tx: Transaction, index: Int, output: Output) -> Transaction {
  Transaction {
    ..tx,
    outputs: list.indexed_map(
      tx.outputs,
      fn(i, o) {
        if i == index {
          output
        } else {
          o
        }
      },
    ),
  }
}

test inv3_paid_primary_sale_mints_the_ticket() {
  primary_sale(lot_fixtures.buy_tx(primary_event(), 1, 3, 1))
}

/// Escrow output (index 3) one lovelace below `ticket_price`.
test inv3_escrow_short_by_one_is_rejected() {
  let ev = primary_event()
  let escrow = lot_fixtures.escrow_output(ev, 2)
  let short = Output {
    ..escrow,
    value: assets.from_lovelace(ev.ticket_price - 1),
  }
  !primary_sale(lot_fixtures.buy_tx(ev, 1, 3, 1) |> replace_output(3, short))
}

/// Escrow output for another ticket number.
test inv3_escrow_for_another_number_is_rejected() {
  let ev = primary_event()
  !primary_sale(
    lot_fixtures.buy_tx(ev, 1, 3, 1)
      |> replace_output(3, lot_fixtures.escrow_output(ev, 3)),
  )
}

/// Platform fee (index 4) one lovelace short.
test inv3_platform_fee_short_by_one_is_rejected() {
  let ev = primary_event()
  let fee = lot_fixtures.sample_platform_fee(ev.ticket_price)
  !primary_sale(
    lot_fixtures.buy_tx(ev, 1, 3, 1)
      |> replace_output(4, key_output(base.platform_pkh, fee - 1)),
  )
}

/// Minting a ticket pair without spending a lot: `MintTicket` refuses, so no
/// 222 exists without `lot.Buy` (and its escrow output).
test inv3_mint_ticket_without_a_lot_is_rejected() {
  let ev = primary_event()
  let tx = lot_fixtures.buy_tx(ev, 1, 3, 1)
  !validate_mint_ticket(
    event_policy,
    Transaction {
      ..tx,
      inputs: list.filter(
        tx.inputs,
        fn(input) { input.output_reference != mock_ref(20) },
      ),
    },
  )
}

// --- Invariant 4: escrow exits ----------------------------------------------
// Escrow value leaves only through `Release` (status `Distributing`, §8
// shares) or `Refund` (status `Cancelled`, whoever holds that ticket's 222).

/// Two escrows of 10 ADA, no staff: the organizer gets 20 ADA.
fn release_with(ev: EventDatum) -> Transaction {
  release_tx(
    escrow_batch(2),
    EventDatum { ..ev, staff: [] },
    [key_output(organizer, 20_000_000)],
  )
}

fn release_passes(tx: Transaction) -> Bool {
  and {
    validate_release(escrow_script, tx),
    list.all(
      tx.inputs,
      fn(input) {
        expect transaction.InlineDatum(raw) = input.output.datum
        expect datum: EscrowDatum = raw
        validate_escrow_spend(datum, Release, input.output_reference, tx)
      },
    ),
  }
}

test inv4_release_when_distributing() {
  release_passes(release_with(distributing_event([])))
}

test inv4_release_on_sale_is_rejected() fail {
  release_passes(release_with(new_event(100, 1, [])))
}

test inv4_release_cancelled_is_rejected() fail {
  release_passes(release_with(cancelled_event()))
}

/// Shares follow §8: one lovelace short for the organizer fails.
test inv4_release_short_share_is_rejected() {
  let tx = release_tx(
    escrow_batch(2),
    distributing_event([]),
    [key_output(organizer, 19_999_999)],
  )
  !validate_release(escrow_script, tx)
}

fn refund_datum() -> EscrowDatum {
  EscrowDatum { event_policy, buyer, number, amount: escrow_fixtures.price }
}

/// Refund of ticket 24's escrow (`mock_ref(124)`) with the 222 in a wallet.
fn refund_with(ev: EventDatum) -> Bool {
  let tx = refund_tx(
    [
      escrow_utxo(event_policy, number, escrow_fixtures.price),
      wallet_ticket_utxo(1, event_policy, number),
    ],
    ev,
  )
  validate_escrow_spend(refund_datum(), Refund, mock_ref(124), tx)
}

test inv4_refund_when_cancelled() {
  refund_with(cancelled_event())
}

test inv4_refund_on_sale_is_rejected() {
  !refund_with(new_event(100, 1, []))
}

test inv4_refund_distributing_is_rejected() {
  !refund_with(distributing_event([]))
}

/// Without the ticket's 222 (another number in the wallet) no refund.
test inv4_refund_without_the_222_is_rejected() {
  let tx = refund_tx(
    [
      escrow_utxo(event_policy, number, escrow_fixtures.price),
      wallet_ticket_utxo(1, event_policy, number + 1),
    ],
    cancelled_event(),
  )
  !validate_escrow_spend(refund_datum(), Refund, mock_ref(124), tx)
}

// --- Invariant 6: pause/close safety ------------------------------------------
// No value-returning action reads Settings: each one passes in a tx that has
// no Settings reference input at all.

test inv6_unlist_without_settings() {
  let datum = ticket(Some(5_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(ticket_next(ticket(None), 2))
    |> with_signer(buyer)
  and {
    without_settings_ref(tx),
    validate_unlist(datum, mock_ref(0), tx),
  }
}

test inv6_withdraw_without_settings() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(to_owner_wallet(2))
    |> with_signer(buyer)
    |> with_validity(Some(distribution_date), None)
  and {
    without_settings_ref(tx),
    validate_withdraw(datum, mock_ref(0), tx),
  }
}

test inv6_redeem_without_settings() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(ticket_next(datum, 1))
    |> with_mint(assets.from_asset(event_policy, drink, -1))
    |> with_event_ref(event())
    |> with_signer(staff_a)
    |> with_signer(buyer)
    |> with_validity(None, Some(distribution_date - 1))
  and {
    without_settings_ref(tx),
    validate_redeem(datum, "DRINK", 1, mock_ref(0), tx),
  }
}

test inv6_release_without_settings() {
  let tx = release_with(distributing_event([]))
  and {
    without_settings_ref(tx),
    release_passes(tx),
  }
}

test inv6_refund_without_settings() {
  let tx = refund_tx(
    [
      escrow_utxo(event_policy, number, escrow_fixtures.price),
      wallet_ticket_utxo(1, event_policy, number),
    ],
    cancelled_event(),
  )
  and {
    without_settings_ref(tx),
    validate_escrow_spend(refund_datum(), Refund, mock_ref(124), tx),
  }
}

/// `BurnTicket` (E) and `BurnReference` (ticket_reference) of ticket 24, the
/// 222 and 2 vouchers coming from the holder's wallet.
fn burn_tx() -> Transaction {
  mock_tx()
    |> with_input(
        mock_input(2, Output { ..key_output(buyer, 0), value: ticket_value(2) }),
      )
    |> with_input(reference_input())
    |> with_mint(burn_pair(2))
    |> with_output(key_output(buyer, 3_500_000))
}

test inv6_burn_ticket_and_reference_without_settings() {
  let tx = burn_tx()
  and {
    without_settings_ref(tx),
    validate_burn_ticket(event_policy, tx),
    validate_burn_reference(mock_ref(1), tx),
  }
}

// --- Invariant 7: custody ---------------------------------------------------
// A 222 leaves the tickets script only through `Withdraw` (owner, after
// `withdraw_from` or cancellation); ownership changes only through a paid
// `BuyResale` before `resale_close`.

/// `Withdraw` before `withdraw_from` with the event `OnSale`.
test inv7_withdraw_early_is_rejected() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(to_owner_wallet(2))
    |> with_signer(buyer)
    |> with_event_ref(event())
    |> with_validity(Some(event_date), Some(event_date + 1))
  !validate_withdraw(datum, mock_ref(0), tx)
}

/// `Withdraw` signed by someone else.
test inv7_withdraw_by_a_stranger_is_rejected() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(Output { ..key_output(stranger, 0), value: ticket_value(2) })
    |> with_signer(stranger)
    |> with_validity(Some(distribution_date), None)
  !validate_withdraw(datum, mock_ref(0), tx)
}

/// `Unlist` cannot move the 222 to a wallet (no continuation at tickets).
test inv7_unlist_cannot_move_the_222_out() fail {
  let datum = ticket(Some(5_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(to_owner_wallet(2))
    |> with_signer(buyer)
  validate_unlist(datum, mock_ref(0), tx)
}

/// `List` cannot hand the ticket to someone else.
test inv7_list_cannot_change_the_owner() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(
        ticket_next(
          TicketDatum { ..datum, owner: stranger, listed: Some(5_000_000) },
          2,
        ),
      )
    |> with_signer(buyer)
    |> with_validity(None, Some(event_date - 1))
    |> with_settings(sample_config())
  !validate_list(
    settings_policy,
    settings_name,
    datum,
    5_000_000,
    mock_ref(0),
    tx,
  )
}

/// A `BuyResale` of ticket 24 listed at 11 ADA by `buyer` to `stranger`,
/// paying the seller `to_seller`; organizer 500 000, platform 100 000.
fn resale(to_seller: Int, upper: Int) -> Bool {
  let datum = ticket(Some(11_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(
        ticket_next(TicketDatum { ..datum, owner: stranger, listed: None }, 2),
      )
    |> with_output(key_output(buyer, to_seller))
    |> with_output(key_output(organizer, 500_000))
    |> with_output(key_output(base.platform_pkh, 100_000))
    |> with_validity(Some(upper - 3_600_000), Some(upper))
    |> with_settings(sample_config())
    |> with_event_ref(event())
  validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    stranger,
    mock_ref(0),
    tx,
  )
}

test inv7_paid_resale_changes_the_owner() {
  resale(11_000_000, event_date - 1)
}

test inv7_underpaid_resale_is_rejected() {
  !resale(10_999_999, event_date - 1)
}

test inv7_resale_after_resale_close_is_rejected() {
  !resale(11_000_000, event_date + 1)
}

/// The paid resale of `datum` (listed at 11 ADA by `buyer`) to `stranger`,
/// valid in the hour that ends at `upper` (exclusive).
fn resale_of(datum: TicketDatum, upper: Int) -> Bool {
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(
        ticket_next(TicketDatum { ..datum, owner: stranger, listed: None }, 2),
      )
    |> with_output(key_output(buyer, 11_000_000))
    |> with_output(key_output(organizer, 500_000))
    |> with_output(key_output(base.platform_pkh, 100_000))
    |> with_validity(Some(upper - 3_600_000), Some(upper))
    |> with_settings(sample_config())
    |> with_event_ref(event())
  validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    stranger,
    mock_ref(0),
    tx,
  )
}

/// Deferred (#25, L2.10 mutation testing): a `resale_close` earlier than the
/// event's date bounds the resale on its own.
test inv7_resale_bounded_by_the_datum_resale_close() {
  let close = event_date - 36_000_000
  let datum = TicketDatum { ..ticket(Some(11_000_000)), resale_close: close }
  resale_of(datum, close) && !resale_of(datum, close + 1)
}

/// ...and the event's `event_date` bounds it when the datum's `resale_close`
/// is later (a re-deposited 222, EC-L2-14).
test inv7_resale_bounded_by_the_event_date() {
  let datum = TicketDatum {
    ..ticket(Some(11_000_000)),
    resale_close: distribution_date,
  }
  resale_of(datum, event_date) && !resale_of(datum, event_date + 1)
}

// --- Invariant 8: immutable metadata -------------------------------------------
// A 100 token never moves; it is only burned together with its 222.

/// Spending the reference UTxO to move the 100 elsewhere (no burn).
test inv8_reference_cannot_move() {
  let tx = mock_tx()
    |> with_input(reference_input())
    |> with_output(
        Output {
          ..key_output(stranger, 0),
          value: assets.from_lovelace(1_500_000)
            |> assets.add(event_policy, reference_token_name(number), 1),
        },
      )
  !validate_burn_reference(mock_ref(1), tx)
}

/// Burning the 100 without its 222: both `ticket_reference` and `E` refuse.
test inv8_burn_100_without_the_222_is_rejected() {
  let tx = mock_tx()
    |> with_input(reference_input())
    |> with_mint(
        assets.from_asset(event_policy, reference_token_name(number), -1),
      )
  and {
    !validate_burn_reference(mock_ref(1), tx),
    !validate_burn_ticket(event_policy, tx),
  }
}

/// Burning another ticket's pair does not release this 100.
test inv8_burn_of_another_pair_is_rejected() {
  let tx = mock_tx()
    |> with_input(reference_input())
    |> with_mint(
        assets.from_asset(event_policy, user_token_name(number + 1), -1)
          |> assets.add(event_policy, reference_token_name(number + 1), -1),
      )
  !validate_burn_reference(mock_ref(1), tx)
}

/// Deferred (#25, L2.10 mutation testing): burning only the 222 while the
/// 100 moves to a wallet does not release the reference UTxO.
test inv8_burn_222_only_and_move_the_100_is_rejected() {
  let tx = mock_tx()
    |> with_input(reference_input())
    |> with_mint(assets.from_asset(event_policy, user_token_name(number), -1))
    |> with_output(
        Output {
          ..key_output(stranger, 0),
          value: assets.from_lovelace(1_500_000)
            |> assets.add(event_policy, reference_token_name(number), 1),
        },
      )
  !validate_burn_reference(mock_ref(1), tx)
}

test inv8_burn_with_the_222() {
  validate_burn_reference(mock_ref(1), burn_tx())
}

// --- Invariant 10: no stranded user value ------------------------------------
// Ticket min-ADA is recoverable (`Withdraw` + `BurnTicket` + `BurnReference`,
// one tx); lot min-ADA via `CloseLot`. Known exception: the event UTxO [D-19].

test inv10_ticket_min_ada_is_recoverable() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_input(reference_input())
    |> with_mint(burn_pair(2))
    |> with_output(key_output(buyer, 3_500_000))
    |> with_signer(buyer)
    |> with_validity(Some(distribution_date), None)
  and {
    validate_withdraw(datum, mock_ref(0), tx),
    validate_burn_ticket(event_policy, tx),
    validate_burn_reference(mock_ref(1), tx),
  }
}

/// The same tx with the event cancelled, before `withdraw_from`.
test inv10_ticket_min_ada_is_recoverable_when_cancelled() {
  let datum = ticket(Some(5_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_input(reference_input())
    |> with_mint(burn_pair(2))
    |> with_output(key_output(buyer, 3_500_000))
    |> with_signer(buyer)
    |> with_event_ref(cancelled_event())
    |> with_validity(Some(event_date - 7_200_000), Some(event_date - 1))
  and {
    validate_withdraw(datum, mock_ref(0), tx),
    validate_burn_ticket(event_policy, tx),
    validate_burn_reference(mock_ref(1), tx),
  }
}

test inv10_lot_min_ada_is_recoverable() {
  let lots = [lot_input(0, 1, 50, 10), lot_input(1, 51, 100, 0)]
  let tx = close_lots_tx(lots, new_event(100, 2, []))
  and {
    validate_close_lot(
      LotDatum { event_policy, first: 1, last: 50, sold: 10 },
      mock_ref(20),
      tx,
    ),
    validate_close_lot(
      LotDatum { event_policy, first: 51, last: 100, sold: 0 },
      mock_ref(21),
      tx,
    ),
  }
}

// --- Deferred coverage (#25, L2.10) ------------------------------------------
// Invariants 1, 2 and 9 are L1 rules with their own tests next to each rule
// (`event_mint.invariant_1_*`, `lot.invariant_2_*`, `event.invariant_9_*`);
// one representative of each is repeated here so that this file states every
// invariant of §10. Invariant 5 gets the L2 rules that had no test yet
// (`List`, `Unlist`, `BuyResale`, `Refund`, `Release`), invariant 6 states
// `CloseLot` explicitly, and invariants 3 and 4 get property tests.

// --- Invariant 1: event uniqueness --------------------------------------------

/// `BurnLot` (the only other branch of `E` that touches `EVENT`'s policy
/// besides `CreateEvent`) cannot mint a second `EVENT`.
test inv1_burn_lot_cannot_mint_an_event_token() fail {
  validate_burn_lot(
    event_policy,
    mock_tx()
      |> with_mint(
          assets.from_asset(event_policy, cip68.lot_token_name, -1)
            |> assets.add(event_policy, cip68.event_token_name, 1),
        ),
  )
}

// --- Invariant 2: supply ------------------------------------------------------

/// A sold-out lot `[1, 3]` sells nothing: the next number would be 4.
test inv2_a_sold_out_lot_sells_nothing() {
  !validate_buy(
    lot_params(),
    LotDatum { event_policy, first: 1, last: 3, sold: 3 },
    buyer,
    mock_ref(20),
    lot_fixtures.buy_tx(primary_event(), 1, 3, 3),
  )
}

// --- Invariant 5: the platform cannot move tickets or funds -------------------
// Each L2 rule with `platform_pkh` as the only signer (and, where the rule
// needs no signature, with the platform signing a tx that breaks the rule).

test inv5_platform_cannot_list() {
  let datum = ticket(None)
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(
        ticket_next(TicketDatum { ..datum, listed: Some(5_000_000) }, 2),
      )
    |> with_signer(base.platform_pkh)
    |> with_validity(None, Some(event_date - 1))
    |> with_settings(sample_config())
  !validate_list(
    settings_policy,
    settings_name,
    datum,
    5_000_000,
    mock_ref(0),
    tx,
  )
}

test inv5_platform_cannot_unlist() {
  let datum = ticket(Some(5_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(ticket_next(ticket(None), 2))
    |> with_signer(base.platform_pkh)
  !validate_unlist(datum, mock_ref(0), tx)
}

/// `BuyResale` needs no signature: the platform's signature cannot stand in
/// for the seller's payment.
test inv5_platform_signature_does_not_pay_a_resale() {
  let datum = ticket(Some(11_000_000))
  let tx = mock_tx()
    |> with_input(ticket_input(datum, 2))
    |> with_output(
        ticket_next(
          TicketDatum { ..datum, owner: base.platform_pkh, listed: None },
          2,
        ),
      )
    |> with_output(key_output(organizer, 500_000))
    |> with_output(key_output(base.platform_pkh, 100_000))
    |> with_signer(base.platform_pkh)
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
    |> with_settings(sample_config())
    |> with_event_ref(event())
  !validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    base.platform_pkh,
    mock_ref(0),
    tx,
  )
}

/// `Refund` needs no signature: the platform signing does not replace the 222.
test inv5_platform_cannot_refund_without_the_222() {
  let tx = refund_tx(
    [
      escrow_utxo(event_policy, number, escrow_fixtures.price),
      mock_input(1, key_output(base.platform_pkh, 5_000_000)),
    ],
    cancelled_event(),
  )
    |> with_output(key_output(base.platform_pkh, escrow_fixtures.price))
    |> with_signer(base.platform_pkh)
  !validate_escrow_spend(refund_datum(), Refund, mock_ref(124), tx)
}

/// `Release` needs no signature: the platform signing a release that pays it
/// instead of the organizer fails.
test inv5_platform_cannot_take_a_release() {
  let tx = release_tx(
    escrow_batch(2),
    distributing_event([]),
    [key_output(base.platform_pkh, 20_000_000)],
  )
    |> with_signer(base.platform_pkh)
  !validate_release(escrow_script, tx)
}

// --- Invariant 6: CloseLot ----------------------------------------------------

test inv6_close_lot_without_settings() {
  let tx = close_lots_tx([lot_input(0, 1, 3, 3)], new_event(100, 1, []))
  and {
    without_settings_ref(tx),
    validate_close_lot(
      LotDatum { event_policy, first: 1, last: 3, sold: 3 },
      mock_ref(20),
      tx,
    ),
  }
}

// --- Invariant 9: frozen staff ------------------------------------------------

/// Once `Distributing`, no event action applies (here `MarkAbsent`).
test inv9_distributing_event_has_no_transitions() fail {
  let old = EventDatum { ..event(), status: types.Distributing }
  validate_event(
    old,
    types.MarkAbsent { staff_pkh: staff_a },
    mock_ref(10),
    event_spend_tx(
      old,
      EventDatum {
        ..old,
        staff: [
          StaffMember {
            pkh: staff_a,
            payment: Percentage { bp: 1_000 },
            active: False,
          },
        ],
      },
    ),
  )
}

/// ...nor once `Cancelled` (here `UpdateVouchers`).
test inv9_cancelled_event_has_no_transitions() fail {
  let old = EventDatum { ..event(), status: types.Cancelled }
  validate_event(
    old,
    types.UpdateVouchers { vouchers: [], amount: 0 },
    mock_ref(10),
    event_spend_tx(
      old,
      EventDatum { ..old, vouchers: [], vouchers_per_ticket: 0 },
    ),
  )
}

// --- Invariants 3 and 4 as properties -------------------------------------------

/// Invariant 3 for any ticket price: the primary sale with the exact escrow
/// and fee passes; one lovelace less in the escrow or in the platform fee
/// fails.
test prop_inv3_every_ticket_is_paid(
  price via fuzz.int_between(2_000_000, 1_000_000_000_000),
) {
  let ev = EventDatum { ..primary_event(), ticket_price: price }
  let tx = lot_fixtures.buy_tx(ev, 1, 3, 1)
  let fee = lot_fixtures.sample_platform_fee(price)
  let escrow = lot_fixtures.escrow_output(ev, 2)
  and {
    primary_sale(tx),
    !primary_sale(
      tx
        |> replace_output(
            3,
            Output { ..escrow, value: assets.from_lovelace(price - 1) },
          ),
    ),
    !primary_sale(
      tx |> replace_output(4, key_output(base.platform_pkh, fee - 1)),
    ),
  }
}

/// Invariant 4, `Refund`: for any ticket number and event status, the escrow
/// is refunded to whoever brings the 222 only when the event is `Cancelled`.
test prop_inv4_refund_only_when_cancelled(
  (n, status) via fuzz.both(
    fuzz.int_between(1, 100_000),
    fuzz.one_of([types.OnSale, types.Cancelled, types.Distributing]),
  ),
) {
  let tx = refund_tx(
    [
      escrow_utxo(event_policy, n, escrow_fixtures.price),
      wallet_ticket_utxo(1, event_policy, n),
    ],
    EventDatum { ..cancelled_event(), status },
  )
  validate_escrow_spend(
    EscrowDatum { ..refund_datum(), number: n },
    Refund,
    mock_ref(100 + n),
    tx,
  ) == ( status == types.Cancelled )
}

/// Invariant 4, `Release`: for random escrow amounts and a staff member at a
/// random percentage, the §8 shares pass and one lovelace less to either
/// party fails (when they are owed something).
test prop_inv4_release_pays_the_shares(
  (lovelaces, bp) via fuzz.both(
    fuzz.list_between(fuzz.int_between(2_000_000, 1_000_000_000), 1, 4),
    fuzz.int_between(0, 10_000),
  ),
) {
  let inputs = list.indexed_map(
    lovelaces,
    fn(i, l) { escrow_utxo(event_policy, i + 1, l) },
  )
  let total = list.foldl(lovelaces, 0, fn(l, acc) { acc + l })
  let staff = [
    StaffMember { pkh: staff_a, payment: Percentage { bp }, active: True },
  ]
  let share = total * bp / 10_000
  let release = fn(to_staff, to_organizer) {
    validate_release(
      escrow_script,
      release_tx(
        inputs,
        distributing_event(staff),
        [key_output(staff_a, to_staff), key_output(organizer, to_organizer)],
      ),
    )
  }
  and {
    release(share, total - share),
    share == 0 || !release(share - 1, total - share),
    total - share == 0 || !release(share, total - share - 1),
  }
}
