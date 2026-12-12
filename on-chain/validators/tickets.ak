//// Tickets contract (spec/carrot.md §7.4): custody of the CIP-68 222 token and
//// its vouchers, owned through `TicketDatum.owner`. Implemented by L2.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{TicketAction, TicketDatum}

validator tickets(settings_policy: PolicyId, settings_name: AssetName) {
  spend(
    _datum: Option<TicketDatum>,
    _redeemer: TicketAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
