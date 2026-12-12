//// Deferred tests of the escrow contract (issue #25): the coverage that the
//// L2.8 PR (`Release`, withdraw-zero) and the L2.9 PR (`Refund`) left out
//// (spec/carrot.md §7.6, §8).
////
//// The shared builders come from `carrot/fixtures/*`; the few local ones are
//// defined below. Validator modules cannot be imported, so the handlers are
//// covered through the functions `validators/escrow.ak` delegates to.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/fuzz
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets
use cardano/certificate.{
  AlwaysAbstain, AuthorizeConstitutionalCommitteeProxy, DelegateBlockProduction,
  DelegateBoth, DelegateCredential, DelegateVote, RegisterAndDelegateCredential,
  RegisterDelegateRepresentative, RegisterStakePool,
  RetireFromConstitutionalCommittee, RetireStakePool, UnregisterCredential,
  UnregisterDelegateRepresentative, UpdateDelegateRepresentative,
}
use cardano/transaction.{
  DatumHash, InlineDatum, Input, NoDatum, Output, Transaction,
}
use carrot/cip68
use carrot/escrow.{
  release_shares, validate_escrow_publish, validate_escrow_spend,
  validate_escrow_withdraw,
}
use carrot/fixtures/base.{
  buyer, drink, escrow_script, event_policy, key_output, lot_script, mock_input,
  mock_ref, organizer, other_policy, platform_pkh, script_output, staff_a,
  staff_b, stranger, tickets_script, with_event_ref, with_output, with_signer,
}
use carrot/fixtures/escrow.{
  cancelled_event, distributing_event, escrow_batch, escrow_output, escrow_utxo,
  price, refund_tx, release_tx, wallet_ticket_utxo,
} as escrow_fixtures
use carrot/fixtures/event.{new_event, staff_list}
use carrot/fixtures/lot as lot_fixtures
use carrot/types.{
  EscrowDatum, EventDatum, Percentage, Refund, Release, StaffMember,
}
use carrot/utils

// ------------------------------------------------------------------ fixtures

/// A script hash with no role in the protocol: "another deployment" of the
/// escrow, or any other script.
const other_script: ScriptHash =
  #"a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9"

fn member(pkh: ByteArray, bp: Int) -> StaffMember {
  StaffMember { pkh, payment: Percentage { bp }, active: True }
}

/// Staff of the happy paths: `staff_a` 15 %, `staff_b` 5 %.
fn two_members() -> List<StaffMember> {
  [member(staff_a, 1500), member(staff_b, 500)]
}

/// Exact payouts of `release_shares(total, event.staff)`: the organizer's
/// first, then one output per member share (including shares of 0).
fn payouts(total: Int, event: EventDatum) -> List<Output> {
  let (shares, organizer_share) = release_shares(total, event.staff)
  [
    key_output(event.organizer, organizer_share),
    ..list.map(shares, fn(Pair(pkh, share)) { key_output(pkh, share) })
  ]
}

/// Payouts of 2 escrow inputs of 10 ADA with `two_members`.
fn happy_outputs() -> List<Output> {
  [
    key_output(staff_a, 3_000_000),
    key_output(staff_b, 1_000_000),
    key_output(organizer, 16_000_000),
  ]
}

/// The withdraw handler with the escrow's own credential.
fn release_ok(tx: Transaction) -> Bool {
  validate_escrow_withdraw(Release, Script(escrow_script), tx)
}

/// The spend handler on input `index` with `Release`.
fn spend_ok(tx: Transaction, index: Int) -> Bool {
  expect Some(input) = list.at(tx.inputs, index)
  expect InlineDatum(raw) = input.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Release, input.output_reference, tx)
}

/// Every script a `Release` tx runs: the spend of each escrow input and the
/// withdraw-zero.
fn all_scripts_ok(tx: Transaction) -> Bool {
  and {
    list.all(
      list.indexed_map(tx.inputs, fn(i, input) { (i, input) }),
      fn((i, input)) {
        if input.output.address.payment_credential == Script(escrow_script) {
          spend_ok(tx, i)
        } else {
          True
        }
      },
    ),
    release_ok(tx),
  }
}

/// `output` with the given stake credential.
fn staked(output: Output, stake: address.Credential) -> Output {
  Output {
    ..output,
    address: Address { ..output.address, stake_credential: Some(Inline(stake)) },
  }
}

