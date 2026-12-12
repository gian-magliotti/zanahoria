//// Ticket branches of the event policy `E` (spec/carrot.md §7.1):
//// `MintTicket`, `RedeemVoucher` and `BurnTicket`.
////
//// These branches only shape `mint(E)`. The conditions behind each one live in
//// the spending validators that the shape forces into the transaction:
//// `lot.Buy` (number, vouchers, outputs), `tickets.Redeem` (staff, owner) and
//// `ticket_reference.BurnReference` (custody of the 100).

use aiken/collection/dict
use aiken/collection/list
use aiken/fuzz
use cardano/address.{from_script}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{Input, NoDatum, Output, OutputReference, Transaction}
use carrot/cip68.{
  lot_token_name, number_of, reference_number_of, reference_token_name,
  user_token_name, voucher_token_name,
}

/// `MintTicket`: exactly one input holds `E.LOT` (so `lot.Buy` runs) and
/// `mint(E)` is exactly `{222(n): 1, 100(n): 1}` plus, optionally,
/// `{VOUCHER: v}` with `v ≥ 1`, for a single `n`. `v = 0` is the absence of the
/// voucher entry (a value never holds zero quantities).
///
/// The pattern relies on the ascending order of a ledger value's asset names:
/// `000643b0…` (100) < `000de140…` (222) < `"VOUCHER"`.
pub fn validate_mint_ticket(policy_id: PolicyId, tx: Transaction) -> Bool {
  and {
    list.count(
      tx.inputs,
      fn(input) {
        assets.quantity_of(input.output.value, policy_id, lot_token_name) > 0
      },
    ) == 1,
    when dict.to_pairs(assets.tokens(tx.mint, policy_id)) is {
      [Pair(reference, 1), Pair(user, 1)] -> is_pair(user, reference)
      [Pair(reference, 1), Pair(user, 1), Pair(voucher, v)] -> and {
          voucher == voucher_token_name,
          v >= 1,
          is_pair(user, reference),
        }
      _ -> False
    },
  }
}

/// `RedeemVoucher`: `mint(E) = {VOUCHER: −q}` with `q > 0`, nothing else.
pub fn validate_redeem_voucher(policy_id: PolicyId, tx: Transaction) -> Bool {
  when dict.to_pairs(assets.tokens(tx.mint, policy_id)) is {
    [Pair(name, q)] -> name == voucher_token_name && q < 0
    _ -> False
  }
}

/// `BurnTicket`: every `E` quantity is negative; names are only `222(n)`,
/// `100(n)` and `VOUCHER`; every `222(n)` is `−1` and is paired with `100(n)`
/// at `−1`, and vice versa (EC-L2-03: an unpaired 222 burn would leave its
/// 100 locked at `ticket_reference` forever).
pub fn validate_burn_ticket(policy_id: PolicyId, tx: Transaction) -> Bool {
  let tokens = assets.tokens(tx.mint, policy_id)
  list.all(
    dict.to_pairs(tokens),
    fn(Pair(name, q)) {
      if name == voucher_token_name {
        q < 0
      } else if q == -1 {
        when number_of(name) is {
          Some(n) -> dict.get(tokens, reference_token_name(n)) == Some(-1)
          None ->
            when reference_number_of(name) is {
              Some(n) -> dict.get(tokens, user_token_name(n)) == Some(-1)
              None -> False
            }
        }
      } else {
        False
      }
    },
  )
}

/// `user` is a 222 name and `reference` the 100 name of the same number.
fn is_pair(user: AssetName, reference: AssetName) -> Bool {
  when number_of(user) is {
    Some(n) -> reference == reference_token_name(n)
    None -> False
  }
}

// ------------------------------------------------------------------- tests

const policy: PolicyId =
  #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0"

const other_policy: PolicyId =
  #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

const lot_hash = #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"

fn input(index: Int, value: Assets) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
      output_index: index,
    },
    output: Output {
      address: from_script(lot_hash),
      value,
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn lot_input(index: Int) -> Input {
  input(
    index,
    assets.from_lovelace(2_000_000)
      |> assets.add(policy, lot_token_name, 1),
  )
}

/// `mint` built from `(policy, name, quantity)` triples.
fn mint_of(entries: List<(PolicyId, AssetName, Int)>) -> Assets {
  list.foldl(
    entries,
    assets.zero,
    fn((p, name, q), acc) { assets.add(acc, p, name, q) },
  )
}

fn tx_with(inputs: List<Input>, entries: List<(PolicyId, AssetName, Int)>) {
  Transaction { ..transaction.placeholder, inputs, mint: mint_of(entries) }
}

fn mint_tx(entries: List<(PolicyId, AssetName, Int)>) -> Transaction {
  tx_with([lot_input(0)], entries)
}

fn burn_tx(entries: List<(PolicyId, AssetName, Int)>) -> Transaction {
  tx_with([], entries)
}

// --- MintTicket ----------------------------------------------------------

test mint_ticket_with_vouchers() {
  validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, voucher_token_name, 3),
      ],
    ),
  )
}

