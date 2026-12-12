//// Deferred tests of the tickets contract (issue #25): the coverage that the
//// L2.7+ PRs left out (spec/carrot.md §7.4): `Withdraw` (L2.7), `Withdraw` +
//// `Refund` (L2.7/L2.9), `BuyResale` with the event (L2.10) and the
//// `resale_fees` vectors.
////
//// The fixtures of `carrot/tickets` are private, so the few builders needed
//// here are copied below; the shared ones come from `carrot/fixtures/*`.
//// Validator modules cannot be imported, so the wrapper is covered through
//// `validate_tickets` (the function `validators/tickets.ak` delegates to).

use aiken/fuzz
use aiken/interval.{Finite, Interval, IntervalBound, NegativeInfinity}
use cardano/address
use cardano/assets.{Assets}
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use carrot/cip68
use carrot/escrow.{validate_escrow_spend}
use carrot/fixtures/base.{
  buyer, distribution_date, drink, event_date, event_policy, key_output,
  mock_input, mock_ref, mock_tx, organizer, other_policy, platform_pkh,
  reference_script, sample_config, script_output, settings_name, settings_policy,
  signed_only_by, staff_a, stranger, tickets_script, with_event_ref, with_input,
  with_mint, with_output, with_settings, with_signer, with_validity,
}
use carrot/fixtures/escrow.{escrow_utxo, wallet_ticket_utxo} as escrow_fixtures
use carrot/fixtures/event.{new_event}
use carrot/ticket_mint.{validate_burn_ticket}
use carrot/ticket_reference.{validate_burn_reference}
use carrot/tickets.{
  resale_fees, validate_buy_resale, validate_tickets, validate_withdraw,
}
use carrot/types.{
  Cancelled, Currency, Distributing, EscrowDatum, EventDatum, OnSale,
  PlatformConfig, Refund, TicketDatum, Withdraw,
}

// ------------------------------------------------------------------ fixtures

const number: Int = 24

const one_hour: Int = 3_600_000

fn sample_ticket(listed: Option<Int>) -> TicketDatum {
  TicketDatum {
    event_policy,
    number,
    owner: buyer,
    organizer,
    currency: Currency { policy: "", name: "" },
    original_price: 10_000_000,
    max_price: 12_000_000,
    resale_fee: 500,
    resale_close: event_date,
    withdraw_from: distribution_date,
    listed,
  }
}

/// Ticket `n`: 2 ADA, `E.222(n)` and 2 vouchers.
fn value_of(n: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(n), 1)
    |> assets.add(event_policy, drink, 2)
}

fn ticket_value() -> Assets {
  value_of(number)
}

fn ticket_output(datum: TicketDatum) -> Output {
  script_output(tickets_script, value_of(datum.number), datum)
}

/// The ticket and its vouchers in the owner's wallet.
fn withdrawn_output(datum: TicketDatum) -> Output {
  Output { ..key_output(datum.owner, 0), value: value_of(datum.number) }
}

/// `datum` (input 0) withdrawn to the owner's wallet, signed by the owner,
/// valid in the hour from `lower`. No Settings and no event reference.
fn withdraw_tx_from(datum: TicketDatum, lower: Int) -> Transaction {
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_output(withdrawn_output(datum))
    |> with_signer(datum.owner)
    |> with_validity(Some(lower), Some(lower + one_hour))
}

/// After `withdraw_from`.
fn late_withdraw_tx(datum: TicketDatum) -> Transaction {
  withdraw_tx_from(datum, datum.withdraw_from)
}

/// Before `withdraw_from` (the hour before it), with `event` referenced.
fn early_withdraw_tx(datum: TicketDatum, event: EventDatum) -> Transaction {
  withdraw_tx_from(datum, datum.withdraw_from - one_hour)
    |> with_event_ref(event)
}

fn run_withdraw(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_withdraw(datum, mock_ref(0), tx)
}

fn event_with(status: types.EventStatus) -> EventDatum {
  EventDatum { ..new_event(100, 1, []), status }
}

fn cancelled_event() -> EventDatum {
  event_with(Cancelled)
}

fn with_outputs(tx: Transaction, outputs: List<Output>) -> Transaction {
  Transaction { ..tx, outputs }
}

fn with_inputs(tx: Transaction, inputs: List<Input>) -> Transaction {
  Transaction { ..tx, inputs }
}

