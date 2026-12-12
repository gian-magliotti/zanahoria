//// Escrow of ticket payments (spec/carrot.md §7.6): one UTxO per primary
//// sale, released in batches through the withdraw-zero pattern [D-13] or
//// refunded, one by one, to whoever holds the ticket when the event is
//// cancelled [D-2].
////
//// `validators/escrow.ak` is a thin wrapper around the functions here, so that
//// composition tests can run them next to the other scripts of the same
//// transaction:
////   - `validate_escrow_spend`: each escrow input; `Release` only demands that
////     the withdraw-zero from the escrow's own stake credential runs;
////     `Refund` is checked on each input by itself (`validate_refund`);
////   - `validate_escrow_withdraw`: the batch rule, run once per transaction;
////   - `validate_escrow_publish`: only the registration of the credential.

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/certificate.{
  Certificate, DelegateCredential, DelegateVote, RegisterCredential,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use carrot/cip68
use carrot/fixtures/base.{
  buyer, escrow_script, event_policy, key_output, mock_input, organizer,
  other_policy, script_output, staff_a, staff_b, stranger,
}
use carrot/fixtures/escrow.{
  cancelled_event, distributing_event, escrow_batch, escrow_output, escrow_utxo,
  price, refund_tx, release_tx, wallet_ticket_utxo,
} as escrow_fixtures
use carrot/fixtures/event.{staff_list}
use carrot/types.{
  Cancelled, EscrowAction, EscrowDatum, EventDatum, OnSale, Percentage, Refund,
  Release, StaffMember,
}
use carrot/utils
use contracts_library/authorization
use contracts_library/withdraw_zero

// ------------------------------------------------------------------ formula

/// `release_shares(total, staff)` (§8): each **active** member `s` gets
/// `total × s.bp / BP` (floor); the organizer gets `total − Σ shares`, so
/// absent members' parts and the rounding remainder go to the organizer
/// [D-3]. Returns the members' shares, in staff order, and the organizer's.
pub fn release_shares(
  total: Int,
  staff: List<StaffMember>,
) -> (Pairs<VerificationKeyHash, Int>, Int) {
  let shares = list.foldr(
    staff,
    [],
    fn(member, acc) {
      if member.active {
        let Percentage { bp } = member.payment
        [Pair(member.pkh, total * bp / utils.bp), ..acc]
      } else {
        acc
      }
    },
  )
  let distributed = list.foldl(
    shares,
    0,
    fn(Pair(_, share), sum) { sum + share },
  )
  (shares, total - distributed)
}

// -------------------------------------------------------------------- spend

/// Entry point of the escrow `spend` handler: dispatches on the redeemer.
pub fn validate_escrow_spend(
  datum: EscrowDatum,
  redeemer: EscrowAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    Release -> {
      // The batch rule lives in the withdraw handler; every escrow input only
      // demands that it runs (withdraw-zero from the script's own credential).
      expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
      expect Script(own_hash) = own_input.output.address.payment_credential
      authorization.is_authorized(Script(own_hash), [], tx.withdrawals)
    }
    Refund -> validate_refund(datum, own_ref, tx)
  }
}

/// `Refund` (§7.6) [D-2]: the refund follows the ticket. The event of
/// `datum.event_policy` is `Cancelled` (authenticated by `E."EVENT"`) and
/// some input **other than this escrow UTxO** holds
/// `datum.event_policy.222(datum.number)`: from the holder's wallet, or the
/// ticket UTxO spent with `tickets.Withdraw`. The holder builds the tx and
/// chooses the outputs; nothing is checked on them. Does not depend on the
/// withdraw handler.
pub fn validate_refund(
  datum: EscrowDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let user_token = cip68.user_token_name(datum.number)
  and {
    utils.event_ref(tx, datum.event_policy).status == Cancelled,
    list.any(
      tx.inputs,
      fn(input) {
        input.output_reference != own_ref && assets.quantity_of(
          input.output.value,
          datum.event_policy,
          user_token,
        ) > 0
      },
    ),
  }
}

// ----------------------------------------------------------------- withdraw

/// Entry point of the escrow `withdraw` handler. Only `Release` is a batch
/// rule; `credential` is the escrow's own stake credential.
pub fn validate_escrow_withdraw(
  redeemer: EscrowAction,
  credential: Credential,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    Release -> {
      expect Script(own_hash) = credential
      validate_release(own_hash, tx)
    }
    Refund -> False
  }
}