test mint_ticket_without_vouchers() {
  validate_mint_ticket(
    policy,
    mint_tx(
      [(policy, user_token_name(1), 1), (policy, reference_token_name(1), 1)],
    ),
  )
}

/// Other policies in the same tx are none of `E`'s business.
test mint_ticket_ignores_other_policies() {
  validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(7), 1),
        (policy, reference_token_name(7), 1),
        (other_policy, "X", 5),
      ],
    ),
  )
}

test mint_ticket_fails_without_lot_input() {
  !validate_mint_ticket(
    policy,
    tx_with(
      [input(0, assets.from_lovelace(2_000_000))],
      [(policy, user_token_name(24), 1), (policy, reference_token_name(24), 1)],
    ),
  )
}

/// A `LOT` of another policy does not count.
test mint_ticket_fails_with_foreign_lot_input() {
  !validate_mint_ticket(
    policy,
    tx_with(
      [
        input(
          0,
          assets.from_lovelace(2_000_000)
            |> assets.add(other_policy, lot_token_name, 1),
        ),
      ],
      [(policy, user_token_name(24), 1), (policy, reference_token_name(24), 1)],
    ),
  )
}

test mint_ticket_fails_with_two_lot_inputs() {
  !validate_mint_ticket(
    policy,
    tx_with(
      [lot_input(0), lot_input(1)],
      [(policy, user_token_name(24), 1), (policy, reference_token_name(24), 1)],
    ),
  )
}

test mint_ticket_fails_minting_two_tickets() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, user_token_name(25), 1),
        (policy, reference_token_name(25), 1),
      ],
    ),
  )
}

test mint_ticket_fails_with_two_of_a_pair() {
  and {
    !validate_mint_ticket(
      policy,
      mint_tx(
        [
          (policy, user_token_name(24), 2),
          (policy, reference_token_name(24), 1),
        ],
      ),
    ),
    !validate_mint_ticket(
      policy,
      mint_tx(
        [
          (policy, user_token_name(24), 1),
          (policy, reference_token_name(24), 2),
        ],
      ),
    ),
  }
}

test mint_ticket_fails_with_mismatched_numbers() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [(policy, user_token_name(24), 1), (policy, reference_token_name(25), 1)],
    ),
  )
}

test mint_ticket_fails_with_half_a_pair() {
  and {
    !validate_mint_ticket(policy, mint_tx([(policy, user_token_name(24), 1)])),
    !validate_mint_ticket(
      policy,
      mint_tx([(policy, reference_token_name(24), 1)]),
    ),
  }
}

test mint_ticket_fails_minting_event() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, cip68.event_token_name, 1),
      ],
    ),
  )
}

test mint_ticket_fails_minting_lot() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, lot_token_name, 1),
      ],
    ),
  )
}

test mint_ticket_fails_with_negative_vouchers() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, voucher_token_name, -1),
      ],
    ),
  )
}