/// Replaces the value of the spent ticket (input 0).
fn with_input_value(tx: Transaction, value: Assets) -> Transaction {
  expect [input] = tx.inputs
  with_inputs(tx, [mock_input(0, Output { ..input.output, value })])
}

/// The tickets script address with `stranger` as stake credential.
fn staked_tickets_address() -> address.Address {
  address.from_script(tickets_script)
    |> address.with_delegation_key(stranger)
}

// ------------------------------------------------------------------ Withdraw
// spec/carrot.md §7.4 (Withdraw), EC-L2-05/13/14, invariant 6. Deferred list
// of #25, section L2.7.

// --- EC-L2-13: the 222 must leave the tickets script ------------------------

/// The 222 goes back to the tickets script under another stake credential:
/// the check is on the payment credential, not on the whole address.
test withdraw_222_back_with_another_stake_credential() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_outputs(
          [
            Output {
              ..ticket_output(TicketDatum { ..datum, withdraw_from: 0 }),
              address: staked_tickets_address(),
            },
          ],
        ),
  )
}

/// The 222 goes back to the tickets script with the very same datum.
test withdraw_222_back_with_the_same_datum() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum) |> with_outputs([ticket_output(datum)]),
  )
}

/// The 222 goes back to the tickets script alone (the vouchers to the
/// wallet): what is checked is the 222, not the vouchers.
test withdraw_222_back_without_the_vouchers() {
  let datum = sample_ticket(None)
  let only_222 = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(number), 1)
  let vouchers = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, drink, 2)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_outputs(
          [
            script_output(tickets_script, only_222, datum),
            Output { ..key_output(buyer, 0), value: vouchers },
          ],
        ),
  )
}

/// The 222 goes back to the tickets script next to a change output at the
/// wallet: one output holding it is enough to reject.
test withdraw_222_back_next_to_a_wallet_output() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_outputs([key_output(buyer, 5_000_000), ticket_output(datum)]),
  )
}

/// The 222 goes to the wallet and a second output at the tickets script
/// carries something else (ADA and vouchers, no 222): allowed.
test withdraw_with_another_output_at_the_tickets_script() {
  let datum = sample_ticket(None)
  let other = assets.from_lovelace(3_000_000)
    |> assets.add(event_policy, drink, 1)
    |> assets.add(event_policy, cip68.user_token_name(number + 1), 1)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_output(script_output(tickets_script, other, datum)),
  )
}

/// The 222 of another event (same number) may stay at the tickets script.
test withdraw_with_a_222_of_another_policy_at_the_tickets_script() {
  let datum = sample_ticket(None)
  let other = assets.from_lovelace(2_000_000)
    |> assets.add(other_policy, cip68.user_token_name(number), 1)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_output(script_output(tickets_script, other, datum)),
  )
}

// --- Date edges: after(withdraw_from) ----------------------------------------

test withdraw_from_exactly_withdraw_from() {
  let datum = sample_ticket(None)
  run_withdraw(datum, withdraw_tx_from(datum, datum.withdraw_from))
}

/// One millisecond early, with the event `OnSale` referenced: rejected.
test withdraw_from_one_ms_before_withdraw_from() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    withdraw_tx_from(datum, datum.withdraw_from - 1)
      |> with_event_ref(new_event(100, 1, [])),
  )
}

/// One millisecond early without an event reference: `event_ref` fails.
test withdraw_from_one_ms_before_withdraw_from_without_event_ref() fail {
  let datum = sample_ticket(None)
  run_withdraw(datum, withdraw_tx_from(datum, datum.withdraw_from - 1))
}

/// Without an event reference, `event_ref` fails (the `or` reads it).
test withdraw_validity_crosses_withdraw_from() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_validity(
          Some(datum.withdraw_from - one_hour),
          Some(datum.withdraw_from + one_hour),
        ),
  )
}

/// Crossing the date with the event `OnSale` referenced: rejected.
test withdraw_validity_crosses_withdraw_from_event_on_sale() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_validity(
          Some(datum.withdraw_from - one_hour),
          Some(datum.withdraw_from + one_hour),
        )
      |> with_event_ref(new_event(100, 1, [])),
  )
}

/// No lower bound and no cancelled event: `event_ref` fails.
test withdraw_without_lower_bound() fail {
  let datum = sample_ticket(None)
  run_withdraw(datum, late_withdraw_tx(datum) |> with_validity(None, None))
}