/// `Release` (§7.6): `ins` = inputs whose payment credential is the escrow
/// script; `ins ≠ []`, all hold only ADA and an inline `EscrowDatum` with the
/// same `event_policy E`; `event_ref(E).status = Distributing`; `total` is the
/// lovelace of `ins` (never the datum's `amount`, D-8); the shares of
/// `release_shares` are paid, aggregated per PKH (X-6). Every other input is a
/// wallet input (no other script runs on a spend of this tx).
pub fn validate_release(own_hash: ScriptHash, tx: Transaction) -> Bool {
  expect Some((policy, total)) = escrow_batch_total(tx.inputs, Script(own_hash))
  let ev = utils.event_ref(tx, policy)
  expect ev.status == types.Distributing
  let (shares, organizer_share) = release_shares(total, ev.staff)
  utils.payments_ok(tx.outputs, [Pair(ev.organizer, organizer_share), ..shares])
}

/// The event policy shared by every escrow input and their total lovelace;
/// `None` when the tx has no escrow input. Fails when an escrow input holds a
/// token, has no inline `EscrowDatum`, or belongs to another event (EC-L2-17),
/// and when any other input is locked by a script: every non-escrow input must
/// be a wallet (`VerificationKey`) input, so no other script (e.g. a
/// `tickets.BuyResale` of another event) can count the same payout outputs
/// (double satisfaction, hallazgo L2.8).
fn escrow_batch_total(
  inputs: List<Input>,
  escrow: Credential,
) -> Option<(PolicyId, Int)> {
  list.foldl(
    inputs,
    None,
    fn(input, acc) {
      let output = input.output
      if output.address.payment_credential == escrow {
        expect [assets.ada_policy_id] == assets.policies(output.value)
        expect InlineDatum(raw) = output.datum
        expect datum: EscrowDatum = raw
        let lovelace = assets.lovelace_of(output.value)
        when acc is {
          None -> Some((datum.event_policy, lovelace))
          Some((policy, total)) -> {
            expect datum.event_policy == policy
            Some((policy, total + lovelace))
          }
        }
      } else {
        expect VerificationKey(_) = output.address.payment_credential
        acc
      }
    },
  )
}

// ------------------------------------------------------------------ publish

/// Entry point of the escrow `publish` handler: only the registration of the
/// escrow's stake credential (EC-L2-20/21).
pub fn validate_escrow_publish(certificate: Certificate) -> Bool {
  withdraw_zero.accept_registration(certificate)
}

// -------------------------------------------------------------------- tests

/// Staff of the happy paths: `staff_a` 15 %, `staff_b` 5 %.
fn two_members() -> List<StaffMember> {
  [
    StaffMember { pkh: staff_a, payment: Percentage { bp: 1500 }, active: True },
    StaffMember { pkh: staff_b, payment: Percentage { bp: 500 }, active: True },
  ]
}

fn spend_ok(tx: Transaction, index: Int) -> Bool {
  expect Some(input) = list.at(tx.inputs, index)
  expect InlineDatum(raw) = input.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Release, input.output_reference, tx)
}

fn release_ok(tx: Transaction) -> Bool {
  validate_escrow_withdraw(Release, Script(escrow_script), tx)
}

// --- spend ---------------------------------------------------------------

test spend_release_with_the_withdrawal() {
  let tx = release_tx(escrow_batch(1), distributing_event([]), [])
  spend_ok(tx, 0)
}

test spend_release_without_the_withdrawal() fail {
  let tx = Transaction {
    ..release_tx(escrow_batch(1), distributing_event([]), []),
    withdrawals: [],
  }
  spend_ok(tx, 0)
}

test spend_release_with_a_withdrawal_of_another_credential() fail {
  let tx = Transaction {
    ..release_tx(escrow_batch(1), distributing_event([]), []),
    withdrawals: [Pair(Script(other_policy), 0)],
  }
  spend_ok(tx, 0)
}

// --- spend Refund ----------------------------------------------------------
// Escrow of ticket 7 of the test event (input `mock_ref(107)`).

fn refund_ok(tx: Transaction) -> Bool {
  let escrow = escrow_utxo(event_policy, 7, price)
  expect InlineDatum(raw) = escrow.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Refund, escrow.output_reference, tx)
}

fn refund_with(holder: Input, event: EventDatum) -> Transaction {
  refund_tx([escrow_utxo(event_policy, 7, price), holder], event)
}

test refund_cancelled_with_the_222_from_a_wallet() {
  refund_ok(
    refund_with(wallet_ticket_utxo(500, event_policy, 7), cancelled_event()),
  )
}

test refund_event_on_sale() fail {
  refund_ok(
    refund_with(
      wallet_ticket_utxo(500, event_policy, 7),
      EventDatum { ..cancelled_event(), status: OnSale },
    ),
  )
}

