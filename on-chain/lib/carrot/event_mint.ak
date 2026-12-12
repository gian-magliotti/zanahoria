//// Event-level branches of the per-event minting policy `E`
//// (spec/carrot.md §7.1): `CreateEvent` and `BurnLot`, plus the reference
//// implementation of `lot_ranges` (§8).

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/fuzz
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction,
}
use carrot/cip68.{event_token_name, lot_token_name}
use carrot/fixtures/base.{
  event_date, event_policy, event_script, long_pkh, lot_script, mock_tx,
  other_policy, platform_pkh, short_pkh, signed_only_by, stranger, with_validity,
}
use carrot/fixtures/event.{
  create_event_tx, event_output, lot_output, new_event, one_hour, seed,
  staff_list,
} as fixtures
use carrot/types.{
  Cancelled, Currency, EventDatum, LotDatum, OnSale, Percentage, StaffMember,
}
use carrot/utils

/// `lot_ranges(max, K)` (§8): `base = max / K`, `extra = max % K`; lot `i`
/// (0-based) has `base + 1` tickets when `i < extra`, else `base`; the first
/// lot starts at 1. Returns `(first, last)` per lot, in order.
pub fn lot_ranges(max_tickets: Int, lot_count: Int) -> List<(Int, Int)> {
  let base = max_tickets / lot_count
  let extra = max_tickets % lot_count
  do_lot_ranges(0, lot_count, base, extra, 1)
}

fn do_lot_ranges(
  i: Int,
  lot_count: Int,
  base: Int,
  extra: Int,
  first: Int,
) -> List<(Int, Int)> {
  if i >= lot_count {
    []
  } else {
    let size = if i < extra {
      base + 1
    } else {
      base
    }
    [
      (first, first + size - 1),
      ..do_lot_ranges(i + 1, lot_count, base, extra, first + size)
    ]
  }
}

/// `CreateEvent` (§7.1): spends the seed, mints exactly `EVENT: 1` and
/// `LOT: K`, creates the event UTxO and K lot UTxOs whose ranges, in output
/// order, partition `1..max_tickets`.
pub fn validate_create_event(
  seed: OutputReference,
  event_script: ScriptHash,
  lot_script: ScriptHash,
  policy: PolicyId,
  tx: Transaction,
) -> Bool {
  expect list.any(tx.inputs, fn(input) { input.output_reference == seed })
  expect [event_output] = list.filter(
    tx.outputs,
    fn(output) { holds(output, policy, event_token_name) },
  )
  expect InlineDatum(raw_datum) = event_output.datum
  expect datum: EventDatum = raw_datum
  let lot_count = datum.lot_count
  and {
    dict.to_pairs(assets.tokens(tx.mint, policy)) == [
      Pair(event_token_name, 1), Pair(lot_token_name, lot_count),
    ],
    event_output.address == utils.canonical_address(event_script),
    dict.to_pairs(assets.tokens(event_output.value, policy)) == [
      Pair(event_token_name, 1),
    ],
    valid_new_event(datum, policy),
    utils.signed_by(tx, datum.organizer),
    utils.before(tx.validity_range, datum.event_date),
    valid_lots(
      list.filter(
        tx.outputs,
        fn(output) { holds(output, policy, lot_token_name) },
      ),
      policy,
      lot_script,
      lot_count,
      datum.max_tickets,
    ),
  }
}

/// `BurnLot` (§7.1): every `E` quantity in the mint is negative and named
/// `LOT`. Which lots may close is decided by `lot.CloseLot`.
pub fn validate_burn_lot(policy: PolicyId, tx: Transaction) -> Bool {
  let burned = dict.to_pairs(assets.tokens(tx.mint, policy))
  burned != [] && list.all(
    burned,
    fn(token) {
      let Pair(name, quantity) = token
      name == lot_token_name && quantity < 0
    },
  )
}

fn holds(output: Output, policy: PolicyId, name: ByteArray) -> Bool {
  assets.quantity_of(output.value, policy, name) != 0
}

fn valid_new_event(datum: EventDatum, policy: PolicyId) -> Bool {
  and {
    datum.event_policy == policy,
    utils.is_pkh(datum.organizer),
    datum.status == OnSale,
    datum.currency == Currency { policy: "", name: "" },
    datum.ticket_price >= utils.min_ticket_price,
    datum.max_tickets >= 1,
    datum.lot_count >= 1,
    datum.lot_count <= datum.max_tickets,
    datum.lot_count <= utils.max_lots,
    utils.valid_vouchers(datum.vouchers, datum.vouchers_per_ticket),
    datum.resale_fee >= 0,
    datum.resale_fee <= utils.bp,
    datum.max_resale_surcharge >= 0,
    valid_staff(datum),
    datum.event_date <= datum.distribution_date,
  }
}

