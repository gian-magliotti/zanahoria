//// Shared validation helpers for the Carrot validators (spec/carrot.md §7.0).
//// L1 owns this module; L2 uses it from the tickets and escrow validators.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval.{Finite, Interval, IntervalBound}
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, Transaction, ValidityRange,
}
use carrot/cip68.{event_token_name, lot_token_name}
use carrot/fixtures/base.{
  buyer, event_date, event_policy, event_script, key_output, long_pkh,
  lot_script, mock_input, mock_tx, organizer, other_policy, platform_pkh,
  script_output, short_pkh, staff_a, stranger, with_event_ref,
  with_reference_input, with_signer, with_validity,
}
use carrot/fixtures/event.{new_event}
use carrot/types.{EventDatum, LotDatum}
use contracts_library/authorization

/// Basis points denominator: 10_000 = 100%.
pub const bp: Int = 10_000

/// Maximum staff members per event.
pub const max_staff: Int = 10

/// Maximum sale lots per event (bounds the size of `CreateEvent`).
pub const max_lots: Int = 20

/// Minimum ticket price in lovelace, so every payment covers the escrow
/// UTxO's min-ADA.
pub const min_ticket_price: Int = 2_000_000

/// Length in bytes of a verification key hash (blake2b-224).
pub const pkh_length: Int = 28

/// Maximum voucher codes per event (`EventDatum.vouchers`, L2.12).
pub const max_voucher_codes: Int = 10

/// `valid_vouchers(vouchers, per_ticket)` (§7.1, §7.2, L2.12): at most 10
/// codes of 1 to 16 bytes each (repeats allowed, they weigh the round), and
/// the list is empty if and only if `per_ticket == 0`; `per_ticket ≥ 0`.
pub fn valid_vouchers(vouchers: List<ByteArray>, per_ticket: Int) -> Bool {
  and {
    per_ticket >= 0,
    if per_ticket == 0 {
      vouchers == []
    } else {
      vouchers != []
    },
    list.length(vouchers) <= max_voucher_codes,
    list.all(vouchers, cip68.is_voucher_code),
  }
}

/// The vouchers ticket `n ≥ 1` receives (§7.3, L2.12): for `i` in
/// `0..per_ticket-1`, one `voucher_token_name(vouchers[((n-1)·per_ticket + i)
/// mod len])` of `policy`, repeats summed. Computed per code instead of per
/// voucher, so the cost depends on `len ≤ 10` and not on `per_ticket`: the
/// window of `per_ticket` consecutive indices starting at
/// `s = (n-1)·per_ticket mod len` covers every index `full = per_ticket / len`
/// times, plus once more the `rest = per_ticket mod len` indices that follow
/// `s` cyclically. Empty when `vouchers == []` (then `per_ticket == 0`).
pub fn ticket_vouchers(
  policy: PolicyId,
  vouchers: List<ByteArray>,
  per_ticket: Int,
  n: Int,
) -> Assets {
  let len = list.length(vouchers)
  if len == 0 {
    assets.zero
  } else {
    let full = per_ticket / len
    let rest = per_ticket % len
    let start = ( n - 1 ) * per_ticket % len
    list.indexed_foldr(
      vouchers,
      assets.zero,
      fn(j, code, acc) {
        let extra = if ( j - start + len ) % len < rest {
          1
        } else {
          0
        }
        assets.add(acc, policy, cip68.voucher_token_name(code), full + extra)
      },
    )
  }
}

/// `is_pkh(key)`: `key` has the length of a verification key hash. Datums
/// store keys as plain bytes, and a key of another length can never sign, so
/// every key a validator stores is checked with this.
pub fn is_pkh(key: ByteArray) -> Bool {
  bytearray.length(key) == pkh_length
}

/// `signed_by(pkh)`: the key signed the transaction. Goes through
/// contracts-library authorization, so a future script credential (multisig,
/// DAO) can authorize the same rule without changing the validators.
pub fn signed_by(tx: Transaction, pkh: VerificationKeyHash) -> Bool {
  authorization.is_authorized(
    VerificationKey(pkh),
    tx.extra_signatories,
    tx.withdrawals,
  )
}