test mint_ticket_fails_with_unknown_name() {
  and {
    !validate_mint_ticket(
      policy,
      mint_tx(
        [
          (policy, user_token_name(24), 1),
          (policy, reference_token_name(24), 1),
          (policy, "FOO", 1),
        ],
      ),
    ),
    // A label-100/222 look-alike with a leading zero ("024").
    !validate_mint_ticket(
      policy,
      mint_tx([(policy, #"000de140303234", 1), (policy, #"000643b0303234", 1)]),
    ),
  }
}

test mint_ticket_fails_with_nothing_minted() {
  !validate_mint_ticket(policy, mint_tx([]))
}

// --- RedeemVoucher -------------------------------------------------------

test redeem_voucher_burns_three() {
  validate_redeem_voucher(policy, burn_tx([(policy, voucher_token_name, -3)]))
}

test redeem_voucher_fails_with_positive_quantity() {
  !validate_redeem_voucher(policy, burn_tx([(policy, voucher_token_name, 3)]))
}

test redeem_voucher_fails_burning_user_token() {
  !validate_redeem_voucher(
    policy,
    burn_tx(
      [(policy, voucher_token_name, -3), (policy, user_token_name(24), -1)],
    ),
  )
}

test redeem_voucher_fails_with_other_token() {
  and {
    !validate_redeem_voucher(
      policy,
      burn_tx([(policy, voucher_token_name, -3), (policy, lot_token_name, -1)]),
    ),
    !validate_redeem_voucher(
      policy,
      burn_tx(
        [
          (policy, voucher_token_name, -3),
          (policy, reference_token_name(24), -1),
        ],
      ),
    ),
  }
}

/// `q = 0` is not representable: `assets.add` drops zero quantities, so the
/// tx mints nothing under `E` (which the ledger would not even run `E` for).
test redeem_voucher_fails_with_zero_or_no_mint() {
  and {
    !validate_redeem_voucher(policy, burn_tx([(policy, voucher_token_name, 0)])),
    !validate_redeem_voucher(policy, burn_tx([])),
    !validate_redeem_voucher(
      policy,
      burn_tx([(other_policy, voucher_token_name, -3)]),
    ),
  }
}

/// A name sorting after `VOUCHER` must not slip past a head-only match.
test redeem_voucher_fails_with_name_after_voucher() {
  and {
    !validate_redeem_voucher(
      policy,
      burn_tx([(policy, voucher_token_name, -3), (policy, "ZZZ", -1)]),
    ),
    !validate_redeem_voucher(
      policy,
      burn_tx([(policy, voucher_token_name, -3), (policy, "ZZZ", 1)]),
    ),
  }
}

// --- BurnTicket ----------------------------------------------------------

test burn_ticket_pair_only() {
  validate_burn_ticket(
    policy,
    burn_tx(
      [
        (policy, user_token_name(24), -1),
        (policy, reference_token_name(24), -1),
      ],
    ),
  )
}

test burn_ticket_pair_and_vouchers() {
  validate_burn_ticket(
    policy,
    burn_tx(
      [
        (policy, user_token_name(24), -1),
        (policy, reference_token_name(24), -1),
        (policy, voucher_token_name, -2),
      ],
    ),
  )
}

/// Burning several tickets at once is fine as long as every one is a pair.
test burn_ticket_two_pairs() {
  validate_burn_ticket(
    policy,
    burn_tx(
      [
        (policy, user_token_name(24), -1),
        (policy, reference_token_name(24), -1),
        (policy, user_token_name(3), -1),
        (policy, reference_token_name(3), -1),
        (policy, voucher_token_name, -4),
      ],
    ),
  )
}

/// EC-L2-03: the 100 would stay locked at `ticket_reference` forever.
test burn_ticket_fails_user_without_reference() {
  !validate_burn_ticket(policy, burn_tx([(policy, user_token_name(24), -1)]))
}

test burn_ticket_fails_reference_without_user() {
  !validate_burn_ticket(
    policy,
    burn_tx([(policy, reference_token_name(24), -1)]),
  )
}

test burn_ticket_fails_with_mismatched_numbers() {
  !validate_burn_ticket(
    policy,
    burn_tx(
      [
        (policy, user_token_name(24), -1),
        (policy, reference_token_name(25), -1),
      ],
    ),
  )
}

test burn_ticket_fails_burning_two_of_a_user_token() {
  and {
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -2),
          (policy, reference_token_name(24), -1),
        ],
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -2),
        ],
      ),
    ),
  }
}

/// EC-L2-04: no positive quantity sneaks in.
test burn_ticket_fails_with_positive_quantity() {
  and {
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -1),
          (policy, voucher_token_name, 1),
        ],
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -1),
          (policy, user_token_name(25), 1),
          (policy, reference_token_name(25), 1),
        ],
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), 1),
          (policy, reference_token_name(24), 1),
        ],
      ),
    ),
  }
}

test burn_ticket_fails_with_other_names() {
  and {
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -1),
          (policy, lot_token_name, -1),
        ],
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -1),
          (policy, cip68.event_token_name, -1),
        ],
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        [
          (policy, user_token_name(24), -1),
          (policy, reference_token_name(24), -1),
          (policy, "FOO", -1),
        ],
      ),
    ),
  }
}

// --- Regression ----------------------------------------------------------

/// `MintTicket` matches `mint(E)` positionally, which relies on the ledger
/// handing scripts asset names in ascending bytewise order (cardano-ledger
/// derives `Ord AssetName` from `ShortByteString`, and `transMultiAsset` keeps
/// the `Map` order). Pins the cases where the 222/100 names are longer than
/// `"VOUCHER"` (7 bytes): a length-first order would put `VOUCHER` first.
test mint_ticket_with_vouchers_long_names() {
  list.all(
    [99, 100, 999, 1_000, 1_000_000, 9_999_999_999_999_999_999_999_999_999],
    fn(n) {
      validate_mint_ticket(
        policy,
        mint_tx(
          [
            (policy, user_token_name(n), 1),
            (policy, reference_token_name(n), 1),
            (policy, voucher_token_name, 1),
          ],
        ),
      )
    },
  )
}

