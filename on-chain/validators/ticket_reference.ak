//// Custody of the CIP-68 reference NFT (label 100) (spec/carrot.md §7.5): it
//// can only be spent to burn it together with its 222. Implemented by L2.
//// The datum is the CIP-68 metadata, which this validator never reads.
////
//// No parameters: the policy `P` is taken from the 100 token held by the
//// spent input itself. A UTxO at this address that does not hold exactly one
//// token named `100(n)` (garbage, EC-L2-05) can never be spent.

use aiken/collection/list
use cardano/address
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use carrot/cip68
use carrot/types.{BurnReference, ReferenceAction}

validator ticket_reference {
  spend(
    _datum: Option<Data>,
    redeemer: ReferenceAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    when redeemer is {
      BurnReference -> {
        expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
        // Every token of the input whose name parses as a canonical 100(n),
        // whatever its policy. There must be exactly one, with quantity 1.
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
    }
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------- tests
// spec/carrot.md §7.5, plan L2.3, EC-L2-05.

const policy_p: PolicyId =
  #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const policy_q: PolicyId =
  #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

const own_script: ByteArray =
  #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

const tx_id: ByteArray =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const own_ref: OutputReference =
  OutputReference { transaction_id: tx_id, output_index: 0 }

fn reference_input(value: Assets) -> Input {
  Input {
    output_reference: own_ref,
    output: Output {
      address: address.from_script(own_script),
      value,
      datum: InlineDatum(Void),
      reference_script: None,
    },
  }
}

fn ref_value(policy: PolicyId, n: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(policy, cip68.reference_token_name(n), 1)
}

fn burn(policy: PolicyId, name: AssetName) -> Assets {
  assets.from_asset(policy, name, -1)
}

fn burn_pair(policy: PolicyId, n: Int) -> Assets {
  burn(policy, cip68.reference_token_name(n))
    |> assets.merge(burn(policy, cip68.user_token_name(n)))
}

fn tx_with(input_value: Assets, mint: Assets) -> Transaction {
  Transaction { ..placeholder, inputs: [reference_input(input_value)], mint }
}

fn run(input_value: Assets, mint: Assets) -> Bool {
  ticket_reference.spend(
    Some(as_data(Void)),
    BurnReference,
    own_ref,
    tx_with(input_value, mint),
  )
}

test happy_burns_100_and_222() {
  run(ref_value(policy_p, 24), burn_pair(policy_p, 24))
}

test happy_with_vouchers_burnt_too() {
  run(
    ref_value(policy_p, 24),
    burn_pair(policy_p, 24)
      |> assets.merge(assets.from_asset(policy_p, cip68.voucher_token_name, -2)),
  )
}

test happy_alongside_other_ticket_burns() {
  run(
    ref_value(policy_p, 1),
    burn_pair(policy_p, 1) |> assets.merge(burn_pair(policy_p, 2)),
  )
}

test happy_without_datum() {
  ticket_reference.spend(
    None,
    BurnReference,
    own_ref,
    tx_with(ref_value(policy_p, 24), burn_pair(policy_p, 24)),
  )
}

test no_burn() fail {
  run(ref_value(policy_p, 24), assets.zero)
}

test burns_only_100() fail {
  run(ref_value(policy_p, 24), burn(policy_p, cip68.reference_token_name(24)))
}

test burns_only_222() fail {
  run(ref_value(policy_p, 24), burn(policy_p, cip68.user_token_name(24)))
}

test burns_222_of_other_number() fail {
  run(
    ref_value(policy_p, 24),
    burn(policy_p, cip68.reference_token_name(24))
      |> assets.merge(burn(policy_p, cip68.user_token_name(25))),
  )
}

test burns_222_of_other_policy() fail {
  run(
    ref_value(policy_p, 24),
    burn(policy_p, cip68.reference_token_name(24))
      |> assets.merge(burn(policy_q, cip68.user_token_name(24))),
  )
}

test burns_pair_of_other_policy() fail {
  run(ref_value(policy_p, 24), burn_pair(policy_q, 24))
}

test burns_100_twice() fail {
  run(
    ref_value(policy_p, 24),
    assets.from_asset(policy_p, cip68.reference_token_name(24), -2)
      |> assets.merge(burn(policy_p, cip68.user_token_name(24))),
  )
}

/// The 100 goes to another output (a wallet) instead of being burnt; the 222
/// is burnt.
test moves_100_without_burning() fail {
  let tx = Transaction {
    ..tx_with(
      ref_value(policy_p, 24),
      burn(policy_p, cip68.user_token_name(24)),
    ),
    outputs: [
      Output {
        address: address.from_verification_key(
          #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4",
        ),
        value: ref_value(policy_p, 24),
        datum: NoDatum,
        reference_script: None,
      },
    ],
  }
  ticket_reference.spend(Some(as_data(Void)), BurnReference, own_ref, tx)
}

/// EC-L2-05: garbage UTxO (ADA only) can never be spent.
test garbage_ada_only() fail {
  run(assets.from_lovelace(5_000_000), burn_pair(policy_p, 24))
}

/// EC-L2-05: garbage UTxO holding a 222 (not a 100).
test garbage_with_user_token() fail {
  run(
    assets.from_lovelace(2_000_000)
      |> assets.add(policy_p, cip68.user_token_name(24), 1),
    burn_pair(policy_p, 24),
  )
}

/// EC-L2-05: a token whose name only looks like a 100 (leading zero, "024").
test garbage_non_canonical_100() fail {
  run(
    assets.from_lovelace(2_000_000)
      |> assets.add(policy_p, #"000643b0303234", 1),
    burn(policy_p, #"000643b0303234")
      |> assets.merge(burn(policy_p, #"000de140303234")),
  )
}

test two_100_tokens_same_policy() fail {
  run(
    ref_value(policy_p, 24)
      |> assets.add(policy_p, cip68.reference_token_name(25), 1),
    burn_pair(policy_p, 24) |> assets.merge(burn_pair(policy_p, 25)),
  )
}

test two_100_tokens_different_policies() fail {
  run(
    ref_value(policy_p, 24) |> assets.merge(ref_value(policy_q, 24)),
    burn_pair(policy_p, 24) |> assets.merge(burn_pair(policy_q, 24)),
  )
}

test quantity_2_of_same_100() fail {
  run(
    ref_value(policy_p, 24)
      |> assets.add(policy_p, cip68.reference_token_name(24), 1),
    assets.from_asset(policy_p, cip68.reference_token_name(24), -2)
      |> assets.merge(
          assets.from_asset(policy_p, cip68.user_token_name(24), -2),
        ),
  )
}

/// The spent output reference is not among the tx inputs.
test own_input_missing() fail {
  ticket_reference.spend(
    Some(as_data(Void)),
    BurnReference,
    OutputReference { transaction_id: tx_id, output_index: 1 },
    tx_with(ref_value(policy_p, 24), burn_pair(policy_p, 24)),
  )
}
