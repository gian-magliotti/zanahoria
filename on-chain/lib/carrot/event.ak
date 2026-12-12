//// Rules of the event validator (spec/carrot.md §7.2). The event UTxO holds
//// `E."EVENT"` and moves through `OnSale -> {Cancelled, Distributing}`; once
//// it leaves `OnSale` no action applies any more (invariant 9).

use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction,
}
use carrot/cip68.{event_token_name, lot_token_name}
use carrot/fixtures/base.{
  distribution_date, event_date, event_policy, event_script, lot_script,
  mock_ref, other_policy, platform_pkh, sample_config, signed_only_by, stranger,
  with_settings, with_validity,
}
use carrot/fixtures/event.{
  event_input, event_output, event_spend_tx, new_event, one_hour, staff_list,
} as fixtures
use carrot/types.{
  Cancel, Cancelled, Distribute, Distributing, EventAction, EventDatum,
  MarkAbsent, OnSale, Percentage, PlatformConfig, StaffMember, UpdateVouchers,
}
use carrot/utils

/// Validates spending the event UTxO `own_ref` with datum `datum`: the spent
/// input holds `datum.event_policy."EVENT"`, the event is `OnSale`, and the
/// continuation datum equals `datum` except for the field the action changes.
pub fn validate_event(
  datum: EventDatum,
  action: EventAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
  let own = own_input.output
  expect
    assets.quantity_of(own.value, datum.event_policy, event_token_name) == 1
  expect datum.status == OnSale
  let continuation = utils.continuing_output(
    tx.outputs,
    own,
    datum.event_policy,
    event_token_name,
  )
  expect InlineDatum(next) = continuation.datum
  when action is {
    MarkAbsent { staff_pkh } -> and {
        utils.signed_by(tx, datum.organizer),
        utils.before(tx.validity_range, datum.distribution_date),
        is_datum(
          next,
          EventDatum { ..datum, staff: mark_absent(datum.staff, staff_pkh) },
        ),
      }
    UpdateVouchers { vouchers, amount } -> and {
        utils.signed_by(tx, datum.organizer),
        utils.valid_vouchers(vouchers, amount),
        is_datum(
          next,
          EventDatum { ..datum, vouchers_per_ticket: amount, vouchers },
        ),
      }
    Cancel -> and {
        utils.signed_by(tx, datum.organizer),
        utils.before(tx.validity_range, datum.event_date),
        is_datum(next, EventDatum { ..datum, status: Cancelled }),
      }
    Distribute -> and {
        utils.after(tx.validity_range, datum.distribution_date),
        is_datum(next, EventDatum { ..datum, status: Distributing }),
      }
  }
}

/// Compares the continuation datum with the expected one as `Data`. Exact
/// equality already implies the continuation is a well-formed `EventDatum`,
/// so it is never decoded.
fn is_datum(next: Data, expected: EventDatum) -> Bool {
  let expected_data: Data = expected
  next == expected_data
}

/// The same list, in the same order, with the active member `pkh` marked
/// absent. Fails when `pkh` is not an active member. Keys are unique, as
/// `CreateEvent` checks.
fn mark_absent(staff: List<StaffMember>, pkh: ByteArray) -> List<StaffMember> {
  when staff is {
    [] -> fail @"not a staff member"
    [member, ..rest] ->
      if member.pkh == pkh {
        expect member.active
        [StaffMember { ..member, active: False }, ..rest]
      } else {
        [member, ..mark_absent(rest, pkh)]
      }
  }
}

fn run(datum: EventDatum, action: EventAction, tx: Transaction) -> Bool {
  validate_event(datum, action, mock_ref(10), tx)
}

fn member(i: Int) -> StaffMember {
  expect Some(m) = list_at(staff_list(3, 1_000), i)
  m
}

fn list_at(xs: List<a>, i: Int) -> Option<a> {
  when xs is {
    [] -> None
    [x, ..rest] ->
      if i == 0 {
        Some(x)
      } else {
        list_at(rest, i - 1)
      }
  }
}

