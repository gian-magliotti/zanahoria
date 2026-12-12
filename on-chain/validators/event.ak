//// The event UTxO (spec/carrot.md §7.2): holds `E."EVENT"` and the
//// `EventDatum`, and moves through `OnSale -> {Cancelled, Distributing}`.
//// The rules live in lib/carrot/event.ak.

use cardano/transaction.{OutputReference, Transaction}
use carrot/event as rules
use carrot/fixtures/base
use carrot/fixtures/event as fixtures
use carrot/types.{Cancel, Cancelled, EventAction, EventDatum}

validator event {
  spend(
    datum: Option<EventDatum>,
    redeemer: EventAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(event_datum) = datum
    rules.validate_event(event_datum, redeemer, own_ref, tx)
  }

  else(_) {
    fail
  }
}

// --- Wiring --------------------------------------------------------------------

test cancel_through_the_validator() {
  let old = fixtures.new_event(25, 10, [])
  event.spend(
    Some(old),
    Cancel,
    base.mock_ref(10),
    fixtures.event_spend_tx(old, EventDatum { ..old, status: Cancelled }),
  )
}

test spend_without_datum_fails() fail {
  let old = fixtures.new_event(25, 10, [])
  event.spend(
    None,
    Cancel,
    base.mock_ref(10),
    fixtures.event_spend_tx(old, EventDatum { ..old, status: Cancelled }),
  )
}
