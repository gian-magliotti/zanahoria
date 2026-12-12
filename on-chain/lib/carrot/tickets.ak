//// Tickets contract (spec/carrot.md §7.4): custody of the CIP-68 222 token
//// and its vouchers, owned through `TicketDatum.owner`.
////
//// `validators/tickets.ak` is a thin wrapper around `validate_tickets`, which
//// lives here so that composition tests can run it next to the other scripts
//// of the same transaction.
////
//// Building blocks for every branch:
////   - `own_ticket`: the spent input, which must hold `E.222(d.number)`;
////   - `ticket_continuation`: the single output holding that 222, with the
////     common continuation checks of §7.0 and its datum decoded;
////   - `same_tokens`: the continuation keeps the non-ADA value unchanged;
////   - `single_ticket_input`: the spent ticket is the only input at the
////     tickets script (X-9).
//// `List`/`Unlist` (L2.4), `BuyResale` (L2.5) and `Redeem` (L2.6, with
//// `redeem_staff`) are built from them; `Withdraw` (L2.7) only needs
//// `own_ticket`: the 222 leaves the contract, so there is no continuation.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/fuzz
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  DatumHash, InlineDatum, NoDatum, Output, OutputReference, Transaction,
}
use carrot/cip68
use carrot/fixtures/base.{
  buyer, distribution_date, drink, event_date, event_policy, food, merch,
  mock_input, mock_ref, mock_tx, organizer, other_policy, sample_config,
  script_output, settings_name, settings_policy, staff_a, staff_b, stranger,
  tickets_script, with_event_ref, with_input, with_mint, with_output,
  with_settings, with_signer, with_validity,
}
use carrot/fixtures/event.{new_event}
use carrot/platform
use carrot/types.{
  BuyResale, Cancelled, Currency, Distributing, EventDatum, OnSale, Percentage,
  PlatformConfig, Redeem, StaffMember, TicketAction, TicketDatum, Unlist,
  Withdraw,
}
use carrot/utils

/// Entry point of the `tickets` validator: dispatches on the redeemer.
/// `settings_policy` and `settings_name` are the validator parameters.
pub fn validate_tickets(
  settings_policy: PolicyId,
  settings_name: AssetName,
  datum: TicketDatum,
  redeemer: TicketAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    types.List { price } ->
      validate_list(settings_policy, settings_name, datum, price, own_ref, tx)
    Unlist -> validate_unlist(datum, own_ref, tx)
    BuyResale { buyer: new_owner } ->
      validate_buy_resale(
        settings_policy,
        settings_name,
        datum,
        new_owner,
        own_ref,
        tx,
      )
    Redeem { code, amount } -> validate_redeem(datum, code, amount, own_ref, tx)
    Withdraw -> validate_withdraw(datum, own_ref, tx)
  }
}

/// The spent output. It must hold exactly one `d.event_policy.222(d.number)`:
/// a UTxO at the address without it (garbage, or a copy of another ticket's
/// datum) can never be spent (EC-L2-05).
pub fn own_ticket(
  datum: TicketDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Output {
  expect Some(input) = transaction.find_input(tx.inputs, own_ref)
  expect
    assets.quantity_of(
      input.output.value,
      datum.event_policy,
      cip68.user_token_name(datum.number),
    ) == 1
  input.output
}

/// Continuation of the ticket (§7.0, §7.4): the single output holding
/// `d.event_policy.222(d.number)`. It must sit at the same address as the
/// spent output (stake credential included), carry an inline datum that
/// decodes as `TicketDatum`, keep the same `reference_script` and not lower
/// the lovelace. Returns the output and its datum; the non-ADA value and the
/// datum fields are checked by each rule.
pub fn ticket_continuation(
  datum: TicketDatum,
  own: Output,
  tx: Transaction,
) -> (Output, TicketDatum) {
  let user_token = cip68.user_token_name(datum.number)
  expect [continuation] = list.filter(
    tx.outputs,
    fn(output) {
      assets.quantity_of(output.value, datum.event_policy, user_token) > 0
    },
  )
  expect InlineDatum(raw) = continuation.datum
  expect new_datum: TicketDatum = raw
  expect continuation.address == own.address
  expect continuation.reference_script == own.reference_script
  expect assets.lovelace_of(continuation.value) >= assets.lovelace_of(own.value)
  (continuation, new_datum)
}

/// "Same value" (§7.4) beyond the lovelace rule of the continuation: the
/// non-ADA value (222 and vouchers) is unchanged.
pub fn same_tokens(own: Output, continuation: Output) -> Bool {
  assets.without_lovelace(continuation.value) == assets.without_lovelace(
    own.value,
  )
}

/// `List{price}` (§7.4, EC-L2-06): signed by the owner, `0 ≤ price ≤
/// max_price`, `before(resale_close)`, the platform is not paused, and the
/// continuation keeps the value with `listed = Some(price)` and every other
/// field unchanged. Re-listing at a new price is allowed.
pub fn validate_list(
  settings_policy: PolicyId,
  settings_name: AssetName,
  datum: TicketDatum,
  price: Int,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let own = own_ticket(datum, own_ref, tx)
  let (continuation, new_datum) = ticket_continuation(datum, own, tx)
  and {
    utils.signed_by(tx, datum.owner),
    price >= 0,
    price <= datum.max_price,
    utils.before(tx.validity_range, datum.resale_close),
    same_tokens(own, continuation),
    new_datum == TicketDatum { ..datum, listed: Some(price) },
    !platform.read_config(tx, settings_policy, settings_name).paused,
  }
}

/// `Unlist` (§7.4, EC-L2-07): signed by the owner, the ticket is listed, and
/// the continuation keeps the value with `listed = None` and every other
/// field unchanged. Never reads Settings and has no deadline, so a pause or
/// `resale_close` never traps a listing (invariant 6).
pub fn validate_unlist(
  datum: TicketDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let own = own_ticket(datum, own_ref, tx)
  let (continuation, new_datum) = ticket_continuation(datum, own, tx)
  and {
    utils.signed_by(tx, datum.owner),
    datum.listed != None,
    same_tokens(own, continuation),
    new_datum == TicketDatum { ..datum, listed: None },
  }
}

/// The spent ticket is the only input at the tickets script (same payment
/// credential, whatever the stake part) [X-9]: a payment checked by
/// `BuyResale` (or a voucher burn checked by `Redeem`) can never be counted
/// for two tickets.
pub fn single_ticket_input(own: Output, tx: Transaction) -> Bool {
  list.count(
    tx.inputs,
    fn(input) {
      input.output.address.payment_credential == own.address.payment_credential
    },
  ) == 1
}

/// `resale_fees(t)` (§8): `(organizer, platform)`, both on `original_price`,
/// never on the resale price [D-4]. Floor division, in lovelace.
pub fn resale_fees(datum: TicketDatum, config: PlatformConfig) -> (Int, Int) {
  (
    datum.original_price * datum.resale_fee / utils.bp,
    datum.original_price * config.resale_fee_bp / utils.bp,
  )
}

/// `BuyResale{buyer}` (§7.4, D-4, D-5, X-9, EC-L2-08/09): the ticket is
/// listed at `price`, `before(resale_close)`, it is the only input at the
/// tickets script, and the continuation keeps the value with `owner = buyer`,
/// `listed = None` and every other field unchanged. Payments, aggregated per
/// PKH (a total of 0 needs no output): the seller (`d.owner`) gets `price`,
/// the organizer and the platform their `resale_fees`. The platform is not
/// paused [D-5]. The event (`event_ref`, authenticated by `E."EVENT"`) is
/// `OnSale`: once it is cancelled, a listed ticket cannot be bought for less
/// than the refund it now carries (D-2) and refunded in the same tx (L2.10).
/// The tx is also before the event's own `event_date`, not only the datum's
/// `resale_close`: a 222 re-deposited with a forged datum after `Withdraw`
/// (EC-L2-14: only after `withdraw_from ≥ event_date` or with the event
/// cancelled) can never be resold.
/// `buyer` does not sign: whoever pays chooses the new owner.
pub fn validate_buy_resale(
  settings_policy: PolicyId,
  settings_name: AssetName,
  datum: TicketDatum,
  new_owner: VerificationKeyHash,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  when datum.listed is {
    None -> False
    Some(price) -> {
      let own = own_ticket(datum, own_ref, tx)
      let (continuation, new_datum) = ticket_continuation(datum, own, tx)
      let event = utils.event_ref(tx, datum.event_policy)
      and {
        utils.before(tx.validity_range, datum.resale_close),
        event.status == OnSale,
        utils.before(tx.validity_range, event.event_date),
        single_ticket_input(own, tx),
        same_tokens(own, continuation),
        new_datum == TicketDatum { ..datum, owner: new_owner, listed: None },
        {
          let config = platform.read_config(tx, settings_policy, settings_name)
          let (organizer_fee, platform_fee) = resale_fees(datum, config)
          and {
            utils.payments_ok(
              tx.outputs,
              [
                Pair(datum.owner, price),
                Pair(datum.organizer, organizer_fee),
                Pair(config.platform_pkh, platform_fee),
              ],
            ),
            !config.paused,
          }
        },
      }
    }
  }
}

/// `redeem_staff(ev, owner)` [D-7, EC-L2-11]: some active member of
/// `ev.staff` other than the ticket's owner signed the tx.
pub fn redeem_staff(
  tx: Transaction,
  event: EventDatum,
  owner: VerificationKeyHash,
) -> Bool {
  list.any(
    event.staff,
    fn(member) {
      member.active && member.pkh != owner && utils.signed_by(tx, member.pkh)
    },
  )
}

/// `Redeem{code, amount}` (§7.4, D-7, EC-L2-10/11/12/14, L2.12):
/// `amount > 0`, the ticket holds at least `amount` of
/// `voucher_token_name(code)`, the ticket is not listed, the owner and an
/// active staff member other than the owner sign, the event (`event_ref`,
/// authenticated by `E."EVENT"`, never the ticket datum) is `OnSale` and the
/// tx is before its `distribution_date`, the ticket is the only input at the
/// tickets script (the burn is aggregated), `E`'s mint is exactly
/// `{voucher_token_name(code): -amount}`, and the continuation keeps the
/// datum and the non-ADA value minus `amount` of that type only (the other
/// types stay intact). Never reads Settings (invariant 6).
pub fn validate_redeem(
  datum: TicketDatum,
  code: ByteArray,
  amount: Int,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let own = own_ticket(datum, own_ref, tx)
  let (continuation, new_datum) = ticket_continuation(datum, own, tx)
  let event = utils.event_ref(tx, datum.event_policy)
  let voucher = cip68.voucher_token_name(code)
  and {
    amount > 0,
    assets.quantity_of(own.value, datum.event_policy, voucher) >= amount,
    datum.listed == None,
    utils.signed_by(tx, datum.owner),
    event.status == OnSale,
    utils.before(tx.validity_range, event.distribution_date),
    redeem_staff(tx, event, datum.owner),
    single_ticket_input(own, tx),
    dict.to_pairs(assets.tokens(tx.mint, datum.event_policy)) == [
      Pair(voucher, -amount),
    ],
    assets.without_lovelace(continuation.value) == (
      assets.without_lovelace(own.value)
        |> assets.add(datum.event_policy, voucher, -amount)
    ),
    new_datum == datum,
  }
}

/// `Withdraw` (§7.4, EC-L2-13/14): the owner signs; the tx is after
/// `d.withdraw_from` **or** the event (`event_ref`, authenticated by
/// `E."EVENT"`) is `Cancelled`; and no output whose payment credential is the
/// tickets script (any stake credential) holds `d.event_policy.222(d.number)`,
/// so the ticket leaves the contract instead of rewriting its datum for free.
/// A listed ticket can be withdrawn (the listing ends with it). The event is
/// only read when the date has not been reached, so a late withdraw needs no
/// event reference. Never reads Settings (invariant 6).
pub fn validate_withdraw(
  datum: TicketDatum,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let own = own_ticket(datum, own_ref, tx)
  let user_token = cip68.user_token_name(datum.number)
  and {
    utils.signed_by(tx, datum.owner),
    or {
      utils.after(tx.validity_range, datum.withdraw_from),
      utils.event_ref(tx, datum.event_policy).status == Cancelled,
    },
    !list.any(
      tx.outputs,
      fn(output) {
        output.address.payment_credential == own.address.payment_credential && assets.quantity_of(
          output.value,
          datum.event_policy,
          user_token,
        ) > 0
      },
    ),
  }
}

// ------------------------------------------------------------------- tests
// spec/carrot.md §7.0 (continuation), §7.4, §8, plan L2.4–L2.5,
// EC-L2-05/06/07/08/09.

const number: Int = 24

/// `ticket_price` 10 ADA, `max_resale_surcharge` 20 %, `resale_fee` 5 %.
fn sample_ticket(listed: Option<Int>) -> TicketDatum {
  TicketDatum {
    event_policy,
    number,
    owner: buyer,
    organizer,
    currency: Currency { policy: "", name: "" },
    original_price: 10_000_000,
    max_price: 12_000_000,
    resale_fee: 500,
    resale_close: event_date,
    withdraw_from: distribution_date,
    listed,
  }
}

fn ticket_value() -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(number), 1)
    |> assets.add(event_policy, drink, 2)
}