fn valid_staff(datum: EventDatum) -> Bool {
  let staff = datum.staff
  let pkhs = list.map(staff, fn(member) { member.pkh })
  let total = list.foldl(
    staff,
    0,
    fn(member, sum) {
      let Percentage { bp } = member.payment
      sum + bp
    },
  )
  and {
    list.length(staff) <= utils.max_staff,
    list.length(list.unique(pkhs)) == list.length(pkhs),
    list.all(
      staff,
      fn(member) {
        let Percentage { bp } = member.payment
        member.active && bp >= 0 && utils.is_pkh(member.pkh)
      },
    ),
    total <= utils.bp,
  }
}

/// The lot outputs, in output order: exactly `lot_count` of them, each at the
/// canonical lot address with one `LOT` and no other `E` token, holding a
/// fresh `LotDatum` whose range starts right after the previous one; the last
/// range ends at `max_tickets`.
fn valid_lots(
  lots: List<Output>,
  policy: PolicyId,
  lot_script: ScriptHash,
  lot_count: Int,
  max_tickets: Int,
) -> Bool {
  list.length(lots) == lot_count && valid_ranges(
    lots,
    policy,
    utils.canonical_address(lot_script),
    1,
    max_tickets,
  )
}

fn valid_ranges(
  lots: List<Output>,
  policy: PolicyId,
  lot_address,
  expected_first: Int,
  max_tickets: Int,
) -> Bool {
  when lots is {
    [] -> expected_first == max_tickets + 1
    [lot, ..rest] -> {
      expect InlineDatum(raw_datum) = lot.datum
      expect datum: LotDatum = raw_datum
      and {
        lot.address == lot_address,
        dict.to_pairs(assets.tokens(lot.value, policy)) == [
          Pair(lot_token_name, 1),
        ],
        datum.event_policy == policy,
        datum.sold == 0,
        datum.first == expected_first,
        datum.first <= datum.last,
        valid_ranges(rest, policy, lot_address, datum.last + 1, max_tickets),
      }
    }
  }
}

fn run(tx: Transaction) -> Bool {
  validate_create_event(seed, event_script, lot_script, event_policy, tx)
}

/// A valid transaction for an event of `max` tickets in `k` lots.
fn valid_tx(max: Int, k: Int, staff: List<StaffMember>) -> Transaction {
  create_event_tx(new_event(max, k, staff), lot_ranges(max, k))
}

fn default_tx() -> Transaction {
  valid_tx(25, 10, staff_list(2, 1_500))
}

/// The default transaction with the event datum replaced.
fn with_datum(datum: EventDatum) -> Transaction {
  create_event_tx(datum, lot_ranges(datum.max_tickets, datum.lot_count))
}

fn default_event() -> EventDatum {
  new_event(25, 10, staff_list(2, 1_500))
}

fn replace_output(tx: Transaction, index: Int, output: Output) -> Transaction {
  Transaction {
    ..tx,
    outputs: list.indexed_map(
      tx.outputs,
      fn(i, current) {
        if i == index {
          output
        } else {
          current
        }
      },
    ),
  }
}

// --- Happy paths ---------------------------------------------------------------

test create_event_25_tickets_in_10_lots() {
  run(default_tx())
}

test create_event_single_lot() {
  run(valid_tx(7, 1, staff_list(1, 500)))
}

test create_event_one_ticket_per_lot() {
  run(valid_tx(3, 3, []))
}

test create_event_without_staff() {
  run(valid_tx(25, 10, []))
}

test create_event_ten_staff_summing_100_percent() {
  run(valid_tx(25, 10, staff_list(10, 1_000)))
}

test create_event_price_exactly_2_ada() {
  run(with_datum(EventDatum { ..default_event(), ticket_price: 2_000_000 }))
}

test create_event_organizer_in_staff_and_zero_percent() {
  let staff = [
    StaffMember {
      pkh: base.organizer,
      payment: Percentage { bp: 0 },
      active: True,
    },
    ..staff_list(2, 1_500)
  ]
  run(valid_tx(25, 10, staff))
}