/// An escrow input at `escrow_script` whose datum says `amount` but holds
/// `lovelace` (D-8: the release counts the lovelace).
fn escrow_with_amount(number: Int, lovelace: Int, amount: Int) -> Input {
  mock_input(
    100 + number,
    script_output(
      escrow_script,
      assets.from_lovelace(lovelace),
      EscrowDatum {
        event_policy,
        buyer: #"04040404040404040404040404040404040404040404040404040404",
        number,
        amount,
      },
    ),
  )
}

/// The executor's wallet input for fees.
fn fee_input() -> Input {
  mock_input(500, key_output(stranger, 5_000_000))
}

/// The 2-input happy `Release` plus `extra` as one more input.
fn release_with_input(extra: Input) -> Transaction {
  release_tx(
    list.concat(escrow_batch(2), [extra]),
    distributing_event(two_members()),
    happy_outputs(),
  )
}

/// The 2-input happy `Release` plus `extra` as a third escrow-address input,
/// paying for 3 inputs of 10 ADA: the only thing that can make it fail is
/// `extra` itself, not the payouts.
fn release_with_third_escrow(extra: Input) -> Transaction {
  release_tx(
    list.concat(escrow_batch(2), [extra]),
    distributing_event(two_members()),
    [
      key_output(staff_a, 4_500_000),
      key_output(staff_b, 1_500_000),
      key_output(organizer, 24_000_000),
    ],
  )
}

// --- spend ---------------------------------------------------------------

/// The spent escrow input is not the first one: the handler finds its own
/// input by reference, not by position.
test spend_release_own_input_after_a_wallet_input() {
  let tx = release_tx(
    [fee_input(), ..escrow_batch(2)],
    distributing_event(two_members()),
    happy_outputs(),
  )
  and {
    spend_ok(tx, 1),
    spend_ok(tx, 2),
  }
}

/// The spend demands the withdrawal from **its own** script hash: an escrow
/// deployed under another hash is not authorized by `escrow_script`'s
/// withdrawal.
test spend_release_at_another_script_with_the_escrow_withdrawal() fail {
  let foreign = mock_input(
    101,
    Output {
      ..escrow_output(event_policy, 1, price),
      address: address.from_script(other_script),
    },
  )
  spend_ok(release_tx([foreign], distributing_event([]), []), 0)
}

test spend_release_at_another_script_with_its_own_withdrawal() {
  let foreign = mock_input(
    101,
    Output {
      ..escrow_output(event_policy, 1, price),
      address: address.from_script(other_script),
    },
  )
  let tx = Transaction {
    ..release_tx([foreign], distributing_event([]), []),
    withdrawals: [Pair(Script(other_script), 0)],
  }
  spend_ok(tx, 0)
}

/// The own reference is not among the inputs.
test spend_release_own_ref_not_spent() fail {
  let tx = release_tx(escrow_batch(1), distributing_event([]), [])
  validate_escrow_spend(
    EscrowDatum {
      event_policy,
      buyer: #"04040404040404040404040404040404040404040404040404040404",
      number: 7,
      amount: price,
    },
    Release,
    mock_ref(999),
    tx,
  )
}

// --- withdraw Release: happy paths ----------------------------------------

/// 40 escrow inputs + the executor's wallet input, 10 members of 5 %: the
/// 40 spends and the withdraw pass (functional twin of
/// `composition.release_budget_40_inputs_10_staff`). Total 400 ADA: 20 ADA per
/// member, 200 ADA to the organizer.
test release_40_inputs_functional() {
  let event = distributing_event(staff_list(10, 500))
  let (shares, organizer_share) = release_shares(40 * price, event.staff)
  let tx = release_tx(
    [fee_input(), ..escrow_batch(40)],
    event,
    payouts(40 * price, event),
  )
  and {
    organizer_share == 200_000_000,
    list.all(shares, fn(Pair(_, share)) { share == 20_000_000 }),
    list.length(tx.inputs) == 41,
    all_scripts_ok(tx),
  }
}

/// Same 40 inputs, the last member paid one lovelace less.
test release_40_inputs_one_member_short() {
  let event = distributing_event(staff_list(10, 500))
  let outputs = list.indexed_map(
    payouts(40 * price, event),
    fn(i, output) {
      if i == 10 {
        Output {
          ..output,
          value: assets.from_lovelace(assets.lovelace_of(output.value) - 1),
        }
      } else {
        output
      }
    },
  )
  !release_ok(release_tx([fee_input(), ..escrow_batch(40)], event, outputs))
}