fn ticket_output(datum: TicketDatum) -> Output {
  script_output(tickets_script, ticket_value(), datum)
}

/// A tx spending the ticket (input 0) with `datum`, a continuation holding
/// `next`, signed by the owner, valid before `resale_close`, Settings not
/// paused.
fn ticket_tx(datum: TicketDatum, next: TicketDatum) -> Transaction {
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_output(ticket_output(next))
    |> with_signer(datum.owner)
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
    |> with_settings(sample_config())
}

fn list_tx(datum: TicketDatum, price: Int) -> Transaction {
  ticket_tx(datum, TicketDatum { ..datum, listed: Some(price) })
}

fn unlist_tx(datum: TicketDatum) -> Transaction {
  ticket_tx(datum, TicketDatum { ..datum, listed: None })
}

fn run_list(datum: TicketDatum, price: Int, tx: Transaction) -> Bool {
  validate_list(settings_policy, settings_name, datum, price, mock_ref(0), tx)
}

fn run_unlist(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_unlist(datum, mock_ref(0), tx)
}

fn with_outputs(tx: Transaction, outputs: List<Output>) -> Transaction {
  Transaction { ..tx, outputs }
}

fn with_inputs_value(tx: Transaction, value: Assets) -> Transaction {
  expect [input] = tx.inputs
  Transaction {
    ..tx,
    inputs: [mock_input(0, Output { ..input.output, value })],
  }
}

/// Replaces the continuation (the only output) by `f(continuation)`.
fn map_continuation(tx: Transaction, f: fn(Output) -> Output) -> Transaction {
  expect [continuation] = tx.outputs
  with_outputs(tx, [f(continuation)])
}

fn without_signers(tx: Transaction) -> Transaction {
  Transaction { ..tx, extra_signatories: [] }
}

/// Drops the Settings UTxO, keeping the other reference inputs (the event).
fn without_settings(tx: Transaction) -> Transaction {
  Transaction {
    ..tx,
    reference_inputs: list.filter(
      tx.reference_inputs,
      fn(input) {
        assets.quantity_of(input.output.value, settings_policy, settings_name) == 0
      },
    ),
  }
}

fn paused_settings(tx: Transaction) -> Transaction {
  without_settings(tx)
    |> with_settings(PlatformConfig { ..sample_config(), paused: True })
}

fn listed_ticket() -> TicketDatum {
  sample_ticket(Some(11_000_000))
}

// --- Continuation (common to every branch with a continuation) ---------------

/// EC-L2-05: garbage (ADA only) carrying a copy of a real ticket datum.
test continuation_garbage_input_ada_only() fail {
  let tx = list_tx(sample_ticket(None), 11_000_000)
    |> with_inputs_value(assets.from_lovelace(2_000_000))
  run_list(sample_ticket(None), 11_000_000, tx)
}

/// EC-L2-05: the input holds the 222 of another ticket (the datum of another
/// entry).
test continuation_input_holds_222_of_another_number() fail {
  let tx = list_tx(sample_ticket(None), 11_000_000)
    |> with_inputs_value(
        assets.from_lovelace(2_000_000)
          |> assets.add(event_policy, cip68.user_token_name(25), 1),
      )
  run_list(sample_ticket(None), 11_000_000, tx)
}

test continuation_input_holds_222_of_another_policy() fail {
  let tx = list_tx(sample_ticket(None), 11_000_000)
    |> with_inputs_value(
        assets.from_lovelace(2_000_000)
          |> assets.add(other_policy, cip68.user_token_name(number), 1),
      )
  run_list(sample_ticket(None), 11_000_000, tx)
}

/// Two copies of the 222 in the spent output (impossible for a real ticket,
/// whose policy mints exactly one).
test continuation_input_holds_two_copies_of_the_222() fail {
  let datum = sample_ticket(None)
  let doubled = ticket_value()
    |> assets.add(event_policy, cip68.user_token_name(number), 1)
  let tx = list_tx(datum, 11_000_000)
    |> with_inputs_value(doubled)
    |> map_continuation(fn(o) { Output { ..o, value: doubled } })
  run_list(datum, 11_000_000, tx)
}

/// Other outputs (change, fees) next to the continuation do not matter.
test continuation_next_to_other_outputs() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> with_output(base.key_output(buyer, 5_000_000))
    |> with_output(
        script_output(tickets_script, assets.from_lovelace(3_000_000), datum),
      )
  run_list(datum, 11_000_000, tx)
}

/// The spent output reference is not among the inputs.
test continuation_own_input_missing() fail {
  validate_list(
    settings_policy,
    settings_name,
    sample_ticket(None),
    11_000_000,
    mock_ref(1),
    list_tx(sample_ticket(None), 11_000_000),
  )
}

test continuation_two_outputs_with_the_222() fail {
  let datum = sample_ticket(None)
  let next = ticket_output(TicketDatum { ..datum, listed: Some(11_000_000) })
  let tx = list_tx(datum, 11_000_000) |> with_output(next)
  run_list(datum, 11_000_000, tx)
}

/// The 222 leaves the contract: no output holds it.
test continuation_missing() fail {
  let datum = sample_ticket(None)
  run_list(datum, 11_000_000, list_tx(datum, 11_000_000) |> with_outputs([]))
}

test continuation_at_another_script() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) { Output { ..o, address: address.from_script(stranger) } },
      )
  run_list(datum, 11_000_000, tx)
}

test continuation_at_a_wallet() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) { Output { ..o, address: address.from_verification_key(buyer) } },
      )
  run_list(datum, 11_000_000, tx)
}

/// Same payment credential, a stake credential added.
test continuation_with_another_stake_credential() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) {
          Output {
            ..o,
            address: Address {
              payment_credential: Script(tickets_script),
              stake_credential: Some(Inline(VerificationKey(stranger))),
            },
          }
        },
      )
  run_list(datum, 11_000_000, tx)
}

test continuation_lowers_the_lovelace() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", -1) } },
      )
  run_list(datum, 11_000_000, tx)
}

/// More lovelace in the continuation is fine.
test continuation_raises_the_lovelace() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", 500_000) } },
      )
  run_list(datum, 11_000_000, tx)
}

test continuation_takes_a_voucher_out() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) {
          Output { ..o, value: assets.add(o.value, event_policy, drink, -1) }
        },
      )
  !run_list(datum, 11_000_000, tx)
}

test continuation_adds_a_token() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) {
          Output { ..o, value: assets.add(o.value, other_policy, "junk", 1) }
        },
      )
  !run_list(datum, 11_000_000, tx)
}

test continuation_datum_hash() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) {
          Output {
            ..o,
            datum: DatumHash(
              #"0000000000000000000000000000000000000000000000000000000000000000",
            ),
          }
        },
      )
  run_list(datum, 11_000_000, tx)
}

test continuation_without_datum() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(fn(o) { Output { ..o, datum: NoDatum } })
  run_list(datum, 11_000_000, tx)
}

/// Re-listing at the same price with the datum dropped: the expected datum
/// equals the spent one, so only the inline-datum rule stops it.
test continuation_relist_same_price_without_datum() fail {
  let datum = listed_ticket()
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(fn(o) { Output { ..o, datum: NoDatum } })
  run_list(datum, 11_000_000, tx)
}