fn on_sale() -> EventDatum {
  new_event(25, 10, staff_list(3, 1_000))
}

fn absent(m: StaffMember) -> StaffMember {
  StaffMember { ..m, active: False }
}

/// Valid MarkAbsent of the second member, before the distribution date.
fn mark_absent_tx() -> Transaction {
  let old = on_sale()
  event_spend_tx(
    old,
    EventDatum { ..old, staff: [member(0), absent(member(1)), member(2)] },
  )
}

fn cancel_tx() -> Transaction {
  event_spend_tx(on_sale(), EventDatum { ..on_sale(), status: Cancelled })
}

/// Valid Distribute exactly at the distribution date, signed by nobody.
fn distribute_tx() -> Transaction {
  let tx = event_spend_tx(
    on_sale(),
    EventDatum { ..on_sale(), status: Distributing },
  )
    |> with_validity(
        Some(distribution_date),
        Some(distribution_date + one_hour),
      )
  Transaction { ..tx, extra_signatories: [] }
}

fn update_vouchers_tx(vouchers: List<ByteArray>, amount: Int) -> Transaction {
  event_spend_tx(
    on_sale(),
    EventDatum { ..on_sale(), vouchers_per_ticket: amount, vouchers },
  )
}

/// Runs a consistent `UpdateVouchers { vouchers, amount }` (datum and
/// redeemer agree), so only the list and amount rules decide.
fn run_update(vouchers: List<ByteArray>, amount: Int) -> Bool {
  run(
    on_sale(),
    UpdateVouchers { vouchers, amount },
    update_vouchers_tx(vouchers, amount),
  )
}

/// Replaces the continuation (output 0) of `tx`.
fn with_continuation(tx: Transaction, output: Output) -> Transaction {
  Transaction { ..tx, outputs: [output] }
}

fn continuation_of(tx: Transaction) -> Output {
  expect [output] = tx.outputs
  output
}

// --- MarkAbsent ------------------------------------------------------------------

test mark_absent_marks_one_member() {
  run(on_sale(), MarkAbsent { staff_pkh: member(1).pkh }, mark_absent_tx())
}

test mark_absent_unknown_key_fails() fail {
  run(on_sale(), MarkAbsent { staff_pkh: stranger }, mark_absent_tx())
}

test mark_absent_already_absent_fails() fail {
  let old = EventDatum {
    ..on_sale(),
    staff: [member(0), absent(member(1)), member(2)],
  }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, old))
}

test mark_absent_after_distribution_date_fails() fail {
  run(
    on_sale(),
    MarkAbsent { staff_pkh: member(1).pkh },
    mark_absent_tx()
      |> with_validity(
          Some(distribution_date - one_hour),
          Some(distribution_date + 1),
        ),
  )
}

test mark_absent_until_just_before_distribution_date() {
  run(
    on_sale(),
    MarkAbsent { staff_pkh: member(1).pkh },
    mark_absent_tx()
      |> with_validity(
          Some(distribution_date - one_hour),
          Some(distribution_date),
        ),
  )
}

test mark_absent_when_cancelled_fails() fail {
  let old = EventDatum { ..on_sale(), status: Cancelled }
  let new = EventDatum {
    ..old,
    staff: [member(0), absent(member(1)), member(2)],
  }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, new))
}

test mark_absent_when_distributing_fails() fail {
  let old = EventDatum { ..on_sale(), status: Distributing }
  let new = EventDatum {
    ..old,
    staff: [member(0), absent(member(1)), member(2)],
  }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, new))
}

test mark_absent_without_organizer_signature_fails() fail {
  run(
    on_sale(),
    MarkAbsent { staff_pkh: member(1).pkh },
    Transaction { ..mark_absent_tx(), extra_signatories: [member(1).pkh] },
  )
}

test mark_absent_marking_another_member_fails() fail {
  run(on_sale(), MarkAbsent { staff_pkh: member(2).pkh }, mark_absent_tx())
}