/// Σ bp = 10 000 (60 % + 40 %): the organizer's share is 0 and the tx needs no
/// output to them.
test release_full_staff_organizer_gets_zero() {
  let staff = [member(staff_a, 6000), member(staff_b, 4000)]
  let (shares, organizer_share) = release_shares(2 * price, staff)
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(staff),
    [key_output(staff_a, 12_000_000), key_output(staff_b, 8_000_000)],
  )
  and {
    organizer_share == 0,
    shares == [Pair(staff_a, 12_000_000), Pair(staff_b, 8_000_000)],
    release_ok(tx),
  }
}

/// Σ bp = 10 000 with 10 members of 10 % and a total that does not divide
/// evenly: the organizer gets only the rounding remainder.
test release_full_staff_rounding_goes_to_the_organizer() {
  let staff = staff_list(10, 1000)
  let total = 2 * price + 9
  let (shares, organizer_share) = release_shares(total, staff)
  let tx = release_tx(
    [
      escrow_utxo(event_policy, 1, price + 9),
      escrow_utxo(event_policy, 2, price),
    ],
    distributing_event(staff),
    payouts(total, distributing_event(staff)),
  )
  and {
    organizer_share == 9,
    list.all(shares, fn(Pair(_, share)) { share == 2_000_000 }),
    release_ok(tx),
  }
}

/// A member at 0 %: their share is 0 and they need no output.
test release_member_at_zero_percent() {
  let staff = [member(staff_a, 1500), member(staff_b, 0)]
  let (shares, organizer_share) = release_shares(2 * price, staff)
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(staff),
    [key_output(staff_a, 3_000_000), key_output(organizer, 17_000_000)],
  )
  and {
    shares == [Pair(staff_a, 3_000_000), Pair(staff_b, 0)],
    organizer_share == 17_000_000,
    release_ok(tx),
  }
}

/// The 0 % member's 0 does not lower anyone else's requirement.
test release_member_at_zero_percent_organizer_short() {
  let staff = [member(staff_a, 1500), member(staff_b, 0)]
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(staff),
    [key_output(staff_a, 3_000_000), key_output(organizer, 16_999_999)],
  )
  !release_ok(tx)
}

/// `release_shares` returns the members' shares in staff order (the API the
/// off-chain code mirrors, §8).
test release_shares_keep_the_staff_order() {
  let staff = [
    member(staff_b, 500),
    member(staff_a, 1500),
    member(stranger, 100),
  ]
  let (shares, _) = release_shares(price, staff)
  shares == [
    Pair(staff_b, 500_000), Pair(staff_a, 1_500_000), Pair(stranger, 100_000),
  ]
}

/// A release of another event (`other_policy`): the event is read from the
/// batch's datums, not a fixed policy.
test release_of_another_event() {
  let event = EventDatum {
    ..distributing_event(two_members()),
    event_policy: other_policy,
  }
  let tx = release_tx(
    [escrow_utxo(other_policy, 1, price), escrow_utxo(other_policy, 2, price)],
    event,
    happy_outputs(),
  )
  release_ok(tx)
}

/// The other event's batch with `event_policy`'s event `OnSale` as a second
/// reference input: only the batch's event counts.
test release_of_another_event_ignores_the_test_event() {
  let event = EventDatum {
    ..distributing_event(two_members()),
    event_policy: other_policy,
  }
  let tx = release_tx(
    [escrow_utxo(other_policy, 1, price), escrow_utxo(other_policy, 2, price)],
    event,
    happy_outputs(),
  )
    |> with_event_ref(
        EventDatum { ..distributing_event([]), status: types.OnSale },
      )
  release_ok(tx)
}

/// The withdraw handler works on the credential it is given: a batch at
/// another script hash with that hash's credential passes.
test release_at_another_script_with_its_credential() {
  let at_other = fn(input: Input) {
    Input {
      ..input,
      output: Output {
        ..input.output,
        address: address.from_script(other_script),
      },
    }
  }
  let tx = release_tx(
    list.map(escrow_batch(2), at_other),
    distributing_event(two_members()),
    happy_outputs(),
  )
  validate_escrow_withdraw(Release, Script(other_script), tx)
}

/// An escrow input with a stake credential still counts (ins = any stake
/// credential, §7.6): its 10 ADA enter the total.
test release_escrow_input_with_a_stake_credential_counts() {
  let staked_escrow = mock_input(
    102,
    staked(escrow_output(event_policy, 2, price), VerificationKey(stranger)),
  )
  let tx = release_tx(
    [escrow_utxo(event_policy, 1, price), staked_escrow],
    distributing_event(two_members()),
    happy_outputs(),
  )
  release_ok(tx)
}