/// No lower bound with the event `OnSale`: rejected.
test withdraw_without_lower_bound_event_on_sale() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_validity(None, Some(datum.withdraw_from + one_hour))
      |> with_event_ref(new_event(100, 1, [])),
  )
}

/// No lower bound, but the event is cancelled: allowed.
test withdraw_without_lower_bound_event_cancelled() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_validity(None, None)
      |> with_event_ref(cancelled_event()),
  )
}

/// An exclusive finite lower bound at `withdraw_from - 1` starts at
/// `withdraw_from`: allowed.
test withdraw_exclusive_lower_bound_just_before() {
  let datum = sample_ticket(None)
  let tx = late_withdraw_tx(datum)
  run_withdraw(
    datum,
    Transaction {
      ..tx,
      validity_range: Interval {
        ..tx.validity_range,
        lower_bound: IntervalBound {
          bound_type: Finite(datum.withdraw_from - 1),
          is_inclusive: False,
        },
      },
    },
  )
}

/// A negative-infinity lower bound written explicitly: not "after".
test withdraw_negative_infinity_lower_bound_event_on_sale() {
  let datum = sample_ticket(None)
  let tx = late_withdraw_tx(datum) |> with_event_ref(new_event(100, 1, []))
  !run_withdraw(
    datum,
    Transaction {
      ..tx,
      validity_range: Interval {
        ..tx.validity_range,
        lower_bound: IntervalBound {
          bound_type: NegativeInfinity,
          is_inclusive: True,
        },
      },
    },
  )
}

/// EC-L2-14: the date comes from the ticket datum, not from the event.
test withdraw_date_from_the_datum_not_the_event() {
  let datum = TicketDatum {
    ..sample_ticket(None),
    withdraw_from: event_date - one_hour,
  }
  run_withdraw(datum, late_withdraw_tx(datum))
}

// --- Before the date: the event must be Cancelled ----------------------------

/// Before the date without the event reference: `event_ref` fails.
test withdraw_before_the_date_without_event_ref() fail {
  let datum = sample_ticket(None)
  run_withdraw(datum, withdraw_tx_from(datum, datum.withdraw_from - one_hour))
}

test withdraw_before_the_date_event_distributing() {
  let datum = sample_ticket(None)
  !run_withdraw(datum, early_withdraw_tx(datum, event_with(Distributing)))
}

/// A `Cancelled` event of another policy is not this ticket's event:
/// `event_ref` finds nothing.
test withdraw_before_the_date_cancelled_event_of_another_policy() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    early_withdraw_tx(
      datum,
      EventDatum { ..cancelled_event(), event_policy: other_policy },
    ),
  )
}

/// The `E.EVENT` of another policy carrying a `Cancelled` datum that claims
/// to be `E`'s event: authentication is by the NFT, not by the datum.
test withdraw_before_the_date_fake_cancelled_with_another_nft() fail {
  let datum = sample_ticket(None)
  let fake = mock_input(
    902,
    script_output(
      base.event_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(other_policy, cip68.event_token_name, 1),
      cancelled_event(),
    ),
  )
  run_withdraw(
    datum,
    withdraw_tx_from(datum, datum.withdraw_from - one_hour)
      |> base.with_reference_input(fake),
  )
}

/// A fake `OnSale` event of another policy next to the real `Cancelled` one:
/// the real one is found.
test withdraw_before_the_date_fake_event_next_to_the_cancelled_one() {
  let datum = sample_ticket(None)
  let tx = withdraw_tx_from(datum, datum.withdraw_from - one_hour)
    |> with_event_ref(
        EventDatum { ..new_event(100, 1, []), event_policy: other_policy },
      )
    |> with_event_ref(cancelled_event())
  run_withdraw(datum, tx)
}

/// After `withdraw_from` the event is not read: `OnSale` referenced is fine.
test withdraw_after_the_date_event_on_sale() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum) |> with_event_ref(new_event(100, 1, [])),
  )
}

/// After `withdraw_from` with the event `Distributing` referenced: fine too.
test withdraw_after_the_date_event_distributing() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum) |> with_event_ref(event_with(Distributing)),
  )
}

// --- Signature: only the owner -----------------------------------------------

test withdraw_signed_by_the_organizer_only() {
  let datum = sample_ticket(None)
  !run_withdraw(datum, late_withdraw_tx(datum) |> signed_only_by(organizer))
}