test create_event_event_date_equals_distribution_date() {
  run(
    with_datum(EventDatum { ..default_event(), distribution_date: event_date }),
  )
}

test create_event_validity_ends_exactly_at_event_date() {
  run(
    default_tx() |> with_validity(Some(event_date - one_hour), Some(event_date)),
  )
}

/// The largest event the policy accepts (K = 20, 10 staff): its execution
/// units are the CreateEvent figure reported in the PR.
test create_event_20_lots_10_staff() {
  run(valid_tx(10_000, 20, staff_list(10, 1_000)))
}

// --- Seed and mint ---------------------------------------------------------------

test create_event_without_the_seed_fails() fail {
  run(Transaction { ..default_tx(), inputs: [] })
}

test create_event_minting_another_name_fails() fail {
  let tx = default_tx()
  run(
    Transaction { ..tx, mint: tx.mint |> assets.add(event_policy, "EXTRA", 1) },
  )
}

test create_event_minting_two_event_nfts_fails() fail {
  let tx = default_tx()
  run(
    Transaction {
      ..tx,
      mint: tx.mint |> assets.add(event_policy, event_token_name, 1),
    },
  )
}

test create_event_minting_more_lot_tokens_than_lots_fails() fail {
  let tx = default_tx()
  run(
    Transaction {
      ..tx,
      mint: tx.mint |> assets.add(event_policy, lot_token_name, 1),
    },
  )
}

// --- Event output ------------------------------------------------------------------

test create_event_event_at_another_script_fails() fail {
  let moved = Output {
    ..event_output(default_event()),
    address: address.from_script(lot_script),
  }
  run(replace_output(default_tx(), 0, moved))
}

