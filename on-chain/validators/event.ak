//// The event UTxO (spec/carrot.md §7.2): holds `E."EVENT"` and the
//// `EventDatum`, and moves through `OnSale -> {Cancelled, Distributing}`.

use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{EventAction, EventDatum}

validator event {
  spend(
    _datum: Option<EventDatum>,
    _redeemer: EventAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