test withdraw_signed_by_staff_only() {
  let datum = sample_ticket(None)
  !run_withdraw(datum, late_withdraw_tx(datum) |> signed_only_by(staff_a))
}

test withdraw_signed_by_the_platform_only() {
  let datum = sample_ticket(None)
  !run_withdraw(datum, late_withdraw_tx(datum) |> signed_only_by(platform_pkh))
}

/// Organizer, staff and platform together, with the event cancelled: still
/// not the owner.
test withdraw_signed_by_organizer_staff_and_platform() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    early_withdraw_tx(datum, cancelled_event())
      |> signed_only_by(organizer)
      |> with_signer(staff_a)
      |> with_signer(platform_pkh),
  )
}

test withdraw_without_signatures() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    Transaction { ..late_withdraw_tx(datum), extra_signatories: [] },
  )
}

/// The owner next to other signers: allowed.
test withdraw_signed_by_the_owner_and_others() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum) |> with_signer(organizer) |> with_signer(stranger),
  )
}

// --- EC-L2-05: the spent input must hold exactly one E.222(n) ----------------

test withdraw_input_without_the_222() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_input_value(
          assets.from_lovelace(2_000_000)
            |> assets.add(event_policy, drink, 2),
        ),
  )
}

test withdraw_input_with_the_222_of_another_number() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum) |> with_input_value(value_of(number + 1)),
  )
}

test withdraw_input_with_the_222_of_another_policy() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_input_value(
          assets.from_lovelace(2_000_000)
            |> assets.add(other_policy, cip68.user_token_name(number), 1),
        ),
  )
}

test withdraw_input_with_two_copies_of_the_222() fail {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_input_value(
          ticket_value()
            |> assets.add(event_policy, cip68.user_token_name(number), 1),
        ),
  )
}

/// The datum points at an input that is not in the tx.
test withdraw_own_input_missing() fail {
  let datum = sample_ticket(None)
  validate_withdraw(datum, mock_ref(7), late_withdraw_tx(datum))
}

// --- Invariant 6: Withdraw never reads Settings ------------------------------

test withdraw_with_settings_paused() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    late_withdraw_tx(datum)
      |> with_settings(PlatformConfig { ..sample_config(), paused: True }),
  )
}

test withdraw_before_the_date_cancelled_with_settings_paused() {
  let datum = sample_ticket(None)
  run_withdraw(
    datum,
    early_withdraw_tx(datum, cancelled_event())
      |> with_settings(PlatformConfig { ..sample_config(), paused: True }),
  )
}

test withdraw_without_settings() {
  let datum = sample_ticket(None)
  let tx = late_withdraw_tx(datum)
  and {
    tx.reference_inputs == [],
    run_withdraw(datum, tx),
  }
}

// --- Several tickets in one tx -----------------------------------------------

fn second_ticket() -> TicketDatum {
  TicketDatum { ..sample_ticket(Some(11_000_000)), number: number + 1 }
}

/// Tickets 24 and 25 (inputs 0 and 1) withdrawn together.
fn two_tickets_tx(outputs: List<Output>) -> Transaction {
  let a = sample_ticket(None)
  let b = second_ticket()
  mock_tx()
    |> with_input(mock_input(0, ticket_output(a)))
    |> with_input(mock_input(1, ticket_output(b)))
    |> with_outputs(outputs)
    |> with_signer(buyer)
    |> with_validity(Some(distribution_date), None)
}

test withdraw_two_tickets_in_one_tx() {
  let a = sample_ticket(None)
  let b = second_ticket()
  let tx = two_tickets_tx([withdrawn_output(a), withdrawn_output(b)])
  and {
    validate_withdraw(a, mock_ref(0), tx),
    validate_withdraw(b, mock_ref(1), tx),
  }
}

/// Both tickets in a single wallet output.
test withdraw_two_tickets_in_one_output() {
  let a = sample_ticket(None)
  let b = second_ticket()
  let both = Output {
    ..key_output(buyer, 0),
    value: assets.merge(value_of(number), value_of(number + 1)),
  }
  let tx = two_tickets_tx([both])
  and {
    validate_withdraw(a, mock_ref(0), tx),
    validate_withdraw(b, mock_ref(1), tx),
  }
}