test create_event_event_with_stake_credential_fails() fail {
  let staked = Output {
    ..event_output(default_event()),
    address: Address {
      payment_credential: Script(event_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  run(replace_output(default_tx(), 0, staked))
}

test create_event_event_output_holding_a_lot_fails() fail {
  let tx = default_tx()
  let event_with_lot = Output {
    ..event_output(default_event()),
    value: event_output(default_event()).value
      |> assets.add(event_policy, lot_token_name, 1),
  }
  run(
    Transaction {
      ..replace_output(tx, 0, event_with_lot),
      mint: tx.mint |> assets.add(event_policy, lot_token_name, 1),
    },
  )
}

test create_event_event_datum_not_inline_fails() fail {
  let no_datum = Output { ..event_output(default_event()), datum: NoDatum }
  run(replace_output(default_tx(), 0, no_datum))
}

// --- Event datum ---------------------------------------------------------------------

test create_event_foreign_event_policy_fails() fail {
  run(with_datum(EventDatum { ..default_event(), event_policy: other_policy }))
}

test create_event_not_on_sale_fails() fail {
  run(with_datum(EventDatum { ..default_event(), status: Cancelled }))
}

test create_event_currency_not_ada_fails() fail {
  run(
    with_datum(
      EventDatum {
        ..default_event(),
        currency: Currency { policy: other_policy, name: "USDM" },
      },
    ),
  )
}

test create_event_price_below_2_ada_fails() fail {
  run(with_datum(EventDatum { ..default_event(), ticket_price: 1_999_999 }))
}

test create_event_zero_max_tickets_fails() fail {
  run(
    create_event_tx(
      EventDatum { ..default_event(), max_tickets: 0, lot_count: 1 },
      [(1, 0)],
    ),
  )
}

test create_event_zero_lots_fails() fail {
  run(create_event_tx(EventDatum { ..default_event(), lot_count: 0 }, []))
}

test create_event_more_lots_than_tickets_fails() fail {
  run(
    create_event_tx(
      EventDatum { ..default_event(), max_tickets: 3, lot_count: 4 },
      [(1, 1), (2, 2), (3, 3), (4, 3)],
    ),
  )
}

test create_event_21_lots_fails() fail {
  run(valid_tx(100, 21, []))
}

test create_event_negative_vouchers_fails() fail {
  run(with_datum(EventDatum { ..default_event(), vouchers_per_ticket: -1 }))
}

test create_event_zero_vouchers() {
  run(
    with_datum(
      EventDatum { ..default_event(), vouchers_per_ticket: 0, vouchers: [] },
    ),
  )
}

// --- Voucher codes (L2.12) -------------------------------------------------------

fn with_vouchers(vouchers: List<ByteArray>, per_ticket: Int) -> Transaction {
  with_datum(
    EventDatum { ..default_event(), vouchers_per_ticket: per_ticket, vouchers },
  )
}

test create_event_one_voucher_type() {
  run(with_vouchers(["DRINK"], 1))
}

/// Repeated codes are allowed: they weigh the round.
test create_event_repeated_voucher_codes() {
  run(with_vouchers(["DRINK", "DRINK", "MERCH"], 1))
}

/// Ten codes, of 16 and 1 bytes, the limits.
test create_event_ten_voucher_codes_at_the_length_limits() {
  run(
    with_vouchers(
      ["ABCDEFGHIJKLMNOP", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
      25,
    ),
  )
}

test create_event_eleven_voucher_codes_fails() fail {
  run(with_vouchers(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"], 1))
}

test create_event_empty_voucher_code_fails() fail {
  run(with_vouchers(["DRINK", ""], 1))
}

test create_event_voucher_code_of_17_bytes_fails() fail {
  run(with_vouchers(["ABCDEFGHIJKLMNOPQ"], 1))
}

test create_event_voucher_codes_with_zero_per_ticket_fails() fail {
  run(with_vouchers(["DRINK"], 0))
}

test create_event_no_voucher_codes_with_positive_per_ticket_fails() fail {
  run(with_vouchers([], 2))
}

test create_event_resale_fee_above_100_percent_fails() fail {
  run(with_datum(EventDatum { ..default_event(), resale_fee: 10_001 }))
}

test create_event_negative_resale_fee_fails() fail {
  run(with_datum(EventDatum { ..default_event(), resale_fee: -1 }))
}

test create_event_resale_fee_exactly_100_percent() {
  run(with_datum(EventDatum { ..default_event(), resale_fee: 10_000 }))
}

test create_event_negative_surcharge_fails() fail {
  run(with_datum(EventDatum { ..default_event(), max_resale_surcharge: -1 }))
}

test create_event_eleven_staff_fails() fail {
  run(valid_tx(25, 10, staff_list(11, 0)))
}

test create_event_duplicate_staff_fails() fail {
  let member = StaffMember {
    pkh: stranger,
    payment: Percentage { bp: 100 },
    active: True,
  }
  run(valid_tx(25, 10, [member, member]))
}

// Keys are stored as plain bytes: one of another length than 28 can never
// sign, so the event would have no organizer or the member could never be
// paid. Each helper changes only the key, so the 28-byte case passes.

fn create_event_for_organizer(key: VerificationKeyHash) -> Bool {
  let tx = with_datum(EventDatum { ..default_event(), organizer: key })
  run(Transaction { ..tx, extra_signatories: [key] })
}

fn create_event_with_member(key: VerificationKeyHash) -> Bool {
  let member = StaffMember {
    pkh: key,
    payment: Percentage { bp: 100 },
    active: True,
  }
  run(valid_tx(25, 10, [member]))
}

test create_event_for_another_28_byte_organizer() {
  create_event_for_organizer(stranger)
}

test create_event_organizer_key_of_27_bytes_fails() fail {
  create_event_for_organizer(short_pkh)
}

test create_event_organizer_key_of_29_bytes_fails() fail {
  create_event_for_organizer(long_pkh)
}

test create_event_with_a_28_byte_member() {
  create_event_with_member(stranger)
}

test create_event_member_key_of_27_bytes_fails() fail {
  create_event_with_member(short_pkh)
}

test create_event_member_key_of_29_bytes_fails() fail {
  create_event_with_member(long_pkh)
}

test create_event_inactive_member_fails() fail {
  let member = StaffMember {
    pkh: stranger,
    payment: Percentage { bp: 100 },
    active: False,
  }
  run(valid_tx(25, 10, [member]))
}

test create_event_negative_percentage_fails() fail {
  let negative = StaffMember {
    pkh: stranger,
    payment: Percentage { bp: -1 },
    active: True,
  }
  run(valid_tx(25, 10, [negative, ..staff_list(1, 1_000)]))
}

test create_event_staff_above_100_percent_fails() fail {
  let extra = StaffMember {
    pkh: stranger,
    payment: Percentage { bp: 1 },
    active: True,
  }
  run(valid_tx(25, 10, [extra, ..staff_list(10, 1_000)]))
}

test create_event_event_date_after_distribution_date_fails() fail {
  run(
    with_datum(
      EventDatum { ..default_event(), distribution_date: event_date - 1 },
    ),
  )
}

// --- Signature and time ----------------------------------------------------------

test create_event_without_organizer_signature_fails() fail {
  run(Transaction { ..default_tx(), extra_signatories: [stranger] })
}

test create_event_validity_reaching_event_date_fails() fail {
  run(
    default_tx()
      |> with_validity(Some(event_date - one_hour), Some(event_date + 1)),
  )
}

test create_event_with_infinite_validity_fails() fail {
  run(default_tx() |> with_validity(Some(event_date - one_hour), None))
}

// --- Lot outputs ---------------------------------------------------------------------

/// Output index of lot `i` in the default transaction (the event is output 0).
fn lot_index(i: Int) -> Int {
  i + 1
}

test create_event_lot_already_sold_fails() fail {
  run(replace_output(default_tx(), lot_index(0), lot_output(1, 3, 1)))
}

test create_event_lot_of_another_event_fails() fail {
  let foreign = Output {
    ..lot_output(1, 3, 0),
    datum: transaction.InlineDatum(
      LotDatum { event_policy: other_policy, first: 1, last: 3, sold: 0 },
    ),
  }
  run(replace_output(default_tx(), lot_index(0), foreign))
}

test create_event_lot_with_two_lot_tokens_fails() fail {
  let tx = default_tx()
  let double = Output {
    ..lot_output(1, 3, 0),
    value: lot_output(1, 3, 0).value
      |> assets.add(event_policy, lot_token_name, 1),
  }
  run(
    Transaction {
      ..replace_output(tx, lot_index(0), double),
      mint: tx.mint |> assets.add(event_policy, lot_token_name, 1),
    },
  )
}

test create_event_lot_at_another_script_fails() fail {
  let moved = Output {
    ..lot_output(1, 3, 0),
    address: address.from_script(event_script),
  }
  run(replace_output(default_tx(), lot_index(0), moved))
}

test create_event_lot_with_stake_credential_fails() fail {
  let staked = Output {
    ..lot_output(1, 3, 0),
    address: Address {
      payment_credential: Script(lot_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  run(replace_output(default_tx(), lot_index(0), staked))
}

test create_event_lot_datum_not_inline_fails() fail {
  run(
    replace_output(
      default_tx(),
      lot_index(0),
      Output { ..lot_output(1, 3, 0), datum: NoDatum },
    ),
  )
}

test create_event_ranges_with_a_gap_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(1, 3), (5, 6)]))
}

test create_event_overlapping_ranges_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(1, 3), (3, 6)]))
}

test create_event_ranges_out_of_order_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(4, 6), (1, 3)]))
}

