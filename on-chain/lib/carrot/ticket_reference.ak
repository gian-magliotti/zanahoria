//// Custody of the CIP-68 reference NFT (label 100) (spec/carrot.md §7.5).
//// `validators/ticket_reference.ak` is a thin wrapper around
//// `validate_burn_reference`, which lives here so that composition tests can
//// run it next to the event policy branches on the same transaction.

use aiken/cbor
use aiken/collection/list
use cardano/assets
use cardano/transaction.{OutputReference, Transaction}
use carrot/cip68
use carrot/types.{BurnReference, Cip68Datum}

/// `BurnReference`: the spent input holds exactly one token named `100(n)`
/// (whatever its policy `P`), with quantity 1, and the tx burns `P.100(n)`
/// and `P.222(n)` at `−1` each. Garbage at the address (no canonical 100, or
/// more than one) can never be spent (EC-L2-05).
pub fn validate_burn_reference(
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
  expect [(policy, n, quantity)] = own_input.output.value
    |> assets.flatten
    |> list.filter_map(
        fn(asset) {
          let (policy, name, quantity) = asset
          when cip68.reference_number_of(name) is {
            Some(n) -> Some((policy, n, quantity))
            None -> None
          }
        },
      )
  and {
    quantity == 1,
    assets.quantity_of(tx.mint, policy, cip68.reference_token_name(n)) == -1,
    assets.quantity_of(tx.mint, policy, cip68.user_token_name(n)) == -1,
  }
}

// ------------------------------------------------------------------ vectors
// Asserted against spec/vectors/ticket-reference.json.

test vector_reference_action_burn_reference() {
  cbor.serialise(BurnReference) == #"d87980"
}

test vector_cip68_datum_ticket_24() {
  let datum = Cip68Datum {
    metadata: [Pair("name", as_data("Ticket #24"))],
    version: 1,
    extra: as_data(Void),
  }
  cbor.serialise(datum) == #"d8799fa1446e616d654a5469636b65742023323401d87980ff"
}