/// A `LOT` held by a reference input does not run `lot.Buy`, so it does not
/// count.
test mint_ticket_fails_with_lot_only_as_reference_input() {
  !validate_mint_ticket(
    policy,
    Transaction {
      ..tx_with(
        [input(0, assets.from_lovelace(2_000_000))],
        [
          (policy, user_token_name(24), 1),
          (policy, reference_token_name(24), 1),
        ],
      ),
      reference_inputs: [lot_input(1)],
    },
  )
}

/// A name that sorts after `VOUCHER` takes the third slot.
test mint_ticket_fails_with_name_after_voucher() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, "ZZZ", 1),
      ],
    ),
  )
}

test mint_ticket_fails_with_vouchers_and_extra_name() {
  !validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(24), 1),
        (policy, reference_token_name(24), 1),
        (policy, voucher_token_name, 2),
        (policy, "ZZZ", 1),
      ],
    ),
  )
}

/// Design note (PR #10): the spec does not require a pair, so burning only
/// vouchers passes. Vouchers at `tickets` only move through that validator.
test burn_ticket_vouchers_only() {
  validate_burn_ticket(policy, burn_tx([(policy, voucher_token_name, -2)]))
}

/// Burning another policy's unpaired 222 is not `E`'s concern.
test burn_ticket_ignores_other_policies() {
  validate_burn_ticket(
    policy,
    burn_tx(
      [
        (policy, user_token_name(24), -1),
        (policy, reference_token_name(24), -1),
        (other_policy, user_token_name(24), -1),
      ],
    ),
  )
}

/// The three branches are mutually exclusive on a well-formed mint.
test branches_are_exclusive() {
  let mint = mint_tx(
    [
      (policy, user_token_name(5), 1),
      (policy, reference_token_name(5), 1),
      (policy, voucher_token_name, 2),
    ],
  )
  let burn = burn_tx(
    [(policy, user_token_name(5), -1), (policy, reference_token_name(5), -1)],
  )
  let redeem = burn_tx([(policy, voucher_token_name, -2)])
  and {
    validate_mint_ticket(policy, mint),
    !validate_redeem_voucher(policy, mint),
    !validate_burn_ticket(policy, mint),
    !validate_mint_ticket(policy, burn),
    !validate_redeem_voucher(policy, burn),
    validate_burn_ticket(policy, burn),
    !validate_mint_ticket(policy, redeem),
    validate_redeem_voucher(policy, redeem),
  }
}

// --- Properties ----------------------------------------------------------

/// Any ticket number and voucher count mint fine.
test prop_mint_ticket_any_number(
  (n, v) via fuzz.both(
    fuzz.int_between(1, 1_000_000_000),
    fuzz.int_between(0, 50),
  ),
) {
  validate_mint_ticket(
    policy,
    mint_tx(
      [
        (policy, user_token_name(n), 1),
        (policy, reference_token_name(n), 1),
        (policy, voucher_token_name, v),
      ],
    ),
  )
}

/// A 222 and a 100 of different numbers never mint.
test prop_mint_ticket_mismatched_numbers(
  (n, m) via fuzz.both(
    fuzz.int_between(1, 1_000_000),
    fuzz.int_between(1, 1_000_000),
  ),
) {
  if n == m {
    True
  } else {
    !validate_mint_ticket(
      policy,
      mint_tx(
        [(policy, user_token_name(n), 1), (policy, reference_token_name(m), 1)],
      ),
    )
  }
}

/// Burning any set of distinct pairs (plus vouchers) passes, and dropping
/// either half of any pair fails (EC-L2-03).
test prop_burn_ticket_pairs(
  (ns, v) via fuzz.both(
    fuzz.set_between(fuzz.int_between(1, 10_000), 1, 6),
    fuzz.int_between(0, 20),
  ),
) {
  let pairs = list.flat_map(
    ns,
    fn(n) {
      [(policy, user_token_name(n), -1), (policy, reference_token_name(n), -1)]
    },
  )
  let vouchers = [(policy, voucher_token_name, -v)]
  expect [first, ..] = ns
  and {
    validate_burn_ticket(policy, burn_tx(list.concat(pairs, vouchers))),
    !validate_burn_ticket(
      policy,
      burn_tx(
        list.filter(pairs, fn((_, name, _)) { name != user_token_name(first) }),
      ),
    ),
    !validate_burn_ticket(
      policy,
      burn_tx(
        list.filter(
          pairs,
          fn((_, name, _)) { name != reference_token_name(first) },
        ),
      ),
    ),
  }
}