test create_event_range_with_first_after_last_fails() fail {
  run(create_event_tx(new_event(6, 3, []), [(1, 3), (4, 3), (4, 6)]))
}

test create_event_ranges_not_reaching_max_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(1, 3), (4, 5)]))
}

test create_event_ranges_beyond_max_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(1, 3), (4, 7)]))
}

test create_event_ranges_not_starting_at_one_fails() fail {
  run(create_event_tx(new_event(6, 2, []), [(2, 3), (4, 6)]))
}

test create_event_unequal_but_valid_ranges() {
  run(create_event_tx(new_event(6, 2, []), [(1, 1), (2, 6)]))
}

// --- BurnLot -------------------------------------------------------------------------

fn burn_tx(mint: assets.Assets) -> Transaction {
  Transaction { ..base.mock_tx(), mint }
}

test burn_lot_burns_lot_tokens() {
  validate_burn_lot(
    event_policy,
    burn_tx(assets.from_asset(event_policy, lot_token_name, -3)),
  )
}

test burn_lot_ignores_other_policies() {
  validate_burn_lot(
    event_policy,
    burn_tx(
      assets.from_asset(event_policy, lot_token_name, -1)
        |> assets.add(other_policy, "ANY", 5),
    ),
  )
}

test burn_lot_positive_quantity_fails() fail {
  validate_burn_lot(
    event_policy,
    burn_tx(assets.from_asset(event_policy, lot_token_name, 1)),
  )
}

test burn_lot_other_name_fails() fail {
  validate_burn_lot(
    event_policy,
    burn_tx(
      assets.from_asset(event_policy, lot_token_name, -1)
        |> assets.add(event_policy, event_token_name, -1),
    ),
  )
}

test burn_lot_without_burning_fails() fail {
  validate_burn_lot(event_policy, burn_tx(assets.zero))
}