test mark_absent_reordering_staff_fails() fail {
  let old = on_sale()
  let new = EventDatum {
    ..old,
    staff: [member(0), member(2), absent(member(1))],
  }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, new))
}

test mark_absent_changing_a_percentage_fails() fail {
  let old = on_sale()
  let raised = StaffMember { ..member(0), payment: Percentage { bp: 9_000 } }
  let new = EventDatum { ..old, staff: [raised, absent(member(1)), member(2)] }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, new))
}

test mark_absent_removing_the_member_fails() fail {
  let old = on_sale()
  let new = EventDatum { ..old, staff: [member(0), member(2)] }
  run(old, MarkAbsent { staff_pkh: member(1).pkh }, event_spend_tx(old, new))
}

// --- Cancel ------------------------------------------------------------------------

test cancel_before_the_event() {
  run(on_sale(), Cancel, cancel_tx())
}

test cancel_reaching_the_event_date_fails() fail {
  run(
    on_sale(),
    Cancel,
    cancel_tx()
      |> with_validity(Some(event_date - one_hour), Some(event_date + 1)),
  )
}

test cancel_after_the_event_fails() fail {
  run(
    on_sale(),
    Cancel,
    cancel_tx()
      |> with_validity(
          Some(event_date + one_hour),
          Some(event_date + 2 * one_hour),
        ),
  )
}

test cancel_with_infinite_validity_fails() fail {
  run(
    on_sale(),
    Cancel,
    cancel_tx() |> with_validity(Some(event_date - one_hour), None),
  )
}

test cancel_twice_fails() fail {
  let old = EventDatum { ..on_sale(), status: Cancelled }
  run(old, Cancel, event_spend_tx(old, old))
}

test cancel_when_distributing_fails() fail {
  let old = EventDatum { ..on_sale(), status: Distributing }
  run(old, Cancel, event_spend_tx(old, EventDatum { ..old, status: Cancelled }))
}

test cancel_without_organizer_signature_fails() fail {
  run(
    on_sale(),
    Cancel,
    Transaction { ..cancel_tx(), extra_signatories: [stranger] },
  )
}

test cancel_setting_distributing_fails() fail {
  run(
    on_sale(),
    Cancel,
    event_spend_tx(on_sale(), EventDatum { ..on_sale(), status: Distributing }),
  )
}

// --- Distribute ------------------------------------------------------------------------

test distribute_without_signature_at_the_distribution_date() {
  run(on_sale(), Distribute, distribute_tx())
}

test distribute_after_the_distribution_date() {
  run(
    on_sale(),
    Distribute,
    distribute_tx() |> with_validity(Some(distribution_date + one_hour), None),
  )
}

test distribute_one_ms_early_fails() fail {
  run(
    on_sale(),
    Distribute,
    distribute_tx()
      |> with_validity(
          Some(distribution_date - 1),
          Some(distribution_date + one_hour),
        ),
  )
}

test distribute_with_infinite_lower_bound_fails() fail {
  run(
    on_sale(),
    Distribute,
    distribute_tx() |> with_validity(None, Some(distribution_date + one_hour)),
  )
}

test distribute_twice_fails() fail {
  let old = EventDatum { ..on_sale(), status: Distributing }
  run(
    old,
    Distribute,
    event_spend_tx(old, old)
      |> with_validity(
          Some(distribution_date),
          Some(distribution_date + one_hour),
        ),
  )
}

test distribute_cancelled_event_fails() fail {
  let old = EventDatum { ..on_sale(), status: Cancelled }
  run(
    old,
    Distribute,
    event_spend_tx(old, EventDatum { ..old, status: Distributing })
      |> with_validity(
          Some(distribution_date),
          Some(distribution_date + one_hour),
        ),
  )
}

test distribute_changing_staff_fails() fail {
  let new = EventDatum {
    ..on_sale(),
    status: Distributing,
    staff: [member(0), absent(member(1)), member(2)],
  }
  run(
    on_sale(),
    Distribute,
    event_spend_tx(on_sale(), new)
      |> with_validity(
          Some(distribution_date),
          Some(distribution_date + one_hour),
        ),
  )
}