/// `paid_to(pkh)`: lovelace of every output whose payment credential is the
/// key `pkh`, whatever its stake credential [D-12]. Outputs locked by a script
/// whose hash happens to equal `pkh` do not count.
pub fn paid_to(outputs: List<Output>, pkh: VerificationKeyHash) -> Int {
  list.foldl(
    outputs,
    0,
    fn(output, total) {
      if output.address.payment_credential == VerificationKey(pkh) {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  )
}

/// Aggregated payments [X-6]: requirements to the same key are added up first,
/// then each key must receive at least its total. A total of 0 needs no
/// output, so tiny or zero fees never force an output below the min-UTxO.
pub fn payments_ok(
  outputs: List<Output>,
  required: Pairs<VerificationKeyHash, Int>,
) -> Bool {
  required
    |> aggregate
    |> list.all(
        fn(requirement) {
          let Pair(pkh, amount) = requirement
          paid_to(outputs, pkh) >= amount
        },
      )
}

fn aggregate(
  required: Pairs<VerificationKeyHash, Int>,
) -> Pairs<VerificationKeyHash, Int> {
  list.foldl(
    required,
    [],
    fn(requirement, totals) {
      let Pair(pkh, amount) = requirement
      add_to(totals, pkh, amount)
    },
  )
}

fn add_to(
  totals: Pairs<VerificationKeyHash, Int>,
  pkh: VerificationKeyHash,
  amount: Int,
) -> Pairs<VerificationKeyHash, Int> {
  when totals is {
    [] -> [Pair(pkh, amount)]
    [Pair(key, total), ..rest] ->
      if key == pkh {
        [Pair(key, total + amount), ..rest]
      } else {
        [Pair(key, total), ..add_to(rest, pkh, amount)]
      }
  }
}

/// `before(t)`: the validity range has a finite upper bound and lies entirely
/// before `t` (every instant of the range is `< t`).
pub fn before(range: ValidityRange, t: Int) -> Bool {
  when range.upper_bound.bound_type is {
    Finite(_) -> interval.is_entirely_before(range, t)
    _ -> False
  }
}

/// `after(t)`: the validity range has a finite lower bound and lies entirely
/// at or after `t` (every instant of the range is `>= t`).
pub fn after(range: ValidityRange, t: Int) -> Bool {
  when range.lower_bound.bound_type is {
    Finite(_) -> interval.is_entirely_after(range, t - 1)
    _ -> False
  }
}

/// Canonical address of a script: payment credential `Script(hash)` and no
/// stake credential. Every output a Carrot validator creates must use it.
pub fn canonical_address(script: ScriptHash) -> Address {
  address.from_script(script)
}

/// Number of inputs whose payment credential is the script `script`, whatever
/// their stake credential.
pub fn count_inputs_at(inputs: List<Input>, script: ScriptHash) -> Int {
  list.count(
    inputs,
    fn(input) { input.output.address.payment_credential == Script(script) },
  )
}

/// `event_ref(E)`: the `EventDatum` of the reference input that holds
/// `E."EVENT"`. Authentic by construction: the NFT is unique and never leaves
/// the event script. Fails when there is no such reference input or its
/// inline datum is not an `EventDatum`.
pub fn event_ref(tx: Transaction, event_policy: PolicyId) -> EventDatum {
  expect Some(event_input) = list.find(
    tx.reference_inputs,
    fn(input) {
      assets.quantity_of(
        input.output.value,
        event_policy,
        cip68.event_token_name,
      ) == 1
    },
  )
  expect InlineDatum(raw_datum) = event_input.output.datum
  expect datum: EventDatum = raw_datum
  datum
}

/// Continuation of a spent script UTxO `own` (§7.0): the only output that
/// holds `policy.name`, at the same address, with an inline datum, the same
/// reference script, the same non-ADA value and no less lovelace. Fails
/// otherwise; returns the continuation so the caller can check its datum.
pub fn continuing_output(
  outputs: List<Output>,
  own: Output,
  policy: PolicyId,
  name: AssetName,
) -> Output {
  expect [continuation] = list.filter(
    outputs,
    fn(output) { assets.quantity_of(output.value, policy, name) > 0 },
  )
  expect continuation.address == own.address
  expect InlineDatum(_) = continuation.datum
  expect continuation.reference_script == own.reference_script
  expect
    assets.without_lovelace(continuation.value) == assets.without_lovelace(
      own.value,
    )
  expect assets.lovelace_of(continuation.value) >= assets.lovelace_of(own.value)
  continuation
}

// --- is_pkh ------------------------------------------------------------------

test is_pkh_with_28_bytes() {
  is_pkh(organizer)
}

test is_pkh_with_27_bytes() {
  !is_pkh(short_pkh)
}

test is_pkh_with_29_bytes() {
  !is_pkh(long_pkh)
}

test is_pkh_empty() {
  !is_pkh("")
}

// --- signed_by ---------------------------------------------------------------

test signed_by_with_the_signature() {
  signed_by(mock_tx() |> with_signer(organizer), organizer)
}

test signed_by_without_signatures() {
  !signed_by(mock_tx(), organizer)
}

test signed_by_with_another_signature() {
  !signed_by(mock_tx() |> with_signer(stranger), organizer)
}

// --- paid_to -----------------------------------------------------------------

fn staked_output(pkh, stake, lovelace) -> Output {
  Output {
    address: Address {
      payment_credential: VerificationKey(pkh),
      stake_credential: Some(Inline(VerificationKey(stake))),
    },
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn script_locked_output(hash, lovelace) -> Output {
  Output {
    address: address.from_script(hash),
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

test paid_to_adds_outputs_whatever_their_stake_part() {
  let outputs = [
    key_output(organizer, 3_000_000),
    staked_output(organizer, buyer, 2_000_000),
    key_output(buyer, 9_000_000),
  ]
  paid_to(outputs, organizer) == 5_000_000
}

test paid_to_ignores_a_script_with_the_same_hash() {
  let outputs = [
    script_locked_output(organizer, 4_000_000),
    key_output(organizer, 1),
  ]
  paid_to(outputs, organizer) == 1
}

test paid_to_without_outputs_is_zero() {
  paid_to([], organizer) == 0
}

// --- payments_ok -------------------------------------------------------------

test payments_ok_aggregates_requirements_per_key() {
  let outputs = [
    key_output(organizer, 3_000_000),
    key_output(platform_pkh, 500_000),
  ]
  payments_ok(
    outputs,
    [
      Pair(organizer, 1_000_000), Pair(platform_pkh, 500_000),
      Pair(organizer, 2_000_000),
    ],
  )
}

test payments_ok_fails_when_the_aggregate_is_not_covered() {
  let outputs = [
    key_output(organizer, 2_999_999),
    key_output(platform_pkh, 500_000),
  ]
  !payments_ok(
    outputs,
    [
      Pair(organizer, 1_000_000), Pair(platform_pkh, 500_000),
      Pair(organizer, 2_000_000),
    ],
  )
}

test payments_ok_one_output_does_not_pay_two_keys() {
  let outputs = [key_output(organizer, 5_000_000)]
  !payments_ok(outputs, [Pair(organizer, 1_000_000), Pair(staff_a, 1_000_000)])
}

test payments_ok_zero_requires_no_output() {
  payments_ok([], [Pair(organizer, 0), Pair(platform_pkh, 0)])
}

test payments_ok_without_requirements() {
  payments_ok([], [])
}

// --- before / after ----------------------------------------------------------

fn range(lower: Option<Int>, upper: Option<Int>) -> ValidityRange {
  let tx = mock_tx() |> with_validity(lower, upper)
  tx.validity_range
}

fn closed(lower: Int, upper: Int) -> ValidityRange {
  interval.between(lower, upper)
}

test before_upper_bound_exactly_t() {
  before(range(Some(event_date - 10), Some(event_date)), event_date)
}

test before_upper_bound_t_plus_one() {
  !before(range(Some(event_date - 10), Some(event_date + 1)), event_date)
}

test before_upper_bound_t_minus_one() {
  before(range(None, Some(event_date - 1)), event_date)
}

test before_inclusive_upper_bound_t_minus_one() {
  before(closed(event_date - 10, event_date - 1), event_date)
}

test before_inclusive_upper_bound_t() {
  !before(closed(event_date - 10, event_date), event_date)
}

test before_infinite_upper_bound() {
  !before(range(Some(event_date - 10), None), event_date)
}

test after_lower_bound_exactly_t() {
  after(range(Some(event_date), Some(event_date + 10)), event_date)
}

test after_lower_bound_t_minus_one() {
  !after(range(Some(event_date - 1), Some(event_date + 10)), event_date)
}

test after_lower_bound_t_plus_one() {
  after(range(Some(event_date + 1), None), event_date)
}

test after_exclusive_lower_bound_t_minus_one() {
  let exclusive = Interval {
    lower_bound: IntervalBound {
      bound_type: Finite(event_date - 1),
      is_inclusive: False,
    },
    upper_bound: IntervalBound {
      bound_type: Finite(event_date + 10),
      is_inclusive: False,
    },
  }
  after(exclusive, event_date)
}

test after_infinite_lower_bound() {
  !after(range(None, Some(event_date + 10)), event_date)
}

// --- canonical_address / count_inputs_at --------------------------------------

test canonical_address_has_no_stake_credential() {
  canonical_address(lot_script) == Address {
    payment_credential: Script(lot_script),
    stake_credential: None,
  }
}

test count_inputs_at_counts_the_script_whatever_the_stake_part() {
  let staked_lot = Output {
    ..script_locked_output(lot_script, 2_000_000),
    address: Address {
      payment_credential: Script(lot_script),
      stake_credential: Some(Inline(VerificationKey(buyer))),
    },
  }
  let inputs = [
    mock_input(0, script_locked_output(lot_script, 2_000_000)),
    mock_input(1, staked_lot),
    mock_input(2, key_output(lot_script, 2_000_000)),
    mock_input(3, key_output(buyer, 2_000_000)),
  ]
  count_inputs_at(inputs, lot_script) == 2
}

test count_inputs_at_without_inputs() {
  count_inputs_at([], lot_script) == 0
}

// --- event_ref ---------------------------------------------------------------

fn sample_event() -> EventDatum {
  new_event(25, 10, [])
}

test event_ref_finds_the_event_datum() {
  let tx = mock_tx() |> with_event_ref(sample_event())
  event_ref(tx, event_policy) == sample_event()
}

test event_ref_without_the_reference_input_fails() fail {
  event_ref(mock_tx(), event_policy).max_tickets > 0
}

test event_ref_of_another_event_fails() fail {
  let other = EventDatum { ..sample_event(), event_policy: other_policy }
  let tx = mock_tx() |> with_event_ref(other)
  event_ref(tx, event_policy).max_tickets > 0
}

test event_ref_with_an_undecodable_datum_fails() fail {
  let fake = script_output(
    event_script,
    assets.from_asset(event_policy, event_token_name, 1),
    LotDatum { event_policy, first: 1, last: 3, sold: 0 },
  )
  let tx = mock_tx() |> with_reference_input(mock_input(7, fake))
  event_ref(tx, event_policy).max_tickets > 0
}

test event_ref_ignores_a_utxo_without_the_event_nft() fail {
  // Another token of the same policy (here a LOT) with an event-shaped datum
  // is not the event.
  let fake = script_output(
    event_script,
    assets.from_asset(event_policy, lot_token_name, 1),
    sample_event(),
  )
  let tx = mock_tx() |> with_reference_input(mock_input(7, fake))
  event_ref(tx, event_policy).max_tickets > 0
}