test continuation_relist_same_price_with_datum_hash() fail {
  let datum = listed_ticket()
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) {
          Output {
            ..o,
            datum: DatumHash(
              #"0000000000000000000000000000000000000000000000000000000000000000",
            ),
          }
        },
      )
  run_list(datum, 11_000_000, tx)
}

test continuation_datum_not_a_ticket_datum() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(fn(o) { Output { ..o, datum: InlineDatum(Void) } })
  run_list(datum, 11_000_000, tx)
}

test continuation_adds_a_reference_script() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> map_continuation(
        fn(o) { Output { ..o, reference_script: Some(stranger) } },
      )
  run_list(datum, 11_000_000, tx)
}

/// The spent output already had a reference script and the continuation
/// keeps it.
test continuation_keeps_an_existing_reference_script() {
  let datum = sample_ticket(None)
  let with_script = fn(o) { Output { ..o, reference_script: Some(stranger) } }
  let tx = list_tx(datum, 11_000_000) |> map_continuation(with_script)
  expect [input] = tx.inputs
  let tx = Transaction {
    ..tx,
    inputs: [mock_input(0, with_script(input.output))],
  }
  run_list(datum, 11_000_000, tx)
}

/// The spent output had a reference script and the continuation drops it.
test continuation_drops_the_reference_script() fail {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
  expect [input] = tx.inputs
  let tx = Transaction {
    ..tx,
    inputs: [
      mock_input(0, Output { ..input.output, reference_script: Some(stranger) }),
    ],
  }
  run_list(datum, 11_000_000, tx)
}

test continuation_unlist_lowers_the_lovelace() fail {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> map_continuation(
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", -1) } },
      )
  run_unlist(datum, tx)
}

test continuation_unlist_takes_a_voucher_out() {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> map_continuation(
        fn(o) {
          Output { ..o, value: assets.add(o.value, event_policy, drink, -1) }
        },
      )
  !run_unlist(datum, tx)
}

test continuation_unlist_at_a_wallet() fail {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> map_continuation(
        fn(o) { Output { ..o, address: address.from_verification_key(buyer) } },
      )
  run_unlist(datum, tx)
}

test continuation_unlist_garbage_input() fail {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> with_inputs_value(assets.from_lovelace(9_000_000))
  run_unlist(datum, tx)
}

// --- List ----------------------------------------------------------------------

test list_happy() {
  run_list(
    sample_ticket(None),
    11_000_000,
    list_tx(sample_ticket(None), 11_000_000),
  )
}

test list_relist_at_another_price() {
  run_list(listed_ticket(), 9_000_000, list_tx(listed_ticket(), 9_000_000))
}

test list_price_equal_to_max_price() {
  run_list(
    sample_ticket(None),
    12_000_000,
    list_tx(sample_ticket(None), 12_000_000),
  )
}

test list_price_above_max_price() {
  !run_list(
    sample_ticket(None),
    12_000_001,
    list_tx(sample_ticket(None), 12_000_001),
  )
}

/// Price 0: a free transfer offer.
test list_price_zero() {
  run_list(sample_ticket(None), 0, list_tx(sample_ticket(None), 0))
}

test list_price_negative() {
  !run_list(sample_ticket(None), -1, list_tx(sample_ticket(None), -1))
}

/// The upper bound is exclusive: `[_, resale_close)` lies before it.
test list_upper_bound_at_resale_close() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> with_validity(Some(event_date - 10), Some(event_date))
  run_list(datum, 11_000_000, tx)
}

test list_after_resale_close() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> with_validity(Some(event_date), Some(event_date + 1))
  !run_list(datum, 11_000_000, tx)
}

test list_validity_crosses_resale_close() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> with_validity(Some(event_date - 10), Some(event_date + 1))
  !run_list(datum, 11_000_000, tx)
}

test list_without_upper_bound() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> with_validity(Some(event_date - 10), None)
  !run_list(datum, 11_000_000, tx)
}

/// EC-L2-06: the platform is paused.
test list_paused() {
  let datum = sample_ticket(None)
  !run_list(datum, 11_000_000, list_tx(datum, 11_000_000) |> paused_settings)
}

test list_without_settings() fail {
  let datum = sample_ticket(None)
  run_list(datum, 11_000_000, list_tx(datum, 11_000_000) |> without_settings)
}

test list_without_the_owner_signature() {
  let datum = sample_ticket(None)
  !run_list(datum, 11_000_000, list_tx(datum, 11_000_000) |> without_signers)
}

test list_signed_by_someone_else() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> without_signers
    |> with_signer(stranger)
  !run_list(datum, 11_000_000, tx)
}

/// Neither the platform nor the organizer can list someone else's ticket
/// (invariant 5).
test list_signed_by_organizer_and_platform() {
  let datum = sample_ticket(None)
  let tx = list_tx(datum, 11_000_000)
    |> without_signers
    |> with_signer(organizer)
    |> with_signer(sample_config().platform_pkh)
  !run_list(datum, 11_000_000, tx)
}

/// The continuation datum differs from `{..d, listed: Some(price)}` in `next`.
fn list_with_datum(next: TicketDatum) -> Bool {
  let datum = sample_ticket(None)
  run_list(datum, 11_000_000, ticket_tx(datum, next))
}

test list_datum_changes_owner() {
  !list_with_datum(
    TicketDatum { ..sample_ticket(Some(11_000_000)), owner: stranger },
  )
}

test list_datum_changes_max_price() {
  !list_with_datum(
    TicketDatum { ..sample_ticket(Some(11_000_000)), max_price: 50_000_000 },
  )
}

test list_datum_changes_number() {
  !list_with_datum(
    TicketDatum { ..sample_ticket(Some(11_000_000)), number: 25 },
  )
}

test list_datum_changes_organizer() {
  !list_with_datum(
    TicketDatum { ..sample_ticket(Some(11_000_000)), organizer: stranger },
  )
}

test list_datum_changes_resale_close() {
  !list_with_datum(
    TicketDatum {
      ..sample_ticket(Some(11_000_000)),
      resale_close: distribution_date,
    },
  )
}

test list_datum_changes_resale_fee() {
  !list_with_datum(
    TicketDatum { ..sample_ticket(Some(11_000_000)), resale_fee: 0 },
  )
}

test list_datum_with_another_price() {
  !list_with_datum(sample_ticket(Some(12_000_000)))
}

test list_datum_not_listed() {
  !list_with_datum(sample_ticket(None))
}

// --- Unlist --------------------------------------------------------------------

test unlist_happy() {
  run_unlist(listed_ticket(), unlist_tx(listed_ticket()))
}

test unlist_free_listing() {
  run_unlist(sample_ticket(Some(0)), unlist_tx(sample_ticket(Some(0))))
}

test unlist_not_listed() {
  !run_unlist(sample_ticket(None), unlist_tx(sample_ticket(None)))
}

/// EC-L2-07, invariant 6: passes with the platform paused.
test unlist_paused() {
  run_unlist(listed_ticket(), unlist_tx(listed_ticket()) |> paused_settings)
}

/// EC-L2-07, invariant 6: passes without the Settings reference input.
test unlist_without_settings() {
  run_unlist(listed_ticket(), unlist_tx(listed_ticket()) |> without_settings)
}

test unlist_after_resale_close() {
  let tx = unlist_tx(listed_ticket())
    |> with_validity(Some(distribution_date + 1), None)
  run_unlist(listed_ticket(), tx)
}

test unlist_without_the_owner_signature() {
  !run_unlist(listed_ticket(), unlist_tx(listed_ticket()) |> without_signers)
}

test unlist_signed_by_someone_else() {
  let tx = unlist_tx(listed_ticket())
    |> without_signers
    |> with_signer(stranger)
  !run_unlist(listed_ticket(), tx)
}

test unlist_keeps_the_listing() {
  !run_unlist(listed_ticket(), ticket_tx(listed_ticket(), listed_ticket()))
}

test unlist_datum_changes_owner() {
  let next = TicketDatum { ..sample_ticket(None), owner: stranger }
  !run_unlist(listed_ticket(), ticket_tx(listed_ticket(), next))
}

test unlist_datum_changes_withdraw_from() {
  let next = TicketDatum { ..sample_ticket(None), withdraw_from: event_date }
  !run_unlist(listed_ticket(), ticket_tx(listed_ticket(), next))
}

// --- BuyResale -------------------------------------------------------------------
// The seller owns the listed ticket; `buyer` becomes the new owner. With
// `sample_ticket` and `sample_config` the fees are organizer 500 000 (5 % of
// the 10 ADA `original_price`) and platform 100 000 (1 %), whatever the
// resale price.

const seller: VerificationKeyHash =
  #"07070707070707070707070707070707070707070707070707070707"

fn resale_ticket(price: Int) -> TicketDatum {
  TicketDatum { ..sample_ticket(Some(price)), owner: seller }
}

/// The continuation datum a sale of `datum` to `buyer` must produce.
fn sold(datum: TicketDatum) -> TicketDatum {
  TicketDatum { ..datum, owner: buyer, listed: None }
}

/// Appends a plain payment of `amount` to `pkh`; nothing when it is 0.
fn pay(tx: Transaction, pkh: VerificationKeyHash, amount: Int) -> Transaction {
  if amount > 0 {
    with_output(tx, base.key_output(pkh, amount))
  } else {
    tx
  }
}

/// `original_price × bp / BP`, written here independently of `resale_fees`.
fn fee_on(datum: TicketDatum, bp: Int) -> Int {
  datum.original_price * bp / 10_000
}

/// A tx buying `datum` (input 0) for `buyer`: the continuation with `sold`,
/// the three payments as given, valid before `resale_close`, Settings
/// `config`. Nobody signs: the buyer's signature is not required.
fn resale_tx_paying(
  datum: TicketDatum,
  config: PlatformConfig,
  to_seller: Int,
  to_organizer: Int,
  to_platform: Int,
) -> Transaction {
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_output(ticket_output(sold(datum)))
    |> pay(datum.owner, to_seller)
    |> pay(datum.organizer, to_organizer)
    |> pay(config.platform_pkh, to_platform)
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
    |> with_settings(config)
    |> with_event_ref(new_event(100, 1, []))
}

/// Exact payments for `datum` (listed) under `config`.
fn resale_tx_with(datum: TicketDatum, config: PlatformConfig) -> Transaction {
  expect Some(price) = datum.listed
  resale_tx_paying(
    datum,
    config,
    price,
    fee_on(datum, datum.resale_fee),
    fee_on(datum, config.resale_fee_bp),
  )
}