/// ...and its lovelace is required: paying as if only one input counted fails.
test release_escrow_input_with_a_stake_credential_is_not_skipped() {
  let staked_escrow = mock_input(
    102,
    staked(escrow_output(event_policy, 2, price), VerificationKey(stranger)),
  )
  let tx = release_tx(
    [escrow_utxo(event_policy, 1, price), staked_escrow],
    distributing_event(two_members()),
    [
      key_output(staff_a, 1_500_000),
      key_output(staff_b, 500_000),
      key_output(organizer, 8_000_000),
    ],
  )
  !release_ok(tx)
}

/// D-8: the total is the lovelace held, not the datum's `amount`. Datum says
/// 100 ADA, the UTxO holds 10 ADA: payouts of 10 ADA pass.
test release_total_is_the_lovelace_not_a_larger_amount() {
  let tx = release_tx(
    [escrow_with_amount(1, price, 100_000_000)],
    distributing_event(two_members()),
    [
      key_output(staff_a, 1_500_000),
      key_output(staff_b, 500_000),
      key_output(organizer, 8_000_000),
    ],
  )
  release_ok(tx)
}

/// D-8: datum says 1 ADA, the UTxO holds 10 ADA: payouts of 1 ADA fail.
test release_total_is_the_lovelace_not_a_smaller_amount() {
  let tx = release_tx(
    [escrow_with_amount(1, price, 1_000_000)],
    distributing_event(two_members()),
    [
      key_output(staff_a, 150_000),
      key_output(staff_b, 50_000),
      key_output(organizer, 800_000),
    ],
  )
  !release_ok(tx)
}

/// Overpaying is fine (`≥`, EC-L2-19: the executor may top up a share below
/// the min-UTxO).
test release_overpaid_shares_pass() {
  let tx = release_tx(
    escrow_batch(2),
    distributing_event(two_members()),
    [
      key_output(staff_a, 3_000_000),
      key_output(staff_b, 1_500_000),
      key_output(organizer, 16_000_000),
    ],
  )
  release_ok(tx)
}

// --- withdraw Release: negatives ----------------------------------------

/// No escrow input at all: only the executor's wallet input.
test release_without_escrow_inputs() fail {
  release_ok(release_tx([fee_input()], distributing_event([]), []))
}

/// No input at all.
test release_with_no_inputs() fail {
  release_ok(release_tx([], distributing_event([]), []))
}

/// The withdraw handler run with a key credential.
test release_with_a_key_credential() fail {
  validate_escrow_withdraw(
    Release,
    VerificationKey(stranger),
    release_tx(
      escrow_batch(2),
      distributing_event(two_members()),
      happy_outputs(),
    ),
  )
}

/// `withdraw` with `Refund` always fails (§7.6).
test withdraw_refund_is_rejected() {
  !validate_escrow_withdraw(
    Refund,
    Script(escrow_script),
    release_tx(
      escrow_batch(2),
      distributing_event(two_members()),
      happy_outputs(),
    ),
  )
}

/// An escrow input without datum, with a datum hash, or with an inline datum
/// that is not an `EscrowDatum` (EC-L2-17: L3 discards junk).
/// Sanity check of the three negatives below: a valid third escrow input
/// passes with the same payouts.
test release_with_a_valid_third_escrow() {
  release_ok(release_with_third_escrow(escrow_utxo(event_policy, 3, price)))
}

test release_escrow_input_without_datum() fail {
  release_ok(
    release_with_third_escrow(
      mock_input(
        103,
        Output { ..escrow_output(event_policy, 3, price), datum: NoDatum },
      ),
    ),
  )
}

test release_escrow_input_with_a_datum_hash() fail {
  release_ok(
    release_with_third_escrow(
      mock_input(
        103,
        Output {
          ..escrow_output(event_policy, 3, price),
          datum: DatumHash(
            #"00000000000000000000000000000000000000000000000000000000",
          ),
        },
      ),
    ),
  )
}

test release_escrow_input_with_a_foreign_datum() fail {
  release_ok(
    release_with_third_escrow(
      mock_input(
        103,
        script_output(escrow_script, assets.from_lovelace(price), Void),
      ),
    ),
  )
}