/// Ticket 25 goes back to the tickets script: its own Withdraw fails even if
/// ticket 24's passes.
test withdraw_two_tickets_one_back_at_the_script() {
  let a = sample_ticket(None)
  let b = second_ticket()
  let tx = two_tickets_tx([withdrawn_output(a), ticket_output(b)])
  and {
    validate_withdraw(a, mock_ref(0), tx),
    !validate_withdraw(b, mock_ref(1), tx),
  }
}

// --- Composition: Withdraw + BurnTicket (E) + BurnReference ------------------

/// The `ticket_reference` UTxO holding `E.100(n)`.
fn reference_input(index: Int, n: Int) -> Input {
  mock_input(
    index,
    Output {
      address: address.from_script(reference_script),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, cip68.reference_token_name(n), 1),
      datum: InlineDatum(Void),
      reference_script: None,
    },
  )
}

/// The owner withdraws ticket 24 and burns it in the same tx: 222, 100 and
/// both vouchers burnt; the ADA goes to the wallet.
fn withdraw_and_burn_tx() -> Transaction {
  let datum = sample_ticket(None)
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_input(reference_input(1, number))
    |> with_output(key_output(buyer, 4_000_000))
    |> with_mint(
        assets.from_asset(event_policy, cip68.user_token_name(number), -1)
          |> assets.add(event_policy, cip68.reference_token_name(number), -1)
          |> assets.add(event_policy, drink, -2),
      )
    |> with_signer(buyer)
    |> with_validity(Some(distribution_date), None)
}

test withdraw_burn_ticket_and_burn_reference_in_one_tx() {
  let tx = withdraw_and_burn_tx()
  and {
    validate_withdraw(sample_ticket(None), mock_ref(0), tx),
    validate_burn_ticket(event_policy, tx),
    validate_burn_reference(mock_ref(1), tx),
  }
}

/// Same tx before the date with the event `OnSale`: `Withdraw` stops it even
/// though both burns would pass.
test withdraw_and_burn_before_the_date_is_rejected() {
  let tx = withdraw_and_burn_tx()
    |> with_validity(Some(distribution_date - one_hour), None)
    |> with_event_ref(new_event(100, 1, []))
  and {
    !validate_withdraw(sample_ticket(None), mock_ref(0), tx),
    validate_burn_ticket(event_policy, tx),
    validate_burn_reference(mock_ref(1), tx),
  }
}

// --- Wrapper: validate_tickets dispatches Withdraw ---------------------------

fn run_tickets(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_tickets(
    settings_policy,
    settings_name,
    datum,
    Withdraw,
    mock_ref(0),
    tx,
  )
}

test spend_withdraw_dispatch() {
  let datum = sample_ticket(Some(5_000_000))
  run_tickets(datum, late_withdraw_tx(datum))
}

test spend_withdraw_without_signature_is_rejected() {
  let datum = sample_ticket(None)
  !run_tickets(
    datum,
    Transaction { ..late_withdraw_tx(datum), extra_signatories: [] },
  )
}

test spend_withdraw_222_back_is_rejected() {
  let datum = sample_ticket(None)
  !run_tickets(
    datum,
    late_withdraw_tx(datum) |> with_outputs([ticket_output(datum)]),
  )
}

// ------------------------------------------------------- Withdraw + Refund
// Pending item of #25, section L2.7: `Refund` (escrow) + `Withdraw` (tickets)
// in the same tx, as a unit test, now that L2.9 exists.

/// The escrow spend handler with `Refund` on `escrow`.
fn escrow_refund_ok(escrow: Input, tx: Transaction) -> Bool {
  expect InlineDatum(raw) = escrow.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Refund, escrow.output_reference, tx)
}

/// Ticket 24, listed, withdrawn before `withdraw_from` with `event`
/// referenced, next to the escrow of its primary sale (10 ADA to the owner).
fn withdraw_and_refund_tx(
  event: EventDatum,
) -> (TicketDatum, Input, Transaction) {
  let datum = sample_ticket(Some(11_000_000))
  let escrow = escrow_utxo(event_policy, number, 10_000_000)
  let tx = early_withdraw_tx(datum, event)
    |> with_input(escrow)
    |> with_output(key_output(buyer, 10_000_000))
  (datum, escrow, tx)
}

/// The event is cancelled: the owner takes the ticket out (the listing ends
/// with it) and claims the refund of its primary sale in one tx.
test withdraw_and_refund_in_one_tx() {
  let (datum, escrow, tx) = withdraw_and_refund_tx(cancelled_event())
  run_withdraw(datum, tx) && escrow_refund_ok(escrow, tx)
}