fn resale_tx(datum: TicketDatum) -> Transaction {
  resale_tx_with(datum, sample_config())
}

fn run_buy(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    buyer,
    mock_ref(0),
    tx,
  )
}

/// Replaces the continuation (output 0) by `f(continuation)`.
fn map_resale_continuation(
  tx: Transaction,
  f: fn(Output) -> Output,
) -> Transaction {
  expect [continuation, ..payments] = tx.outputs
  with_outputs(tx, [f(continuation), ..payments])
}

/// The continuation carries `next` instead of `sold(datum)`.
fn buy_with_datum(next: TicketDatum) -> Bool {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> map_resale_continuation(
        fn(o) { Output { ..o, datum: InlineDatum(next) } },
      )
  run_buy(datum, tx)
}

test resale_fees_on_the_original_price() {
  resale_fees(resale_ticket(11_000_000), sample_config()) == (500_000, 100_000)
}

test resale_fees_round_down() {
  let datum = TicketDatum {
    ..resale_ticket(0),
    original_price: 2_000_001,
    resale_fee: 333,
  }
  let config = PlatformConfig { ..sample_config(), resale_fee_bp: 7 }
  resale_fees(datum, config) == (66_600, 1_400)
}

test buy_resale_happy() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx_paying(
    datum,
    sample_config(),
    11_000_000,
    500_000,
    100_000,
  )
  run_buy(datum, tx)
}

/// The buyer's own inputs (wallet UTxOs) and change do not matter.
test buy_resale_with_buyer_wallet_input_and_change() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> with_input(mock_input(1, base.key_output(buyer, 50_000_000)))
    |> with_output(base.key_output(buyer, 38_000_000))
  run_buy(datum, tx)
}

/// The fees follow `original_price`: at a resale price above it, paying the
/// fees of the original price (lower than those of the resale price) passes.
test buy_resale_fees_on_original_price_not_on_resale_price() {
  let datum = resale_ticket(12_000_000)
  run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 12_000_000, 500_000, 100_000),
  )
}

/// EC-L2-08: price 0 (a transfer) requires no output to the seller; the fees
/// on `original_price` still apply.
test buy_resale_price_zero() {
  let datum = resale_ticket(0)
  let tx = resale_tx_paying(datum, sample_config(), 0, 500_000, 100_000)
  and {
    utils.paid_to(tx.outputs, seller) == 0,
    run_buy(datum, tx),
  }
}

test buy_resale_price_zero_without_fees() {
  let datum = resale_ticket(0)
  let tx = resale_tx_paying(datum, sample_config(), 0, 0, 0)
  !run_buy(datum, tx)
}

/// EC-L2-08: `resale_fee = 0` and `resale_fee_bp = 0` require no outputs to
/// the organizer or the platform.
test buy_resale_zero_fees() {
  let datum = TicketDatum { ..resale_ticket(11_000_000), resale_fee: 0 }
  let config = PlatformConfig { ..sample_config(), resale_fee_bp: 0 }
  let tx = resale_tx_paying(datum, config, 11_000_000, 0, 0)
  and {
    list.length(tx.outputs) == 2,
    run_buy(datum, tx),
  }
}

/// Price 0 and both fees 0: only the continuation.
test buy_resale_free_transfer_without_fees() {
  let datum = TicketDatum { ..resale_ticket(0), resale_fee: 0 }
  let config = PlatformConfig { ..sample_config(), resale_fee_bp: 0 }
  let tx = resale_tx_paying(datum, config, 0, 0, 0)
  and {
    list.length(tx.outputs) == 1,
    run_buy(datum, tx),
  }
}

/// EC-L2-08: seller = organizer, one output pays `price + organizer fee`
/// (aggregated per PKH).
fn seller_is_organizer_tx(to_organizer: Int) -> (TicketDatum, Transaction) {
  let datum = TicketDatum { ..resale_ticket(11_000_000), owner: organizer }
  let tx = resale_tx_paying(datum, sample_config(), 0, to_organizer, 100_000)
  (datum, tx)
}

test buy_resale_seller_is_organizer() {
  let (datum, tx) = seller_is_organizer_tx(11_500_000)
  run_buy(datum, tx)
}

test buy_resale_seller_is_organizer_short_by_one() {
  let (datum, tx) = seller_is_organizer_tx(11_499_999)
  !run_buy(datum, tx)
}

/// EC-L2-08: organizer = platform, one output pays both fees.
fn organizer_is_platform_tx(to_organizer: Int) -> (TicketDatum, Transaction) {
  let datum = resale_ticket(11_000_000)
  let config = PlatformConfig { ..sample_config(), platform_pkh: organizer }
  (datum, resale_tx_paying(datum, config, 11_000_000, to_organizer, 0))
}

test buy_resale_organizer_is_platform() {
  let (datum, tx) = organizer_is_platform_tx(600_000)
  run_buy(datum, tx)
}

test buy_resale_organizer_is_platform_short_by_one() {
  let (datum, tx) = organizer_is_platform_tx(599_999)
  !run_buy(datum, tx)
}

test buy_resale_not_listed() {
  let datum = TicketDatum { ..resale_ticket(11_000_000), listed: None }
  let tx = resale_tx(resale_ticket(11_000_000))
  expect [_, ..rest] = tx.inputs
  let tx = Transaction {
    ..tx,
    inputs: [mock_input(0, ticket_output(datum)), ..rest],
  }
  !run_buy(datum, tx)
}

test buy_resale_upper_bound_at_resale_close() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> with_validity(Some(event_date - 10), Some(event_date))
  run_buy(datum, tx)
}

test buy_resale_after_resale_close() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> with_validity(Some(event_date), Some(event_date + 1))
  !run_buy(datum, tx)
}

test buy_resale_validity_crosses_resale_close() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> with_validity(Some(event_date - 10), Some(event_date + 1))
  !run_buy(datum, tx)
}

test buy_resale_without_upper_bound() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum) |> with_validity(Some(event_date - 10), None)
  !run_buy(datum, tx)
}

/// D-5: a resale is a new purchase, stopped by the pause.
test buy_resale_paused() {
  let datum = resale_ticket(11_000_000)
  !run_buy(datum, resale_tx(datum) |> paused_settings)
}

test buy_resale_without_settings() fail {
  let datum = resale_ticket(11_000_000)
  run_buy(datum, resale_tx(datum) |> without_settings)
}

// L2.10: `BuyResale` requires the event `OnSale`. Once it is cancelled, a
// listed ticket carries a refund of `original_price` (D-2), so a bot could
// buy it below that and claim the refund in the same tx.

/// The resale tx of `resale_ticket(11 ADA)` with Settings and `refs` as the
/// only other reference inputs.
fn buy_with_event_refs(refs: List<transaction.Input>) -> Bool {
  let datum = resale_ticket(11_000_000)
  let tx = Transaction {
    ..resale_tx(datum),
    reference_inputs: [base.settings_input(sample_config()), ..refs],
  }
  run_buy(datum, tx)
}

fn event_in(status: types.EventStatus) -> EventDatum {
  EventDatum { ..new_event(100, 1, []), status }
}

test buy_resale_event_on_sale() {
  buy_with_event_refs([base.event_ref_input(event_in(OnSale))])
}

test buy_resale_event_cancelled() {
  !buy_with_event_refs([base.event_ref_input(event_in(Cancelled))])
}

test buy_resale_event_distributing() {
  !buy_with_event_refs([base.event_ref_input(event_in(Distributing))])
}

test buy_resale_without_event_ref() fail {
  buy_with_event_refs([])
}

/// An `OnSale` event datum without `E.EVENT` does not count.
test buy_resale_event_ref_without_the_nft() fail {
  buy_with_event_refs(
    [
      mock_input(
        901,
        script_output(
          base.event_script,
          assets.from_lovelace(2_000_000),
          event_in(OnSale),
        ),
      ),
    ],
  )
}

/// EC-L2-14: after `Withdraw` (past `distribution_date`, nobody ran
/// `Distribute` yet, so the event is still `OnSale`) the owner re-deposits the
/// 222 with a forged datum: later `resale_close`, no fees. The deadline comes
/// from the event, so it cannot be resold.
test buy_resale_redeposited_datum_after_the_event() {
  let datum = TicketDatum {
    ..resale_ticket(11_000_000),
    original_price: 0,
    resale_fee: 0,
    resale_close: distribution_date + 86_400_000,
  }
  let config = PlatformConfig { ..sample_config(), resale_fee_bp: 0 }
  let tx = resale_tx_with(datum, config)
    |> with_validity(
        Some(distribution_date + 3_600_000),
        Some(distribution_date + 7_200_000),
      )
  and {
    // The same forged datum would pass before the event's date.
    run_buy(datum, resale_tx_with(datum, config)),
    !run_buy(datum, tx),
  }
}

/// The event's `event_date` bounds the resale even when the datum's
/// `resale_close` is later: upper bound at `event_date` passes, one past fails.
test buy_resale_upper_bound_at_the_event_date() {
  let datum = TicketDatum {
    ..resale_ticket(11_000_000),
    resale_close: distribution_date,
  }
  and {
    run_buy(
      datum,
      resale_tx(datum) |> with_validity(Some(event_date - 10), Some(event_date)),
    ),
    !run_buy(
      datum,
      resale_tx(datum)
        |> with_validity(Some(event_date - 10), Some(event_date + 1)),
    ),
  }
}

/// A fake `OnSale` event of another policy next to the real, cancelled one.
test buy_resale_fake_event_next_to_the_cancelled_one() {
  !buy_with_event_refs(
    [
      base.event_ref_input(
        EventDatum { ..event_in(OnSale), event_policy: other_policy },
      ),
      base.event_ref_input(event_in(Cancelled)),
    ],
  )
}

test buy_resale_seller_short_by_one() {
  let datum = resale_ticket(11_000_000)
  !run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 10_999_999, 500_000, 100_000),
  )
}

/// The seller is paid nothing at a price above 0.
test buy_resale_seller_unpaid() {
  let datum = resale_ticket(11_000_000)
  !run_buy(datum, resale_tx_paying(datum, sample_config(), 0, 500_000, 100_000))
}