test refund_event_distributing() fail {
  refund_ok(
    refund_with(
      wallet_ticket_utxo(500, event_policy, 7),
      distributing_event([]),
    ),
  )
}

test refund_222_of_another_number() fail {
  refund_ok(
    refund_with(wallet_ticket_utxo(500, event_policy, 8), cancelled_event()),
  )
}

test refund_222_of_another_policy() fail {
  refund_ok(
    refund_with(wallet_ticket_utxo(500, other_policy, 7), cancelled_event()),
  )
}

test refund_without_a_222() fail {
  refund_ok(
    refund_with(
      mock_input(500, key_output(buyer, 2_000_000)),
      cancelled_event(),
    ),
  )
}

/// The only input holding the 222 is the escrow UTxO itself (anyone can lock
/// a 222 next to the payment): it must be **another** input.
test refund_222_only_in_the_escrow_itself() fail {
  let escrow = escrow_utxo(event_policy, 7, price)
  let with_222 = Input {
    ..escrow,
    output: Output {
      ..escrow.output,
      value: escrow.output.value
        |> assets.add(event_policy, cip68.user_token_name(7), 1),
    },
  }
  let tx = refund_tx([with_222], cancelled_event())
  expect InlineDatum(raw) = with_222.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Refund, with_222.output_reference, tx)
}

/// A `Cancelled` event datum in a reference input without `E."EVENT"`.
test refund_fake_cancelled_event_without_the_nft() fail {
  let forged = script_output(
    base.event_script,
    assets.from_lovelace(2_000_000),
    cancelled_event(),
  )
  let tx = Transaction {
    ..refund_with(wallet_ticket_utxo(500, event_policy, 7), cancelled_event()),
    reference_inputs: [mock_input(901, forged)],
  }
  refund_ok(tx)
}

// --- withdraw Release: happy paths ----------------------------------------

/// One escrow input, staff 15 % + 5 %: 1.5 ADA, 0.5 ADA, organizer 8 ADA.
test release_one_input() {
  let tx = release_tx(
    escrow_batch(1),
    distributing_event(two_members()),
    [
      key_output(staff_a, 1_500_000),
      key_output(staff_b, 500_000),
      key_output(organizer, 8_000_000),
    ],
  )
  release_ok(tx)
}

/// 10 members of 3.33 % each, 2 marked absent; 3 inputs of 10 ADA + 1
/// lovelace (total 30_000_003). Each active share is
/// 30_000_003 × 333 / 10_000 = 999_000 (floor, remainder 0.0999); the
/// organizer gets 30_000_003 − 8 × 999_000 = 22_008_003: the absent members'
/// parts plus every rounding remainder [D-3].
test release_absent_members_and_rounding_go_to_the_organizer() {
  let staff = list.indexed_map(
    staff_list(10, 333),
    fn(i, member) { StaffMember { ..member, active: i >= 2 } },
  )
  let inputs = list.map(
    list.range(1, 3),
    fn(n) { escrow_utxo(event_policy, n, price + 1) },
  )
  let (shares, organizer_share) = release_shares(3 * ( price + 1 ), staff)
  let payouts = list.map(
    shares,
    fn(Pair(pkh, share)) { key_output(pkh, share) },
  )
  let tx = release_tx(
    inputs,
    distributing_event(staff),
    [key_output(organizer, 22_008_003), ..payouts],
  )
  and {
    organizer_share == 22_008_003,
    list.length(shares) == 8,
    list.all(shares, fn(Pair(_, share)) { share == 999_000 }),
    release_ok(tx),
  }
}

/// The organizer is also a staff member at 20 %: one output of the aggregate
/// (2 ADA as staff + 8 ADA as organizer) pays both requirements (EC-L2-18).
test release_organizer_in_staff_is_aggregated() {
  let staff = [
    StaffMember {
      pkh: organizer,
      payment: Percentage { bp: 2000 },
      active: True,
    },
  ]
  let tx = release_tx(
    escrow_batch(1),
    distributing_event(staff),
    [key_output(organizer, 10_000_000)],
  )
  release_ok(tx)
}

test release_organizer_in_staff_needs_the_aggregate() fail {
  let staff = [
    StaffMember {
      pkh: organizer,
      payment: Percentage { bp: 2000 },
      active: True,
    },
  ]
  let tx = release_tx(
    escrow_batch(1),
    distributing_event(staff),
    [key_output(organizer, 9_999_999)],
  )
  release_ok(tx)
}

// --- withdraw Release: negatives ----------------------------------------

fn happy_outputs() -> List<Output> {
  [
    key_output(staff_a, 3_000_000),
    key_output(staff_b, 1_000_000),
    key_output(organizer, 16_000_000),
  ]
}

