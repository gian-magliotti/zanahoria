//// Rules of the lot validator (spec/carrot.md §7.3). Each lot UTxO holds one
//// `E."LOT"` and a range of ticket numbers with its own counter, so up to K
//// purchases fit in one block.

use aiken/collection/list
use cardano/assets
use cardano/transaction.{Output, OutputReference, Transaction}
use carrot/cip68.{lot_token_name}
use carrot/fixtures/base.{
  event_date, event_policy, mock_ref, other_policy, stranger, with_validity,
}
use carrot/fixtures/event.{
  close_lots_tx, lot_input, lot_output, new_event, one_hour,
}
use carrot/types.{Cancelled, EventDatum, LotDatum}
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