/// The price goes to someone else (a stranger).
test buy_resale_price_paid_to_a_stranger() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx_paying(datum, sample_config(), 0, 500_000, 100_000)
    |> with_output(base.key_output(stranger, 11_000_000))
  !run_buy(datum, tx)
}

test buy_resale_organizer_fee_short_by_one() {
  let datum = resale_ticket(11_000_000)
  !run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 11_000_000, 499_999, 100_000),
  )
}

test buy_resale_platform_fee_short_by_one() {
  let datum = resale_ticket(11_000_000)
  !run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 11_000_000, 500_000, 99_999),
  )
}

/// D-4: at a resale price below `original_price`, fees computed on the resale
/// price (5 % and 1 % of 8 ADA) fall short of those on `original_price`.
test buy_resale_organizer_fee_on_the_resale_price() {
  let datum = resale_ticket(8_000_000)
  !run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 8_000_000, 400_000, 100_000),
  )
}

test buy_resale_platform_fee_on_the_resale_price() {
  let datum = resale_ticket(8_000_000)
  !run_buy(
    datum,
    resale_tx_paying(datum, sample_config(), 8_000_000, 500_000, 80_000),
  )
}

/// The platform fee goes to Settings' `platform_pkh`: paying another key
/// does not count.
test buy_resale_platform_fee_to_another_key() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx_paying(datum, sample_config(), 11_000_000, 500_000, 0)
    |> with_output(base.key_output(stranger, 100_000))
  !run_buy(datum, tx)
}

/// The organizer fee goes to `d.organizer`: paying another key does not
/// count.
test buy_resale_organizer_fee_to_another_key() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx_paying(datum, sample_config(), 11_000_000, 0, 100_000)
    |> with_output(base.key_output(stranger, 500_000))
  !run_buy(datum, tx)
}

/// X-9, EC-L2-09: two tickets of the same seller, both listed at 11 ADA.
fn two_tickets_of_one_seller(to_seller: Int) -> Transaction {
  let first = resale_ticket(11_000_000)
  let second = TicketDatum { ..first, number: 25 }
  let second_value = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(25), 1)
    |> assets.add(event_policy, drink, 2)
  resale_tx_paying(first, sample_config(), to_seller, 1_000_000, 200_000)
    |> with_input(
        mock_input(1, script_output(tickets_script, second_value, second)),
      )
    |> with_output(script_output(tickets_script, second_value, sold(second)))
}

/// One payment of the price for two tickets: each spend would see it.
test buy_resale_two_tickets_of_one_seller_one_payment() {
  !run_buy(resale_ticket(11_000_000), two_tickets_of_one_seller(11_000_000))
}

/// One ticket per tx, even when both prices are paid.
test buy_resale_two_tickets_of_one_seller_both_paid() {
  !run_buy(resale_ticket(11_000_000), two_tickets_of_one_seller(22_000_000))
}

/// Another input at the tickets script counts whatever its stake credential.
test buy_resale_other_tickets_input_with_a_stake_credential() {
  let datum = resale_ticket(11_000_000)
  let staked = Output {
    ..base.key_output(seller, 2_000_000),
    address: Address {
      payment_credential: Script(tickets_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  !run_buy(datum, resale_tx(datum) |> with_input(mock_input(1, staked)))
}

/// The ticket stays with the seller.
test buy_resale_continuation_keeps_the_seller() {
  !buy_with_datum(TicketDatum { ..resale_ticket(11_000_000), listed: None })
}

test buy_resale_continuation_owner_is_not_the_buyer() {
  !buy_with_datum(
    TicketDatum { ..sold(resale_ticket(11_000_000)), owner: stranger },
  )
}

/// The redeemer names another buyer than the continuation's owner.
test buy_resale_redeemer_names_another_buyer() {
  let datum = resale_ticket(11_000_000)
  !validate_buy_resale(
    settings_policy,
    settings_name,
    datum,
    stranger,
    mock_ref(0),
    resale_tx(datum),
  )
}

test buy_resale_continuation_stays_listed() {
  !buy_with_datum(TicketDatum { ..resale_ticket(11_000_000), owner: buyer })
}

/// A lower `original_price` would lower every later resale fee.
test buy_resale_continuation_changes_original_price() {
  !buy_with_datum(
    TicketDatum { ..sold(resale_ticket(11_000_000)), original_price: 0 },
  )
}

test buy_resale_continuation_changes_max_price() {
  !buy_with_datum(
    TicketDatum { ..sold(resale_ticket(11_000_000)), max_price: 99_000_000 },
  )
}

test buy_resale_continuation_without_vouchers() {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> map_resale_continuation(
        fn(o) {
          Output {
            ..o,
            value: assets.from_lovelace(2_000_000)
              |> assets.add(event_policy, cip68.user_token_name(number), 1),
          }
        },
      )
  !run_buy(datum, tx)
}

/// The 222 goes to the buyer's wallet instead of staying at the contract.
test buy_resale_ticket_to_the_buyer_wallet() fail {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> map_resale_continuation(
        fn(o) { Output { ..o, address: address.from_verification_key(buyer) } },
      )
  run_buy(datum, tx)
}

test buy_resale_continuation_lowers_the_lovelace() fail {
  let datum = resale_ticket(11_000_000)
  let tx = resale_tx(datum)
    |> map_resale_continuation(
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", -1) } },
      )
  run_buy(datum, tx)
}

// --- Redeem ----------------------------------------------------------------------
// The owner (`buyer`) and an active staff member (`staff_a`) sign; `staff_b`
// is a member marked absent. The event is `OnSale` and the tx is valid in the
// hour before `distribution_date` (the event's, read through `event_ref`).

fn member(pkh: VerificationKeyHash, active: Bool) -> StaffMember {
  StaffMember { pkh, payment: Percentage { bp: 1_000 }, active }
}

fn redeem_event() -> EventDatum {
  new_event(100, 1, [member(staff_a, True), member(staff_b, False)])
}

/// The ticket holding `held` vouchers (no voucher entry when 0).
fn vouchers_value(held: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(number), 1)
    |> assets.add(event_policy, drink, held)
}

/// A tx spending `datum` (input 0) with `held` vouchers, burning `burn`
/// vouchers and leaving a continuation with `datum` and `kept` vouchers;
/// `event` as the event reference; signed by the owner and `staff_a`; valid
/// in the hour before the event's `distribution_date`. No Settings.
fn redeem_tx_full(
  datum: TicketDatum,
  event: EventDatum,
  held: Int,
  burn: Int,
  kept: Int,
) -> Transaction {
  mock_tx()
    |> with_input(
        mock_input(
          0,
          script_output(tickets_script, vouchers_value(held), datum),
        ),
      )
    |> with_output(script_output(tickets_script, vouchers_value(kept), datum))
    |> with_mint(assets.from_asset(event_policy, drink, -burn))
    |> with_event_ref(event)
    |> with_signer(staff_a)
    |> with_signer(datum.owner)
    |> with_validity(
        Some(event.distribution_date - 3_600_000),
        Some(event.distribution_date - 1),
      )
}

/// The exact tx redeeming `amount` of `held` vouchers.
fn redeem_tx(datum: TicketDatum, held: Int, amount: Int) -> Transaction {
  redeem_tx_full(datum, redeem_event(), held, amount, held - amount)
}

fn run_redeem(datum: TicketDatum, amount: Int, tx: Transaction) -> Bool {
  validate_redeem(datum, "DRINK", amount, mock_ref(0), tx)
}

/// Redeems 2 of 3 vouchers of the unlisted `sample_ticket` in `f(tx)`.
fn redeem_2_of_3(f: fn(Transaction) -> Transaction) -> Bool {
  let datum = sample_ticket(None)
  run_redeem(datum, 2, f(redeem_tx(datum, 3, 2)))
}

/// Replaces the event reference (and every other reference input).
fn with_event(tx: Transaction, event: EventDatum) -> Transaction {
  Transaction { ..tx, reference_inputs: [] } |> with_event_ref(event)
}

fn signed_by_only(
  tx: Transaction,
  keys: List<VerificationKeyHash>,
) -> Transaction {
  Transaction { ..tx, extra_signatories: keys }
}

/// Plan L2.6 happy path: 2 of 3 vouchers burnt, the continuation keeps 1.
test redeem_happy() {
  redeem_2_of_3(fn(tx) { tx })
}

test redeem_one_voucher() {
  let datum = sample_ticket(None)
  run_redeem(datum, 1, redeem_tx(datum, 3, 1))
}

/// Every voucher: the continuation keeps only the 222 (no voucher entry).
test redeem_every_voucher() {
  let datum = sample_ticket(None)
  run_redeem(datum, 3, redeem_tx(datum, 3, 3))
}

/// More vouchers than the ticket holds: the continuation would need a
/// negative quantity, so no output can match.
test redeem_more_than_held() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 4, redeem_tx_full(datum, redeem_event(), 3, 4, 0))
}

// Staff (D-7)

/// `staff_b` is a member marked absent (`active = False`).
test redeem_staff_absent() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [buyer, staff_b]) })
}

/// `staff_a` signs but has been marked absent.
test redeem_staff_marked_absent() {
  !redeem_2_of_3(
    fn(tx) {
      with_event(
        tx,
        new_event(100, 1, [member(staff_a, False), member(staff_b, False)]),
      )
    },
  )
}

test redeem_signer_not_staff() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [buyer, stranger]) })
}

/// The organizer is not staff unless listed as a member.
test redeem_signed_by_organizer() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [buyer, organizer]) })
}

test redeem_without_staff_signature() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [buyer]) })
}

/// An event without staff: nobody can redeem.
test redeem_event_without_staff() {
  !redeem_2_of_3(fn(tx) { with_event(tx, new_event(100, 1, [])) })
}

/// The active member is not the first of the list.
test redeem_signed_by_the_second_member() {
  redeem_2_of_3(
    fn(tx) {
      with_event(
        tx,
        new_event(100, 1, [member(staff_b, False), member(staff_a, True)]),
      )
    },
  )
}

/// EC-L2-11: the owner is the only active member who signs (self-redeem).
test redeem_staff_is_the_owner() {
  let datum = TicketDatum { ..sample_ticket(None), owner: staff_a }
  !run_redeem(datum, 2, redeem_tx(datum, 3, 2) |> signed_by_only([staff_a]))
}