/// The batch's event is `Distributing` but the reference input is missing.
test release_without_the_event_ref() fail {
  let tx = Transaction {
    ..release_tx(
      escrow_batch(2),
      distributing_event(two_members()),
      happy_outputs(),
    ),
    reference_inputs: [],
  }
  release_ok(tx)
}

// --- withdraw Release: inputs of other scripts (option a, hallazgo L2.8) ---

/// A ticket UTxO (tickets script, `E.222(24)`) next to the batch.
test release_with_a_tickets_input() fail {
  let ticket = mock_input(
    600,
    script_output(
      tickets_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, cip68.user_token_name(24), 1),
      Void,
    ),
  )
  release_ok(release_with_input(ticket))
}

/// A lot UTxO next to the batch, placed first.
test release_with_a_lot_input_first() fail {
  let lot = mock_input(
    600,
    script_output(
      lot_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, cip68.lot_token_name, 1),
      Void,
    ),
  )
  release_ok(
    release_tx(
      [lot, ..escrow_batch(2)],
      distributing_event(two_members()),
      happy_outputs(),
    ),
  )
}

/// Another script whose stake credential is the escrow's own: the payment
/// credential decides, so it is neither an escrow input nor a wallet input.
test release_with_a_script_input_staked_to_the_escrow() fail {
  let foreign = mock_input(
    600,
    staked(key_output(stranger, 2_000_000), Script(escrow_script)),
  )
  let foreign = Input {
    ..foreign,
    output: Output {
      ..foreign.output,
      address: Address {
        ..foreign.output.address,
        payment_credential: Script(other_script),
      },
    },
  }
  release_ok(release_with_input(foreign))
}