test release_event_on_sale() fail {
  let tx = release_tx(
    escrow_batch(2),
    EventDatum { ..distributing_event(two_members()), status: OnSale },
    happy_outputs(),
  )
  release_ok(tx)
}

test release_event_cancelled() fail {
  let tx = release_tx(
    escrow_batch(2),
    EventDatum { ..distributing_event(two_members()), status: Cancelled },
    happy_outputs(),
  )
  release_ok(tx)
}

/// Inputs of two events, each with its event as reference input (EC-L2-17).
test release_inputs_of_two_events() fail {
  let other_event = EventDatum {
    ..distributing_event(two_members()),
    event_policy: other_policy,
  }
  let tx = release_tx(
    [escrow_utxo(event_policy, 1, price), escrow_utxo(other_policy, 2, price)],
    distributing_event(two_members()),
    happy_outputs(),
  )
    |> base.with_event_ref(other_event)
  release_ok(tx)
}

/// An escrow input holding a token besides ADA (EC-L2-17).
test release_escrow_input_with_tokens() fail {
  let junk = Output {
    ..escrow_output(event_policy, 2, price),
    value: assets.from_lovelace(price) |> assets.add(stranger, "junk", 1),
  }
  let tx = release_tx(
    [escrow_utxo(event_policy, 1, price), mock_input(102, junk)],
    distributing_event(two_members()),
    happy_outputs(),
  )
  release_ok(tx)
}

test release_member_paid_one_lovelace_less() fail {
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(two_members()),
    [
      key_output(staff_a, 3_000_000),
      key_output(staff_b, 999_999),
      key_output(organizer, 16_000_000),
    ],
  )
  release_ok(tx)
}

test release_organizer_paid_one_lovelace_less() fail {
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(two_members()),
    [
      key_output(staff_a, 3_000_000),
      key_output(staff_b, 1_000_000),
      key_output(organizer, 15_999_999),
    ],
  )
  release_ok(tx)
}

/// A reference input with the event datum but without `E."EVENT"`: the
/// organizer could otherwise point the payouts to a forged staff list.
test release_fake_event_without_the_nft() fail {
  let forged = script_output(
    base.event_script,
    assets.from_lovelace(2_000_000),
    distributing_event([]),
  )
  let tx = Transaction {
    ..release_tx(escrow_batch(1), distributing_event([]), []),
    reference_inputs: [mock_input(901, forged)],
  }
    |> base.with_output(key_output(organizer, price))
  release_ok(tx)
}

/// Sanity check of the negatives above: the same transaction passes with the
/// exact payouts.
test release_two_inputs_exact_payouts() {
  release_ok(
    release_tx(
      escrow_batch(2),
      distributing_event(two_members()),
      happy_outputs(),
    ),
  )
}

/// The executor's wallet input paying the fees (and holding change) is fine.
test release_with_a_wallet_input_for_fees() {
  let tx = release_tx(
    [mock_input(500, key_output(stranger, 5_000_000)), ..escrow_batch(2)],
    distributing_event(two_members()),
    happy_outputs(),
  )
  release_ok(tx)
}

/// An input of another script (here a lot UTxO) next to the batch: that
/// script could count the same payout outputs (double satisfaction).
test release_with_an_input_of_another_script() fail {
  let lot_input = mock_input(
    500,
    script_output(base.lot_script, assets.from_lovelace(2_000_000), Void),
  )
  let tx = release_tx(
    list.concat(escrow_batch(2), [lot_input]),
    distributing_event(two_members()),
    happy_outputs(),
  )
  release_ok(tx)
}

// --- publish -------------------------------------------------------------

test publish_accepts_the_registration() {
  validate_escrow_publish(
    RegisterCredential { credential: Script(escrow_script), deposit: Never },
  )
}

test publish_rejects_a_delegation() {
  !validate_escrow_publish(
    DelegateCredential {
      credential: Script(escrow_script),
      delegate: DelegateVote {
        delegate_representative: certificate.AlwaysAbstain,
      },
    },
  )
}

// ------------------------------------------------------------------ vectors
// Asserted against spec/vectors/escrow.json.

fn sample_escrow_datum() -> EscrowDatum {
  EscrowDatum {
    event_policy,
    buyer: #"04040404040404040404040404040404040404040404040404040404",
    number: 24,
    amount: 10_000_000,
  }
}

test vector_escrow_datum() {
  cbor.serialise(sample_escrow_datum()) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0581c0404040404040404040404040404040404040404040404040404040418181a00989680ff"
}

test vector_escrow_action_release() {
  cbor.serialise(Release) == #"d87980"
}

test vector_escrow_action_refund() {
  cbor.serialise(Refund) == #"d87a80"
}