/// EC-L2-11: a member who owns a ticket can redeem it with another member.
test redeem_staff_owner_with_another_member() {
  let datum = TicketDatum { ..sample_ticket(None), owner: staff_a }
  let event = new_event(100, 1, [member(staff_a, True), member(staff_b, True)])
  run_redeem(
    datum,
    2,
    redeem_tx_full(datum, event, 3, 2, 1) |> signed_by_only([staff_a, staff_b]),
  )
}

/// The other member who signs is marked absent: only the owner-member is
/// left, and it cannot redeem its own ticket.
test redeem_staff_owner_with_an_absent_member() {
  let datum = TicketDatum { ..sample_ticket(None), owner: staff_a }
  !run_redeem(
    datum,
    2,
    redeem_tx(datum, 3, 2) |> signed_by_only([staff_a, staff_b]),
  )
}

// Owner

test redeem_without_owner_signature() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [staff_a]) })
}

/// Invariant 5: the platform cannot redeem someone else's ticket.
test redeem_signed_by_platform_and_staff() {
  !redeem_2_of_3(fn(tx) { signed_by_only(tx, [base.platform_pkh, staff_a]) })
}

// Amount

/// `amount = 0` with a consistent tx (no burn, same vouchers).
test redeem_amount_zero() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 0, redeem_tx(datum, 3, 0))
}

/// `amount < 0` with a consistent tx: the "burn" mints a voucher and the
/// continuation holds one more. Only `amount > 0` stops it here (the policy's
/// `RedeemVoucher` also refuses positive quantities).
test redeem_amount_negative() {
  let datum = sample_ticket(None)
  !run_redeem(datum, -1, redeem_tx(datum, 3, -1))
}

// Burn

test redeem_burns_less_than_amount() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 2, redeem_tx_full(datum, redeem_event(), 3, 1, 1))
}

test redeem_burns_more_than_amount() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 2, redeem_tx_full(datum, redeem_event(), 3, 3, 1))
}

test redeem_without_burn() {
  !redeem_2_of_3(fn(tx) { with_mint(tx, assets.zero) })
}

/// The mint of `E` holds something besides the voucher burn.
test redeem_mint_with_another_e_token() {
  !redeem_2_of_3(
    fn(tx) {
      with_mint(
        tx,
        tx.mint |> assets.add(event_policy, cip68.user_token_name(99), 1),
      )
    },
  )
}

/// Tokens of other policies in the mint are not `E`'s business.
test redeem_mint_with_another_policy() {
  redeem_2_of_3(
    fn(tx) { with_mint(tx, tx.mint |> assets.add(other_policy, "x", -1)) },
  )
}

/// The vouchers are burnt under another policy: `E`'s mint is empty.
test redeem_burns_vouchers_of_another_policy() {
  !redeem_2_of_3(
    fn(tx) { with_mint(tx, assets.from_asset(other_policy, drink, -2)) },
  )
}

// Voucher types (L2.12): the ticket holds 3 DRINK and 2 MERCH.

/// The ticket's value: 2 ADA, the 222 and `vouchers`.
fn typed_value(vouchers: List<(AssetName, Int)>) -> Assets {
  list.foldl(
    vouchers,
    assets.from_lovelace(2_000_000)
      |> assets.add(event_policy, cip68.user_token_name(number), 1),
    fn((name, q), acc) { assets.add(acc, event_policy, name, q) },
  )
}

/// `redeem_tx` with typed vouchers: the ticket holds `held`, `E` mints `burn`
/// and the continuation keeps `kept`.
fn typed_redeem_tx(
  held: List<(AssetName, Int)>,
  burn: List<(AssetName, Int)>,
  kept: List<(AssetName, Int)>,
) -> Transaction {
  let datum = sample_ticket(None)
  let tx = redeem_tx(datum, 0, 0)
  Transaction {
    ..tx,
    inputs: [
      mock_input(0, script_output(tickets_script, typed_value(held), datum)),
    ],
    outputs: [script_output(tickets_script, typed_value(kept), datum)],
    mint: list.foldl(
      burn,
      assets.zero,
      fn((name, q), acc) { assets.add(acc, event_policy, name, q) },
    ),
  }
}

fn held_by_ticket() -> List<(AssetName, Int)> {
  [(drink, 3), (merch, 2)]
}

fn run_typed(code: ByteArray, amount: Int, tx: Transaction) -> Bool {
  validate_redeem(sample_ticket(None), code, amount, mock_ref(0), tx)
}

/// Redeeming one MERCH leaves the DRINKs intact.
test redeem_one_type_keeps_the_others() {
  run_typed(
    "MERCH",
    1,
    typed_redeem_tx(held_by_ticket(), [(merch, -1)], [(drink, 3), (merch, 1)]),
  )
}

/// Every voucher of a type: that entry disappears, the others stay.
test redeem_every_voucher_of_one_type() {
  run_typed(
    "MERCH",
    2,
    typed_redeem_tx(held_by_ticket(), [(merch, -2)], [(drink, 3)]),
  )
}

test redeem_the_other_type() {
  run_typed(
    "DRINK",
    3,
    typed_redeem_tx(held_by_ticket(), [(drink, -3)], [(merch, 2)]),
  )
}

/// A type the ticket does not have. The continuation is written with a
/// negative quantity (which no ledger output can hold) so that only the
/// holding check stops it.
test redeem_a_type_the_ticket_does_not_have_fails() {
  and {
    !run_typed(
      "FOOD",
      1,
      typed_redeem_tx(held_by_ticket(), [(food, -1)], held_by_ticket()),
    ),
    !run_typed(
      "FOOD",
      1,
      typed_redeem_tx(
        held_by_ticket(),
        [(food, -1)],
        [(drink, 3), (merch, 2), (food, -1)],
      ),
    ),
  }
}

/// More of a type than the ticket holds, with the same negative-quantity
/// continuation trick.
test redeem_more_of_a_type_than_held_fails() {
  !run_typed(
    "MERCH",
    3,
    typed_redeem_tx(held_by_ticket(), [(merch, -3)], [(drink, 3), (merch, -1)]),
  )
}

/// Two types burnt in one tx, whichever the redeemer names.
test redeem_burning_two_types_fails() {
  let tx = typed_redeem_tx(
    held_by_ticket(),
    [(drink, -1), (merch, -1)],
    [(drink, 2), (merch, 1)],
  )
  and {
    !run_typed("MERCH", 1, tx),
    !run_typed("DRINK", 1, tx),
  }
}

/// The redeemer names MERCH but the tx burns a DRINK.
test redeem_burning_another_type_than_the_redeemer_fails() {
  !run_typed(
    "MERCH",
    1,
    typed_redeem_tx(held_by_ticket(), [(drink, -1)], [(drink, 2), (merch, 2)]),
  )
}

/// A MERCH is redeemed and a DRINK leaves the ticket on the side.
test redeem_taking_another_type_out_fails() {
  !run_typed(
    "MERCH",
    1,
    typed_redeem_tx(held_by_ticket(), [(merch, -1)], [(drink, 2), (merch, 1)]),
  )
}

// Continuation

/// The continuation keeps more vouchers than `held - amount`.
test redeem_continuation_keeps_more() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 2, redeem_tx_full(datum, redeem_event(), 3, 2, 2))
}

/// The continuation keeps fewer: a voucher leaves to a wallet.
test redeem_continuation_keeps_fewer() {
  let datum = sample_ticket(None)
  !run_redeem(datum, 1, redeem_tx_full(datum, redeem_event(), 3, 1, 1))
}

test redeem_continuation_adds_a_token() {
  !redeem_2_of_3(
    fn(tx) {
      map_continuation(
        tx,
        fn(o) {
          Output { ..o, value: assets.add(o.value, other_policy, "x", 1) }
        },
      )
    },
  )
}

test redeem_continuation_raises_the_lovelace() {
  redeem_2_of_3(
    fn(tx) {
      map_continuation(
        tx,
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", 1) } },
      )
    },
  )
}

test redeem_continuation_lowers_the_lovelace() fail {
  redeem_2_of_3(
    fn(tx) {
      map_continuation(
        tx,
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", -1) } },
      )
    },
  )
}

/// The 222 leaves the contract with the redemption.
test redeem_ticket_to_a_wallet() fail {
  redeem_2_of_3(
    fn(tx) {
      map_continuation(
        tx,
        fn(o) { Output { ..o, address: address.from_verification_key(buyer) } },
      )
    },
  )
}

fn redeem_with_datum(next: TicketDatum) -> Bool {
  redeem_2_of_3(
    fn(tx) {
      map_continuation(tx, fn(o) { Output { ..o, datum: InlineDatum(next) } })
    },
  )
}

test redeem_datum_changes_owner() {
  !redeem_with_datum(TicketDatum { ..sample_ticket(None), owner: staff_a })
}

test redeem_datum_lists_the_ticket() {
  !redeem_with_datum(sample_ticket(Some(5_000_000)))
}

test redeem_datum_changes_withdraw_from() {
  !redeem_with_datum(TicketDatum { ..sample_ticket(None), withdraw_from: 0 })
}

// Listing (D-7, EC-L2-10)

/// EC-L2-10: a listed ticket cannot be redeemed (front-running a buyer).
test redeem_listed() {
  let datum = listed_ticket()
  !run_redeem(datum, 2, redeem_tx(datum, 3, 2))
}

test redeem_listed_free() {
  let datum = sample_ticket(Some(0))
  !run_redeem(datum, 2, redeem_tx(datum, 3, 2))
}

// Event status and date

test redeem_event_cancelled() {
  !redeem_2_of_3(
    fn(tx) {
      with_event(tx, EventDatum { ..redeem_event(), status: Cancelled })
    },
  )
}

test redeem_event_distributing() {
  !redeem_2_of_3(
    fn(tx) {
      with_event(tx, EventDatum { ..redeem_event(), status: Distributing })
    },
  )
}

/// The upper bound is exclusive: `[_, distribution_date)` lies before it.
test redeem_upper_bound_at_distribution_date() {
  redeem_2_of_3(
    fn(tx) {
      with_validity(
        tx,
        Some(distribution_date - 3_600_000),
        Some(distribution_date),
      )
    },
  )
}

test redeem_after_distribution_date() {
  !redeem_2_of_3(
    fn(tx) {
      with_validity(
        tx,
        Some(distribution_date),
        Some(distribution_date + 3_600_000),
      )
    },
  )
}

