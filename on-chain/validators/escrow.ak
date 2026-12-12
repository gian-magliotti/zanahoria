//// Escrow of ticket payments (spec/carrot.md §7.6): one UTxO per sale,
//// released in batches through the withdraw-zero pattern or refunded when the
//// event is cancelled. Implemented by L2.

use cardano/address.{Credential}
use cardano/certificate.{Certificate}
use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{EscrowAction, EscrowDatum}

validator escrow {
  spend(
    _datum: Option<EscrowDatum>,
    _redeemer: EscrowAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"not implemented"
  }

  withdraw(_redeemer: EscrowAction, _credential: Credential, _tx: Transaction) {
    fail @"not implemented"
  }

  /// Only the registration of the escrow's own stake credential is meant to
  /// pass; the redeemer carries no information.
  publish(_redeemer: Data, _certificate: Certificate, _tx: Transaction) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