// ------------------------------------------------------------ properties

/// `(max_tickets, lot_count)` with `max_tickets ∈ [1, 10_000]` and
/// `lot_count ∈ [1, min(max_tickets, max_lots)]`.
fn sizes() -> Fuzzer<(Int, Int)> {
  fuzz.and_then(
    fuzz.int_between(1, 10_000),
    fn(max) {
      let most = if max < utils.max_lots {
        max
      } else {
        utils.max_lots
      }
      fuzz.map(fuzz.int_between(1, most), fn(k) { (max, k) })
    },
  )
}

/// For any size, the ranges of `lot_ranges` partition `1..max` and pass
/// `CreateEvent`.
test prop_lot_ranges_pass_create_event(size via sizes()) {
  let (max, k) = size
  fuzz.label_when(max % k == 0, @"exact division", @"with remainder")
  run(valid_tx(max, k, []))
}

/// A size, a lot index, which boundary of that lot moves (first or last)
/// and by how much (±1).
fn mutations() -> Fuzzer<(Int, Int, Int, Bool, Int)> {
  fuzz.and_then(
    sizes(),
    fn(size) {
      let (max, k) = size
      fuzz.map3(
        fuzz.int_between(0, k - 1),
        fuzz.bool(),
        fuzz.one_of([-1, 1]),
        fn(index, on_first, delta) { (max, k, index, on_first, delta) },
      )
    },
  )
}

/// Moving one boundary of one lot by ±1 always breaks the partition.
test prop_lot_ranges_boundary_mutation_fails(mutation via mutations()) {
  let (max, k, index, on_first, delta) = mutation
  fuzz.label_when(on_first, @"first moved", @"last moved")
  let mutated = list.indexed_map(
    lot_ranges(max, k),
    fn(i, range) {
      let (first, last) = range
      if i != index {
        range
      } else if on_first {
        (first + delta, last)
      } else {
        (first, last + delta)
      }
    },
  )
  !run(create_event_tx(new_event(max, k, []), mutated))
}

// ------------------------------------------------------------------ vectors
// Asserted against the lot_ranges vectors of spec/vectors/formulas.json.

test vector_lot_ranges_25_tickets_10_lots() {
  lot_ranges(25, 10) == [
    (1, 3), (4, 6), (7, 9), (10, 12), (13, 15), (16, 17), (18, 19), (20, 21),
    (22, 23), (24, 25),
  ]
}

test vector_lot_ranges_single_lot() {
  lot_ranges(7, 1) == [(1, 7)]
}

test vector_lot_ranges_one_ticket_per_lot() {
  lot_ranges(3, 3) == [(1, 1), (2, 2), (3, 3)]
}

test vector_lot_ranges_exact_division() {
  lot_ranges(100, 10) == [
    (1, 10), (11, 20), (21, 30), (31, 40), (41, 50), (51, 60), (61, 70),
    (71, 80), (81, 90), (91, 100),
  ]
}

test vector_lot_ranges_20_lots() {
  lot_ranges(10_000, 20) == [
    (1, 500), (501, 1000), (1001, 1500), (1501, 2000), (2001, 2500),
    (2501, 3000), (3001, 3500), (3501, 4000), (4001, 4500), (4501, 5000),
    (5001, 5500), (5501, 6000), (6001, 6500), (6501, 7000), (7001, 7500),
    (7501, 8000), (8001, 8500), (8501, 9000), (9001, 9500), (9501, 10000),
  ]
}

test vector_lot_ranges_one_ticket() {
  lot_ranges(1, 1) == [(1, 1)]
}

// ------------------------------------------------------------ invariants
// spec/carrot.md §10. 1: one EVENT per policy; 5: the platform cannot act
// for the organizer.

fn burn_lot_with_event(event_quantity: Int) -> Transaction {
  Transaction {
    ..mock_tx(),
    mint: assets.from_asset(event_policy, lot_token_name, -1)
      |> assets.add(event_policy, event_token_name, event_quantity),
  }
}

test invariant_1_burn_lot_cannot_mint_an_event_token() fail {
  validate_burn_lot(event_policy, burn_lot_with_event(1))
}

test invariant_1_burn_lot_cannot_burn_the_event_token() fail {
  validate_burn_lot(event_policy, burn_lot_with_event(-1))
}

test invariant_5_platform_cannot_create_an_event_for_the_organizer() fail {
  run(default_tx() |> signed_only_by(platform_pkh))
}