test redeem_validity_crosses_distribution_date() {
  !redeem_2_of_3(
    fn(tx) {
      with_validity(
        tx,
        Some(distribution_date - 1),
        Some(distribution_date + 1),
      )
    },
  )
}

test redeem_without_upper_bound() {
  !redeem_2_of_3(
    fn(tx) { with_validity(tx, Some(distribution_date - 3_600_000), None) },
  )
}

/// Redeeming stays open after `resale_close` (the event date): at the doors.
test redeem_after_resale_close() {
  redeem_2_of_3(
    fn(tx) { with_validity(tx, Some(event_date), Some(event_date + 3_600_000)) },
  )
}

/// EC-L2-14: the deadline is the event's `distribution_date`, not the
/// datum's `withdraw_from` (a re-deposited ticket can carry any datum).
test redeem_deadline_from_the_event_not_the_datum() {
  let datum = TicketDatum {
    ..sample_ticket(None),
    withdraw_from: 9_999_999_999_999,
  }
  let event = EventDatum { ..redeem_event(), distribution_date: event_date }
  let tx = redeem_tx_full(datum, event, 3, 2, 1)
    |> with_validity(Some(event_date), Some(event_date + 3_600_000))
  !run_redeem(datum, 2, tx)
}

/// EC-L2-14: datum dates already past do not stop a redemption the event
/// allows.
test redeem_ignores_the_datum_dates() {
  let datum = TicketDatum {
    ..sample_ticket(None),
    withdraw_from: 0,
    resale_close: 0,
  }
  run_redeem(datum, 2, redeem_tx(datum, 3, 2))
}

// Event reference

test redeem_without_event_ref() fail {
  redeem_2_of_3(fn(tx) { Transaction { ..tx, reference_inputs: [] } })
}

/// A UTxO with an `OnSale` event datum but without `E.EVENT`.
test redeem_event_ref_without_the_nft() fail {
  redeem_2_of_3(
    fn(tx) {
      Transaction {
        ..tx,
        reference_inputs: [
          mock_input(
            901,
            script_output(
              base.event_script,
              assets.from_lovelace(2_000_000),
              redeem_event(),
            ),
          ),
        ],
      }
    },
  )
}

/// The `OnSale` event UTxO of another policy (another event).
test redeem_event_ref_of_another_policy() fail {
  redeem_2_of_3(
    fn(tx) {
      with_event(
        tx,
        EventDatum { ..redeem_event(), event_policy: other_policy },
      )
    },
  )
}

/// A fake `OnSale` event (another policy's `EVENT`) next to the real,
/// cancelled one: `event_ref` reads the UTxO holding `E.EVENT`.
test redeem_fake_event_next_to_the_cancelled_one() {
  !redeem_2_of_3(
    fn(tx) {
      Transaction {
        ..tx,
        reference_inputs: [
          mock_input(
            902,
            script_output(
              base.event_script,
              assets.from_lovelace(2_000_000)
                |> assets.add(other_policy, cip68.event_token_name, 1),
              redeem_event(),
            ),
          ),
        ],
      }
        |> with_event_ref(EventDatum { ..redeem_event(), status: Cancelled })
    },
  )
}

// One ticket per tx (D-7, EC-L2-12)

/// EC-L2-12: two tickets in one tx and a single burn of 2; each spend alone
/// would see `{VOUCHER_DRINK: -2}` and its continuation without vouchers.
test redeem_two_tickets_one_burn() {
  let datum = sample_ticket(None)
  let second = TicketDatum { ..datum, number: 25 }
  let second_222 = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(25), 1)
  let tx = redeem_tx_full(datum, redeem_event(), 2, 2, 0)
    |> with_input(
        mock_input(
          1,
          script_output(
            tickets_script,
            second_222 |> assets.add(event_policy, drink, 2),
            second,
          ),
        ),
      )
    |> with_output(script_output(tickets_script, second_222, second))
  and {
    !run_redeem(datum, 2, tx),
    !validate_redeem(second, "DRINK", 2, mock_ref(1), tx),
  }
}

/// Another input at the tickets script, whatever its stake credential.
test redeem_other_tickets_input_with_a_stake_credential() {
  let staked = Output {
    ..base.key_output(stranger, 2_000_000),
    address: Address {
      payment_credential: Script(tickets_script),
      stake_credential: Some(Inline(VerificationKey(stranger))),
    },
  }
  !redeem_2_of_3(fn(tx) { with_input(tx, mock_input(1, staked)) })
}

/// Wallet inputs (fees) do not count.
test redeem_with_a_wallet_input() {
  redeem_2_of_3(
    fn(tx) { with_input(tx, mock_input(1, base.key_output(buyer, 5_000_000))) },
  )
}

// Settings (invariant 6)

/// Invariant 6: never reads Settings, so a pause does not stop it.
test redeem_paused() {
  redeem_2_of_3(
    fn(tx) {
      with_settings(tx, PlatformConfig { ..sample_config(), paused: True })
    },
  )
}

// --- Dispatch ------------------------------------------------------------------

test dispatch_list() {
  validate_tickets(
    settings_policy,
    settings_name,
    sample_ticket(None),
    types.List { price: 11_000_000 },
    mock_ref(0),
    list_tx(sample_ticket(None), 11_000_000),
  )
}

test dispatch_unlist() {
  validate_tickets(
    settings_policy,
    settings_name,
    listed_ticket(),
    Unlist,
    mock_ref(0),
    unlist_tx(listed_ticket()) |> without_settings,
  )
}

/// A `List` redeemer does not unlist (the redeemer's price is what is
/// stored).
test dispatch_list_cannot_unlist() {
  !validate_tickets(
    settings_policy,
    settings_name,
    listed_ticket(),
    types.List { price: 11_000_000 },
    mock_ref(0),
    unlist_tx(listed_ticket()),
  )
}

test dispatch_buy_resale() {
  let datum = resale_ticket(11_000_000)
  validate_tickets(
    settings_policy,
    settings_name,
    datum,
    BuyResale { buyer },
    mock_ref(0),
    resale_tx(datum),
  )
}

/// The redeemer's buyer is the one checked against the continuation.
test dispatch_buy_resale_for_another_buyer() {
  let datum = resale_ticket(11_000_000)
  !validate_tickets(
    settings_policy,
    settings_name,
    datum,
    BuyResale { buyer: stranger },
    mock_ref(0),
    resale_tx(datum),
  )
}

/// An `Unlist` redeemer cannot hand the ticket to someone else.
test dispatch_unlist_cannot_buy() {
  let datum = resale_ticket(11_000_000)
  !validate_tickets(
    settings_policy,
    settings_name,
    datum,
    Unlist,
    mock_ref(0),
    resale_tx(datum) |> with_signer(seller),
  )
}

test dispatch_redeem() {
  let datum = sample_ticket(None)
  validate_tickets(
    settings_policy,
    settings_name,
    datum,
    Redeem { code: "DRINK", amount: 2 },
    mock_ref(0),
    redeem_tx(datum, 3, 2),
  )
}

/// The redeemer's amount is the one checked against the burn.
test dispatch_redeem_with_another_amount() {
  let datum = sample_ticket(None)
  !validate_tickets(
    settings_policy,
    settings_name,
    datum,
    Redeem { code: "DRINK", amount: 1 },
    mock_ref(0),
    redeem_tx(datum, 3, 2),
  )
}

/// An `Unlist` redeemer cannot burn vouchers (the ticket is not listed, and
/// a listed one would have to keep its vouchers).
test dispatch_unlist_cannot_redeem() {
  let datum = sample_ticket(None)
  !validate_tickets(
    settings_policy,
    settings_name,
    datum,
    Unlist,
    mock_ref(0),
    redeem_tx(datum, 3, 2),
  )
}

// ------------------------------------------------------------ properties

/// `max_price` from 0 to 1 000 000 ADA; half of the cases near `ticket_price`.
fn max_prices() -> Fuzzer<Int> {
  fuzz.either(
    fuzz.int_between(0, 30_000_000),
    fuzz.int_between(0, 1_000_000_000_000),
  )
}

fn ticket_with_cap(max_price: Int) -> TicketDatum {
  TicketDatum { ..sample_ticket(None), max_price }
}

/// `(max_price, price)` with `0 ≤ price ≤ max_price`.
fn capped_prices() -> Fuzzer<(Int, Int)> {
  fuzz.and_then(
    max_prices(),
    fn(max) { fuzz.map(fuzz.int_between(0, max), fn(price) { (max, price) }) },
  )
}

/// Any price in `[0, max_price]` can be listed.
test prop_list_price_within_the_cap(input via capped_prices()) {
  let (max, price) = input
  fuzz.label_when(price == max, @"price = max_price", @"price < max_price")
  let datum = ticket_with_cap(max)
  run_list(datum, price, list_tx(datum, price))
}

/// Any price above `max_price`, even by 1, is rejected.
test prop_list_price_above_the_cap(
  input via fuzz.tuple(max_prices(), fuzz.int_between(1, 1_000_000_000)),
) {
  let (max, excess) = input
  let datum = ticket_with_cap(max)
  !run_list(datum, max + excess, list_tx(datum, max + excess))
}

/// Any negative price is rejected.
test prop_list_negative_price(excess via fuzz.int_between(1, 1_000_000_000)) {
  let datum = sample_ticket(None)
  !run_list(datum, -excess, list_tx(datum, -excess))
}

/// The continuation keeps the lovelace or raises it: any amount added passes.
test prop_continuation_lovelace_not_lower(
  extra via fuzz.int_between(0, 1_000_000_000),
) {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> map_continuation(
        fn(o) { Output { ..o, value: assets.add(o.value, "", "", extra) } },
      )
  run_unlist(datum, tx)
}

/// The vouchers kept by the continuation must be exactly those of the input.
test prop_continuation_voucher_count(delta via fuzz.int_between(-2, 1_000)) {
  let datum = listed_ticket()
  let tx = unlist_tx(datum)
    |> map_continuation(
        fn(o) {
          Output { ..o, value: assets.add(o.value, event_policy, drink, delta) }
        },
      )
  fuzz.label_when(delta == 0, @"same vouchers", @"other vouchers")
  run_unlist(datum, tx) == ( delta == 0 )
}