/// The same tx with the event `OnSale`: neither passes.
test withdraw_and_refund_event_on_sale() {
  let (datum, escrow, tx) = withdraw_and_refund_tx(event_with(OnSale))
  !run_withdraw(datum, tx) && !escrow_refund_ok(escrow, tx)
}

/// The event is cancelled but the 222 goes back to the tickets script: the
/// refund alone passes (it only follows the 222, D-2); `Withdraw` stops this
/// tx. With `Unlist`/`List` instead of `Withdraw` the refund passes and the
/// ticket stays in the contract, but it can no longer be resold (L2.10).
test withdraw_and_refund_222_back_at_the_script() {
  let (datum, escrow, tx) = withdraw_and_refund_tx(cancelled_event())
  let tx = tx
    |> with_outputs([ticket_output(datum), key_output(buyer, 10_000_000)])
  !run_withdraw(datum, tx) && escrow_refund_ok(escrow, tx)
}

// ------------------------------------------------------------------ BuyResale
// spec/carrot.md §7.4 (BuyResale), L2.10 (#31): the event is `OnSale` and the
// tx is before its `event_date`. Deferred list of #25, section L2.10.

const seller: ByteArray =
  #"07070707070707070707070707070707070707070707070707070707"

/// Ticket 24 listed at 11 ADA by `seller`.
fn listed_by_seller() -> TicketDatum {
  TicketDatum { ..sample_ticket(Some(11_000_000)), owner: seller }
}

/// `datum` (input 0) bought by `buyer`: continuation, exact payments (the
/// price to the owner, 5 % and 1 % of the 10 ADA `original_price` to the
/// organizer and the platform), Settings, `event` referenced and a validity
/// range of one hour that ends at `upper` (exclusive).
fn buy_resale_tx(
  datum: TicketDatum,
  event: EventDatum,
  upper: Int,
) -> Transaction {
  expect Some(price) = datum.listed
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_output(
        ticket_output(TicketDatum { ..datum, owner: buyer, listed: None }),
      )
    |> with_output(key_output(datum.owner, price))
    |> with_output(key_output(datum.organizer, 500_000))
    |> with_output(key_output(platform_pkh, 100_000))
    |> with_validity(Some(upper - one_hour), Some(upper))
    |> with_settings(sample_config())
    |> with_event_ref(event)
}

fn run_buy_resale(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    buyer,
    mock_ref(0),
    tx,
  )
}

/// Sanity check of the builder: the plain resale passes.
test buy_resale_builder_passes() {
  let datum = listed_by_seller()
  run_buy_resale(datum, buy_resale_tx(datum, event_with(OnSale), event_date))
}

/// The event `Cancelled` or `Distributing` with every other condition met.
test buy_resale_event_not_on_sale() {
  let datum = listed_by_seller()
  and {
    !run_buy_resale(
      datum,
      buy_resale_tx(datum, event_with(Cancelled), event_date - 1),
    ),
    !run_buy_resale(
      datum,
      buy_resale_tx(datum, event_with(Distributing), event_date - 1),
    ),
  }
}

/// A ticket of another event Q, with Q's event `OnSale` as the only reference:
/// the event read is the one of `datum.event_policy`, not a fixed policy.
test buy_resale_of_another_event() {
  let datum = TicketDatum { ..listed_by_seller(), event_policy: other_policy }
  let value = assets.from_lovelace(2_000_000)
    |> assets.add(other_policy, cip68.user_token_name(number), 1)
  let tx = mock_tx()
    |> with_input(mock_input(0, script_output(tickets_script, value, datum)))
    |> with_output(
        script_output(
          tickets_script,
          value,
          TicketDatum { ..datum, owner: buyer, listed: None },
        ),
      )
    |> with_output(key_output(seller, 11_000_000))
    |> with_output(key_output(organizer, 500_000))
    |> with_output(key_output(platform_pkh, 100_000))
    |> with_validity(Some(event_date - one_hour), Some(event_date))
    |> with_settings(sample_config())
    |> with_event_ref(
        EventDatum { ..event_with(OnSale), event_policy: other_policy },
      )
  run_buy_resale(datum, tx)
}