// --- UpdateVouchers ----------------------------------------------------------------------

test update_vouchers_to_five() {
  run_update(["DRINK"], 5)
}

test update_vouchers_to_zero() {
  run_update([], 0)
}

/// L2.12: the list changes too; the next tickets follow the new round.
test update_vouchers_changes_the_types() {
  run_update(["DRINK", "DRINK", "MERCH"], 1)
}

test update_vouchers_ten_codes_of_16_and_1_bytes() {
  run_update(
    ["ABCDEFGHIJKLMNOP", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
    3,
  )
}

test update_vouchers_negative_fails() fail {
  run_update(["DRINK"], -1)
}

test update_vouchers_eleven_codes_fails() fail {
  run_update(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"], 1)
}

test update_vouchers_empty_code_fails() fail {
  run_update(["DRINK", ""], 1)
}

test update_vouchers_code_of_17_bytes_fails() fail {
  run_update(["ABCDEFGHIJKLMNOPQ"], 1)
}

test update_vouchers_codes_with_zero_per_ticket_fails() fail {
  run_update(["DRINK"], 0)
}

test update_vouchers_no_codes_with_positive_per_ticket_fails() fail {
  run_update([], 2)
}

test update_vouchers_datum_disagrees_with_redeemer_fails() fail {
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    update_vouchers_tx(["DRINK"], 4),
  )
}

/// The datum gets another list than the redeemer's.
test update_vouchers_datum_list_disagrees_with_redeemer_fails() fail {
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["DRINK"], amount: 2 },
    update_vouchers_tx(["MERCH"], 2),
  )
}

/// The redeemer changes the list but the datum keeps the old one.
test update_vouchers_datum_keeps_the_old_list_fails() fail {
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["MERCH"], amount: 2 },
    update_vouchers_tx(["DRINK"], 2),
  )
}

test update_vouchers_changing_the_price_fails() fail {
  let new = EventDatum {
    ..on_sale(),
    vouchers_per_ticket: 5,
    ticket_price: 2_000_000,
  }
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    event_spend_tx(on_sale(), new),
  )
}

test update_vouchers_without_organizer_signature_fails() fail {
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    Transaction { ..update_vouchers_tx(["DRINK"], 5), extra_signatories: [] },
  )
}

test update_vouchers_when_cancelled_fails() fail {
  let old = EventDatum { ..on_sale(), status: Cancelled }
  run(
    old,
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    event_spend_tx(old, EventDatum { ..old, vouchers_per_ticket: 5 }),
  )
}

// --- Continuity (common to every action; checked through Cancel) ------------------------

test continuity_event_nft_leaves_fails() fail {
  let tx = cancel_tx()
  let stripped = Output {
    ..continuation_of(tx),
    value: assets.from_lovelace(2_000_000),
  }
  run(on_sale(), Cancel, tx |> with_continuation(stripped))
}

test continuity_other_script_address_fails() fail {
  let tx = cancel_tx()
  run(
    on_sale(),
    Cancel,
    tx
      |> with_continuation(
          Output {
            ..continuation_of(tx),
            address: address.from_script(lot_script),
          },
        ),
  )
}