/// Resale terms `(price, original_price, resale_fee, resale_fee_bp)`: the
/// price and both bps from `min`, `original_price` from the 2 ADA minimum up
/// to 1 000 000 ADA. Half of the prices stay near the ticket price.
fn resale_terms(min: Int) -> Fuzzer<(Int, Int, Int, Int)> {
  fuzz.tuple4(
    fuzz.either(
      fuzz.int_between(min, 30_000_000),
      fuzz.int_between(min, 1_000_000_000_000),
    ),
    fuzz.int_between(2_000_000, 1_000_000_000_000),
    fuzz.int_between(min, utils.bp),
    fuzz.int_between(min, utils.bp),
  )
}

fn resale_case(
  terms: (Int, Int, Int, Int),
) -> (TicketDatum, PlatformConfig, Int, Int, Int) {
  let (price, original_price, resale_fee, resale_fee_bp) = terms
  let datum = TicketDatum { ..resale_ticket(price), original_price, resale_fee }
  let config = PlatformConfig { ..sample_config(), resale_fee_bp }
  (
    datum,
    config,
    price,
    original_price * resale_fee / 10_000,
    original_price * resale_fee_bp / 10_000,
  )
}

/// Exact payments always pass (zero amounts with no output).
test prop_buy_resale_exact_payments(terms via resale_terms(0)) {
  let (datum, config, price, organizer_fee, platform_fee) = resale_case(terms)
  fuzz.label_when(
    price == 0 || organizer_fee == 0 || platform_fee == 0,
    @"some amount is 0",
    @"every amount > 0",
  )
  run_buy(
    datum,
    resale_tx_paying(datum, config, price, organizer_fee, platform_fee),
  )
}

/// Every amount ≥ 1 (bps ≥ 1 on ≥ 2 ADA); paying any one party 1 lovelace
/// less fails, the other two being exact.
test prop_buy_resale_one_lovelace_short(
  input via fuzz.tuple(resale_terms(1), fuzz.int_between(0, 2)),
) {
  let (terms, party) = input
  let (datum, config, price, organizer_fee, platform_fee) = resale_case(terms)
  let short = fn(p) {
    if p == party {
      1
    } else {
      0
    }
  }
  fuzz.label_when(party == 0, @"seller", @"organizer or platform")
  !run_buy(
    datum,
    resale_tx_paying(
      datum,
      config,
      price - short(0),
      organizer_fee - short(1),
      platform_fee - short(2),
    ),
  )
}

/// Seller = organizer = platform: one output must cover the sum of the three
/// amounts; 1 lovelace less fails.
test prop_buy_resale_aggregated_parties(terms via resale_terms(1)) {
  let (datum, config, price, organizer_fee, platform_fee) = resale_case(terms)
  let datum = TicketDatum { ..datum, owner: organizer }
  let config = PlatformConfig { ..config, platform_pkh: organizer }
  let total = price + organizer_fee + platform_fee
  and {
    run_buy(datum, resale_tx_paying(datum, config, 0, total, 0)),
    !run_buy(datum, resale_tx_paying(datum, config, 0, total - 1, 0)),
  }
}

/// `(held, amount)` with `0 < amount ≤ held ≤ 1 000`.
fn redeemable() -> Fuzzer<(Int, Int)> {
  fuzz.and_then(
    fuzz.int_between(1, 1_000),
    fn(held) {
      fuzz.map(fuzz.int_between(1, held), fn(amount) { (held, amount) })
    },
  )
}

/// For every `0 < amount ≤ held`, the exact continuation (`held - amount`
/// vouchers) passes and one voucher more or less fails.
test prop_redeem_exact_continuation(input via redeemable()) {
  let (held, amount) = input
  fuzz.label_when(amount == held, @"every voucher", @"some vouchers")
  let datum = sample_ticket(None)
  let with_kept = fn(kept) {
    run_redeem(
      datum,
      amount,
      redeem_tx_full(datum, redeem_event(), held, amount, kept),
    )
  }
  and {
    with_kept(held - amount),
    !with_kept(held - amount + 1),
    held - amount == 0 || !with_kept(held - amount - 1),
  }
}

/// The burn must be exactly `amount`: any other burn fails, even with the
/// continuation matching the burn.
test prop_redeem_burn_is_the_amount(
  input via fuzz.tuple(redeemable(), fuzz.int_between(-1_000, 1_000)),
) {
  let ((held, amount), delta) = input
  let datum = sample_ticket(None)
  let burn = amount + delta
  let tx = redeem_tx_full(datum, redeem_event(), held, burn, held - amount)
  fuzz.label_when(delta == 0, @"burn = amount", @"burn ≠ amount")
  run_redeem(datum, amount, tx) == ( delta == 0 )
}

/// `amount ≤ 0` always fails, with a tx consistent with that amount.
test prop_redeem_non_positive_amount(amount via fuzz.int_between(-1_000, 0)) {
  let datum = sample_ticket(None)
  !run_redeem(datum, amount, redeem_tx(datum, 3, amount))
}

// ------------------------------------------------------------------ vectors
// Asserted against spec/vectors/tickets.json.

test vector_ticket_datum_unlisted() {
  cbor.serialise(sample_ticket(None)) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e01818581c04040404040404040404040404040404040404040404040404040404581c01010101010101010101010101010101010101010101010101010101d8799f4040ff1a009896801a00b71b001901f41b000001a2ce8bd4001b000001a2d3b23000d87a80ff"
}

test vector_ticket_datum_listed() {
  cbor.serialise(sample_ticket(Some(11_000_000))) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e01818581c04040404040404040404040404040404040404040404040404040404581c01010101010101010101010101010101010101010101010101010101d8799f4040ff1a009896801a00b71b001901f41b000001a2ce8bd4001b000001a2d3b23000d8799f1a00a7d8c0ffff"
}

test vector_ticket_datum_listed_free() {
  cbor.serialise(sample_ticket(Some(0))) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e01818581c04040404040404040404040404040404040404040404040404040404581c01010101010101010101010101010101010101010101010101010101d8799f4040ff1a009896801a00b71b001901f41b000001a2ce8bd4001b000001a2d3b23000d8799f00ffff"
}

test vector_ticket_action_list() {
  cbor.serialise(types.List { price: 11_000_000 }) == #"d8799f1a00a7d8c0ff"
}

test vector_ticket_action_list_zero() {
  cbor.serialise(types.List { price: 0 }) == #"d8799f00ff"
}

test vector_ticket_action_unlist() {
  cbor.serialise(Unlist) == #"d87a80"
}

test vector_ticket_action_buy_resale() {
  cbor.serialise(BuyResale { buyer }) == #"d87b9f581c04040404040404040404040404040404040404040404040404040404ff"
}

test vector_ticket_action_redeem() {
  cbor.serialise(Redeem { code: "DRINK", amount: 2 }) == #"d87c9f454452494e4b02ff"
}

test vector_ticket_action_withdraw() {
  cbor.serialise(Withdraw) == #"d87d80"
}

// ---------------------------------------------------------------- Withdraw
// spec/carrot.md §7.4 (Withdraw), plan L2.7, EC-L2-13/14. The owner moves the
// ticket (222 and vouchers) to their wallet, after `withdraw_from` (no event
// reference) or before it with the event `Cancelled`.

/// The ticket and its vouchers in the owner's wallet.
fn withdrawn_output(datum: TicketDatum) -> Output {
  Output { ..base.key_output(datum.owner, 0), value: ticket_value() }
}

/// `datum` withdrawn to the owner's wallet, signed by the owner, valid in the
/// hour from `lower`. No Settings and no event reference.
fn withdraw_tx_from(datum: TicketDatum, lower: Int) -> Transaction {
  mock_tx()
    |> with_input(mock_input(0, ticket_output(datum)))
    |> with_output(withdrawn_output(datum))
    |> with_signer(datum.owner)
    |> with_validity(Some(lower), Some(lower + 3_600_000))
}

/// Before `withdraw_from` (the hour before it), with `event` referenced.
fn early_withdraw_tx(datum: TicketDatum, event: EventDatum) -> Transaction {
  withdraw_tx_from(datum, datum.withdraw_from - 3_600_000)
    |> with_event_ref(event)
}

fn run_withdraw(datum: TicketDatum, tx: Transaction) -> Bool {
  validate_withdraw(datum, mock_ref(0), tx)
}

fn cancelled_event() -> EventDatum {
  EventDatum { ..new_event(100, 1, []), status: Cancelled }
}

/// Plan L2.7: after `withdraw_from`, no event reference needed.
test withdraw_after_withdraw_from() {
  let datum = sample_ticket(None)
  run_withdraw(datum, withdraw_tx_from(datum, datum.withdraw_from))
}

/// Before the date, the event (authenticated by `E.EVENT`) is cancelled.
test withdraw_before_the_date_event_cancelled() {
  let datum = sample_ticket(None)
  run_withdraw(datum, early_withdraw_tx(datum, cancelled_event()))
}

/// A listed ticket can be withdrawn: the listing ends with it.
test withdraw_listed_ticket() {
  let datum = listed_ticket()
  run_withdraw(datum, withdraw_tx_from(datum, datum.withdraw_from))
}

test withdraw_before_the_date_event_on_sale() {
  let datum = sample_ticket(None)
  !run_withdraw(datum, early_withdraw_tx(datum, new_event(100, 1, [])))
}

/// A fake "cancelled event": a `Cancelled` datum at the event address without
/// `E.EVENT`. `event_ref` finds no event.
test withdraw_fake_cancelled_event_without_the_nft() fail {
  let datum = sample_ticket(None)
  let tx = withdraw_tx_from(datum, datum.withdraw_from - 3_600_000)
    |> base.with_reference_input(
        mock_input(
          901,
          script_output(
            base.event_script,
            assets.from_lovelace(2_000_000),
            cancelled_event(),
          ),
        ),
      )
  run_withdraw(datum, tx)
}

test withdraw_without_the_owner_signature() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    withdraw_tx_from(datum, datum.withdraw_from)
      |> signed_by_only([stranger]),
  )
}

/// EC-L2-13: the 222 goes back to the tickets address (a free datum change).
test withdraw_222_back_to_the_tickets_address() {
  let datum = sample_ticket(None)
  !run_withdraw(
    datum,
    withdraw_tx_from(datum, datum.withdraw_from)
      |> with_outputs(
          [ticket_output(TicketDatum { ..datum, withdraw_from: 0 })],
        ),
  )
}
