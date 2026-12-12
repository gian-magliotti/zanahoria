//// Custody of the CIP-68 reference NFT (label 100) (spec/carrot.md §7.5): it
//// can only be spent to burn it together with its 222. Implemented by L2.
//// The datum is the CIP-68 metadata, which this validator never reads.

use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{ReferenceAction}

validator ticket_reference {
  spend(
    _datum: Option<Data>,
    _redeemer: ReferenceAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