/// Edges of both deadlines around `event_date` (±3 ms): the resale passes iff
/// the (exclusive) upper bound is at or before the datum's `resale_close` and
/// the event's own `event_date`.
test prop_buy_resale_before_both_deadlines_edges(
  (close, date, upper) via fuzz.tuple3(
    fuzz.int_between(-3, 3),
    fuzz.int_between(-3, 3),
    fuzz.int_between(-3, 3),
  ),
) {
  let datum = TicketDatum {
    ..listed_by_seller(),
    resale_close: event_date + close,
  }
  let event = EventDatum { ..event_with(OnSale), event_date: event_date + date }
  let ok = upper <= close && upper <= date
  fuzz.label_when(ok, @"passes", @"fails")
  run_buy_resale(datum, buy_resale_tx(datum, event, event_date + upper)) == ok
}

/// The same rule with unrelated random dates (the datum of a re-deposited
/// 222 can carry any `resale_close`, EC-L2-14).
test prop_buy_resale_before_both_deadlines_random(
  (close, date, upper) via fuzz.tuple3(
    fuzz.int_between(0, 2_000_000_000_000),
    fuzz.int_between(0, 2_000_000_000_000),
    fuzz.int_between(0, 2_000_000_000_000),
  ),
) {
  let datum = TicketDatum { ..listed_by_seller(), resale_close: close }
  let event = EventDatum { ..event_with(OnSale), event_date: date }
  let ok = upper <= close && upper <= date
  fuzz.label_when(ok, @"passes", @"fails")
  run_buy_resale(datum, buy_resale_tx(datum, event, upper)) == ok
}

// --- Composition: BuyResale + Refund of another ticket -----------------------

/// `buyer` buys ticket 24 of event E (`OnSale`) and, in the same tx, claims
/// the refund of ticket 9 of another event Q (cancelled) with the 222 from its
/// wallet. Two events, two rules, and `Refund` asks for no payment, so no
/// output is counted twice: both pass.
test buy_resale_and_refund_of_another_event() {
  let datum = listed_by_seller()
  let escrow = escrow_utxo(other_policy, 9, 10_000_000)
  let tx = buy_resale_tx(datum, event_with(OnSale), event_date - 1)
    |> with_input(escrow)
    |> with_input(wallet_ticket_utxo(500, other_policy, 9))
    |> with_event_ref(
        EventDatum { ..cancelled_event(), event_policy: other_policy },
      )
  run_buy_resale(datum, tx) && escrow_refund_ok(escrow, tx)
}

/// The same with ticket 9 of the **same** event E, cancelled: the refund of
/// ticket 9 passes, the resale of ticket 24 does not (event not `OnSale`).
test buy_resale_and_refund_of_another_ticket_same_event() {
  let datum = listed_by_seller()
  let escrow = escrow_utxo(event_policy, 9, 10_000_000)
  let tx = buy_resale_tx(datum, cancelled_event(), event_date - 1)
    |> with_input(escrow)
    |> with_input(wallet_ticket_utxo(500, event_policy, 9))
  !run_buy_resale(datum, tx) && escrow_refund_ok(escrow, tx)
}

// ------------------------------------------------------------------ vectors
// Asserted against the resale_fees vectors of spec/vectors/formulas.json
// (pending since L2.5): `[organizer, platform]`, both on `original_price`.

fn resale_fees_of(
  original_price: Int,
  resale_fee: Int,
  resale_fee_bp: Int,
) -> (Int, Int) {
  resale_fees(
    TicketDatum { ..listed_by_seller(), original_price, resale_fee },
    PlatformConfig { ..sample_config(), resale_fee_bp },
  )
}

test vector_resale_fees_on_the_original_price() {
  resale_fees_of(10_000_000, 500, 100) == (500_000, 100_000)
}

test vector_resale_fees_round_down() {
  resale_fees_of(2_000_001, 333, 7) == (66_600, 1_400)
}

test vector_resale_fees_zero() {
  resale_fees_of(10_000_000, 0, 0) == (0, 0)
}

test vector_resale_fees_full_percentage() {
  resale_fees_of(2_000_000, 10_000, 0) == (2_000_000, 0)
}

test vector_resale_fees_round_to_zero() {
  resale_fees_of(9_999, 1, 1) == (0, 0)
}

/// The listed (resale) price never enters the formula [D-4].
test vector_resale_fees_ignore_the_listed_price() {
  let config = sample_config()
  resale_fees(TicketDatum { ..listed_by_seller(), listed: Some(1) }, config) == resale_fees(
    TicketDatum { ..listed_by_seller(), listed: Some(12_000_000) },
    config,
  )
}