/// Another script's input with no datum (Plutus V3 can spend it).
test release_with_a_script_input_without_datum() fail {
  let foreign = mock_input(
    600,
    Output {
      address: address.from_script(other_script),
      value: assets.from_lovelace(2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  )
  release_ok(release_with_input(foreign))
}

/// Another script's input holding ADA only and an `EscrowDatum` of the same
/// event: it looks like an escrow UTxO but is not at the escrow address.
test release_with_a_lookalike_escrow_input() fail {
  let lookalike = mock_input(
    600,
    Output {
      ..escrow_output(event_policy, 3, price),
      address: address.from_script(other_script),
    },
  )
  release_ok(release_with_input(lookalike))
}

/// Wallet inputs are fine whatever their stake credential (even the escrow's
/// script credential) or datum: the payment credential decides.
test release_with_a_wallet_input_staked_to_a_script() {
  release_ok(
    release_with_input(
      mock_input(
        600,
        staked(key_output(stranger, 2_000_000), Script(escrow_script)),
      ),
    ),
  )
}

test release_with_a_wallet_input_with_an_inline_datum() {
  release_ok(
    release_with_input(
      mock_input(
        600,
        Output { ..key_output(stranger, 2_000_000), datum: InlineDatum(Void) },
      ),
    ),
  )
}

// --- publish -------------------------------------------------------------

/// Any delegate.
fn pool() -> ByteArray {
  #"0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"
}

test publish_rejects_the_unregistration() {
  !validate_escrow_publish(
    UnregisterCredential { credential: Script(escrow_script), refund: Never },
  )
}

/// Register + delegate in one certificate is a delegation (EC-L2-21).
test publish_rejects_register_and_delegate() {
  !validate_escrow_publish(
    RegisterAndDelegateCredential {
      credential: Script(escrow_script),
      delegate: DelegateBlockProduction { stake_pool: pool() },
      deposit: 2_000_000,
    },
  )
}

test publish_rejects_every_other_certificate() {
  let escrow = Script(escrow_script)
  let others = [
    DelegateCredential {
      credential: escrow,
      delegate: DelegateBlockProduction { stake_pool: pool() },
    },
    DelegateCredential {
      credential: escrow,
      delegate: DelegateBoth {
        stake_pool: pool(),
        delegate_representative: AlwaysAbstain,
      },
    },
    RegisterDelegateRepresentative {
      delegate_representative: escrow,
      deposit: 500_000_000,
    },
    UpdateDelegateRepresentative { delegate_representative: escrow },
    UnregisterDelegateRepresentative {
      delegate_representative: escrow,
      refund: 500_000_000,
    },
    RegisterStakePool { stake_pool: pool(), vrf: pool() },
    RetireStakePool { stake_pool: pool(), at_epoch: 10 },
    AuthorizeConstitutionalCommitteeProxy {
      constitutional_committee_member: escrow,
      proxy: escrow,
    },
    RetireFromConstitutionalCommittee {
      constitutional_committee_member: escrow,
    },
  ]
  list.all(others, fn(c) { !validate_escrow_publish(c) })
}

test publish_rejects_a_vote_delegation_to_a_drep() {
  !validate_escrow_publish(
    DelegateCredential {
      credential: Script(escrow_script),
      delegate: DelegateVote {
        delegate_representative: certificate.Registered(
          VerificationKey(stranger),
        ),
      },
    },
  )
}

// ------------------------------------------------------------------ Refund
// spec/carrot.md §7.6 (Refund) [D-2]: the refund follows the ticket. Deferred
// list of #25, section L2.9. The escrow of ticket `n` is input
// `mock_ref(100 + n)`.

/// The spend handler with `Refund` on `escrow`, with the datum it holds.
fn refund_of(tx: Transaction, escrow: Input) -> Bool {
  expect InlineDatum(raw) = escrow.output.datum
  expect datum: EscrowDatum = raw
  validate_escrow_spend(datum, Refund, escrow.output_reference, tx)
}

fn escrow_of(n: Int) -> Input {
  escrow_utxo(event_policy, n, price)
}

/// Ticket `n` at the tickets script (`E.222(n)` and 2 vouchers, the primary
/// sale's datum), as input `mock_ref(index)`.
fn ticket_utxo(index: Int, n: Int) -> Input {
  mock_input(
    index,
    script_output(
      tickets_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, cip68.user_token_name(n), 1)
        |> assets.add(event_policy, drink, 2),
      lot_fixtures.ticket_datum(new_event(100, 1, []), n, buyer),
    ),
  )
}

/// A wallet input of `buyer` holding `value`, as input `mock_ref(index)`.
fn wallet_with(index: Int, value: assets.Assets) -> Input {
  mock_input(index, Output { ..key_output(buyer, 0), value })
}

/// The refund of ticket 7 with the 222 from `buyer`'s wallet.
fn wallet_refund_tx() -> Transaction {
  refund_tx(
    [escrow_of(7), wallet_ticket_utxo(500, event_policy, 7)],
    cancelled_event(),
  )
}

/// The holder spends the ticket UTxO with `Withdraw` (its 222 goes to the
/// wallet) next to the escrow: the ticket input counts as "another input
/// holding the 222". Unit twin of
/// `composition.refund_withdraw_and_burn_in_one_tx`.
test refund_with_the_222_in_a_ticket_utxo_spent_with_withdraw() {
  let tx = refund_tx([escrow_of(7), ticket_utxo(0, 7)], cancelled_event())
    |> with_output(
        Output {
          ..key_output(buyer, 0),
          value: assets.from_lovelace(12_000_000)
            |> assets.add(event_policy, cip68.user_token_name(7), 1)
            |> assets.add(event_policy, drink, 2),
        },
      )
    |> with_signer(buyer)
  refund_of(tx, escrow_of(7))
}

/// Two escrows of the same event, each with its own 222: both refunds pass.
test refund_two_escrows_with_their_two_222() {
  let tx = refund_tx(
    [
      escrow_of(7),
      escrow_of(8),
      wallet_ticket_utxo(500, event_policy, 7),
      wallet_ticket_utxo(501, event_policy, 8),
    ],
    cancelled_event(),
  )
  refund_of(tx, escrow_of(7)) && refund_of(tx, escrow_of(8))
}

/// Two escrows with a single 222 (of ticket 7): the escrow of ticket 8 is not
/// refunded; each spend looks for the 222 of **its** number.
test refund_two_escrows_with_one_222() {
  let tx = refund_tx(
    [escrow_of(7), escrow_of(8), wallet_ticket_utxo(500, event_policy, 7)],
    cancelled_event(),
  )
  refund_of(tx, escrow_of(7)) && !refund_of(tx, escrow_of(8))
}

/// Anyone can send the escrow address a UTxO with a forged `EscrowDatum` of
/// the same number. The holder of the 222 refunds both: the forged one is a
/// donation of whoever paid for it, nobody else loses anything (documented
/// behaviour, hallazgos L2.9).
test refund_forged_escrow_of_the_same_number_is_a_donation() {
  let forged = mock_input(300, escrow_output(event_policy, 7, 3_000_000))
  let tx = refund_tx(
    [escrow_of(7), forged, wallet_ticket_utxo(500, event_policy, 7)],
    cancelled_event(),
  )
  refund_of(tx, escrow_of(7)) && refund_of(tx, forged)
}

/// Another policy's event, cancelled, as reference input next to the escrow's
/// own event `OnSale`: only the event of `datum.event_policy` counts.
test refund_cancelled_event_of_another_policy_and_own_on_sale() {
  let tx = refund_tx(
    [escrow_of(7), wallet_ticket_utxo(500, event_policy, 7)],
    new_event(100, 1, []),
  )
    |> with_event_ref(
        EventDatum { ..cancelled_event(), event_policy: other_policy },
      )
  !refund_of(tx, escrow_of(7))
}

/// The escrow of another event Q, Q cancelled and its 222: the policy comes
/// from the escrow's datum, both for the event and for the 222.
test refund_of_another_event() {
  let escrow = escrow_utxo(other_policy, 7, price)
  let tx = refund_tx(
    [escrow, wallet_ticket_utxo(500, other_policy, 7)],
    EventDatum { ..cancelled_event(), event_policy: other_policy },
  )
  refund_of(tx, escrow)
}

/// ...and with that other event as the only reference input there is no event
/// of `datum.event_policy` at all.
test refund_only_a_cancelled_event_of_another_policy() fail {
  let tx = refund_tx(
    [escrow_of(7), wallet_ticket_utxo(500, event_policy, 7)],
    EventDatum { ..cancelled_event(), event_policy: other_policy },
  )
  refund_of(tx, escrow_of(7))
}

/// The holder's input has two copies of the 222 (they cannot exist on-chain,
/// but the rule only asks that the input holds it): passes.
test refund_with_two_copies_of_the_222() {
  let tx = refund_tx(
    [
      escrow_of(7),
      wallet_with(
        500,
        assets.from_lovelace(2_000_000)
          |> assets.add(event_policy, cip68.user_token_name(7), 2),
      ),
    ],
    cancelled_event(),
  )
  refund_of(tx, escrow_of(7))
}

/// The 222 next to other tokens (vouchers, another ticket, another policy).
test refund_with_the_222_next_to_other_tokens() {
  let tx = refund_tx(
    [
      escrow_of(7),
      wallet_with(
        500,
        assets.from_lovelace(2_000_000)
          |> assets.add(event_policy, cip68.user_token_name(7), 1)
          |> assets.add(event_policy, cip68.user_token_name(8), 1)
          |> assets.add(event_policy, drink, 3)
          |> assets.add(other_policy, "junk", 5),
      ),
    ],
    cancelled_event(),
  )
  refund_of(tx, escrow_of(7))
}

/// Outputs are the holder's choice: everything to a stranger and the
/// platform, nothing to the owner nor to the escrow's `buyer`.
test refund_with_arbitrary_outputs() {
  let tx = wallet_refund_tx()
    |> with_output(key_output(stranger, 9_000_000))
    |> with_output(key_output(platform_pkh, 1_000_000))
  refund_of(tx, escrow_of(7))
}

/// ...and with no output at all.
test refund_without_outputs() {
  let tx = wallet_refund_tx()
  tx.outputs == [] && refund_of(tx, escrow_of(7))
}

/// `Refund` of ticket 7 next to a `Release` batch (tickets 1 and 2), the 222
/// of ticket 7 in the wallet, paying the release of the 3 escrows.
fn refund_and_release_tx(event: EventDatum) -> Transaction {
  release_tx(
    [
      escrow_of(7),
      ..list.concat(escrow_batch(2), [wallet_ticket_utxo(500, event_policy, 7)])
    ],
    event,
    payouts(3 * price, event),
  )
}

/// With the event cancelled the refund passes, but the release cannot:
/// `Release` demands `Distributing` (one `EVENT`, one status).
test refund_and_release_in_one_tx_cancelled() fail {
  let tx = refund_and_release_tx(cancelled_event())
  refund_of(tx, escrow_of(7)) && release_ok(tx)
}

/// With the event distributing the release would pass, but the refund does
/// not.
test refund_and_release_in_one_tx_distributing() {
  let tx = refund_and_release_tx(distributing_event(two_members()))
  release_ok(tx) && !refund_of(tx, escrow_of(7))
}

/// The 222 in an input locked by another script (here a lot address): the
/// rule asks for any input other than the escrow itself.
test refund_with_the_222_in_an_input_of_another_script() {
  let elsewhere = mock_input(
    500,
    script_output(
      lot_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(event_policy, cip68.user_token_name(7), 1),
      Void,
    ),
  )
  refund_of(
    refund_tx([escrow_of(7), elsewhere], cancelled_event()),
    escrow_of(7),
  )
}

// ------------------------------------------------------------------ properties

/// Staff of 0..10 members, each with 0..1000 bp (so Σ bp ≤ 10 000, the bound
/// `CreateEvent` enforces) and a random `active` flag; distinct keys.
fn staff_fuzzer() -> Fuzzer<List<StaffMember>> {
  fuzz.map(
    fuzz.list_between(fuzz.both(fuzz.int_between(0, 1000), fuzz.bool()), 0, 10),
    fn(entries) {
      list.indexed_map(
        entries,
        fn(i, (bp, active)) {
          StaffMember {
            pkh: bytearray.push(
              #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0",
              i,
            ),
            payment: Percentage { bp },
            active,
          }
        },
      )
    },
  )
}

/// §8: `Σ shares + organizer_share == total`, every share `≥ 0` and equal to
/// `total × bp / BP`, one share per active member and none for the absent.
test prop_release_shares_conserve_the_total(
  (total, staff) via fuzz.both(
    fuzz.int_between(0, 100_000_000_000_000),
    staff_fuzzer(),
  ),
) {
  let (shares, organizer_share) = release_shares(total, staff)
  let active = list.filter(staff, fn(s) { s.active })
  let sum = list.foldl(shares, 0, fn(Pair(_, share), acc) { acc + share })
  fuzz.label_when(
    list.length(active) < list.length(staff),
    @"with absent",
    @"all active",
  )
  and {
    sum + organizer_share == total,
    organizer_share >= 0,
    list.all(shares, fn(Pair(_, share)) { share >= 0 }),
    list.length(shares) == list.length(active),
    list.all(
      list.zip(shares, active),
      fn((Pair(pkh, share), s)) {
        let Percentage { bp } = s.payment
        pkh == s.pkh && share == total * bp / utils.bp
      },
    ),
  }
}

/// 1..4 escrow inputs of random lovelace and random staff: the exact payouts
/// pass and paying the organizer one lovelace less fails (whenever they are
/// owed something).
test prop_release_exact_payouts(
  (lovelaces, staff) via fuzz.both(
    fuzz.list_between(fuzz.int_between(2_000_000, 1_000_000_000), 1, 4),
    staff_fuzzer(),
  ),
) {
  let inputs = list.indexed_map(
    lovelaces,
    fn(i, l) { escrow_utxo(event_policy, i + 1, l) },
  )
  let total = list.foldl(lovelaces, 0, fn(l, acc) { acc + l })
  let event = distributing_event(staff)
  let exact = payouts(total, event)
  let (_, organizer_share) = release_shares(total, staff)
  expect [organizer_output, ..rest] = exact
  let short = [
    Output {
      ..organizer_output,
      value: assets.from_lovelace(organizer_share - 1),
    },
    ..rest
  ]
  and {
    release_ok(release_tx(inputs, event, exact)),
    organizer_share == 0 || !release_ok(release_tx(inputs, event, short)),
  }
}

/// For any `n ≠ m`, the 222 of ticket `m` never unlocks the escrow of ticket
/// `n`; the 222 of `n` does.
test prop_refund_needs_the_222_of_its_own_number(
  (n, m) via fuzz.both(
    fuzz.int_between(1, 1_000_000),
    fuzz.int_between(1, 1_000_000),
  ),
) {
  let with_222 = fn(k) {
    refund_tx(
      [escrow_of(n), wallet_ticket_utxo(500, event_policy, k)],
      cancelled_event(),
    )
  }
  fuzz.label_when(n == m, @"same number", @"another number")
  and {
    refund_of(with_222(n), escrow_of(n)),
    n == m || !refund_of(with_222(m), escrow_of(n)),
  }
}

/// The same property where `m` is a near neighbour of `n` (`n ± 1..9`, and
/// `10·n`, which shares the decimal prefix): the most likely confusions.
test prop_refund_222_of_a_neighbour_number(
  (n, delta) via fuzz.both(
    fuzz.int_between(1, 1_000_000),
    fuzz.int_between(1, 9),
  ),
) {
  let refund_with = fn(k) {
    refund_of(
      refund_tx(
        [escrow_of(n), wallet_ticket_utxo(500, event_policy, k)],
        cancelled_event(),
      ),
      escrow_of(n),
    )
  }
  and {
    !refund_with(n + delta),
    n - delta < 1 || !refund_with(n - delta),
    !refund_with(10 * n),
  }
}