test continuity_stake_credential_added_fails() fail {
  let tx = cancel_tx()
  let staked = Output {
    ..continuation_of(tx),
    address: Address {
      payment_credential: Script(event_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  run(on_sale(), Cancel, tx |> with_continuation(staked))
}

test continuity_lovelace_decreases_fails() fail {
  let tx = cancel_tx()
  let poorer = Output {
    ..continuation_of(tx),
    value: assets.from_lovelace(1_999_999)
      |> assets.add(event_policy, event_token_name, 1),
  }
  run(on_sale(), Cancel, tx |> with_continuation(poorer))
}

test continuity_lovelace_increases() {
  let tx = cancel_tx()
  let richer = Output {
    ..continuation_of(tx),
    value: assets.from_lovelace(3_000_000)
      |> assets.add(event_policy, event_token_name, 1),
  }
  run(on_sale(), Cancel, tx |> with_continuation(richer))
}

test continuity_token_added_fails() fail {
  let tx = cancel_tx()
  let extra = Output {
    ..continuation_of(tx),
    value: continuation_of(tx).value |> assets.add(other_policy, "JUNK", 1),
  }
  run(on_sale(), Cancel, tx |> with_continuation(extra))
}

test continuity_reference_script_changed_fails() fail {
  let tx = cancel_tx()
  run(
    on_sale(),
    Cancel,
    tx
      |> with_continuation(
          Output { ..continuation_of(tx), reference_script: Some(lot_script) },
        ),
  )
}

test continuity_datum_not_inline_fails() fail {
  let tx = cancel_tx()
  run(
    on_sale(),
    Cancel,
    tx |> with_continuation(Output { ..continuation_of(tx), datum: NoDatum }),
  )
}

test continuity_changing_the_organizer_fails() fail {
  let new = EventDatum { ..on_sale(), status: Cancelled, organizer: stranger }
  run(on_sale(), Cancel, event_spend_tx(on_sale(), new))
}

test continuity_changing_the_dates_fails() fail {
  let new = EventDatum {
    ..on_sale(),
    status: Cancelled,
    distribution_date: distribution_date + 1,
  }
  run(on_sale(), Cancel, event_spend_tx(on_sale(), new))
}

test continuity_two_outputs_with_the_event_nft_fails() fail {
  // Unreachable on-chain (the NFT is unique) but the rule must not pick one.
  let tx = cancel_tx()
  run(
    on_sale(),
    Cancel,
    Transaction { ..tx, outputs: [continuation_of(tx), continuation_of(tx)] },
  )
}

test continuity_spending_a_utxo_without_the_event_nft_fails() fail {
  // Junk at the event address carrying a copy of the datum: never spendable.
  let junk = transaction.Input {
    ..event_input(on_sale()),
    output: Output {
      ..event_output(on_sale()),
      value: assets.from_lovelace(2_000_000),
    },
  }
  run(on_sale(), Cancel, Transaction { ..cancel_tx(), inputs: [junk] })
}

test continuity_datum_of_another_event_fails() fail {
  // The datum names another policy, so the spent input does not hold its NFT.
  let foreign = EventDatum { ..on_sale(), event_policy: other_policy }
  run(foreign, Cancel, cancel_tx())
}

test continuity_spending_a_lot_token_utxo_fails() fail {
  let lot_like = transaction.Input {
    ..event_input(on_sale()),
    output: Output {
      ..event_output(on_sale()),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, lot_token_name, 1),
    },
  }
  run(on_sale(), Cancel, Transaction { ..cancel_tx(), inputs: [lot_like] })
}

// ------------------------------------------------------------ invariants
// spec/carrot.md §10. 5: the platform cannot act for the organizer; 6: a
// paused platform does not block the event; 9: no transition after OnSale.

test invariant_5_platform_cannot_cancel() fail {
  run(on_sale(), Cancel, cancel_tx() |> signed_only_by(platform_pkh))
}

test invariant_5_platform_cannot_mark_staff_absent() fail {
  run(
    on_sale(),
    MarkAbsent { staff_pkh: member(1).pkh },
    mark_absent_tx() |> signed_only_by(platform_pkh),
  )
}

test invariant_5_platform_cannot_update_vouchers() fail {
  run(
    on_sale(),
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    update_vouchers_tx(["DRINK"], 5) |> signed_only_by(platform_pkh),
  )
}

test invariant_6_cancel_works_while_paused() {
  run(
    on_sale(),
    Cancel,
    cancel_tx()
      |> with_settings(PlatformConfig { ..sample_config(), paused: True }),
  )
}

test invariant_9_update_vouchers_when_distributing_fails() fail {
  let old = EventDatum { ..on_sale(), status: Distributing }
  run(
    old,
    UpdateVouchers { vouchers: ["DRINK"], amount: 5 },
    event_spend_tx(old, EventDatum { ..old, vouchers_per_ticket: 5 }),
  )
}
