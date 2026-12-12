//// Composition tests: one full transaction, every script it would run.
////
//// Validator modules cannot be imported, so these run the library functions
//// the validators delegate to (`carrot/ticket_mint`, `carrot/ticket_reference`,
//// `carrot/tickets`) against the same `Transaction`. A tx is valid only if every script passes;
//// an attack is stopped if at least one fails.

use aiken/collection/list
use cardano/address.{from_script, from_verification_key}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use carrot/cip68.{lot_token_name, reference_token_name, user_token_name}
use carrot/escrow.{
  release_shares, validate_escrow_spend, validate_escrow_withdraw,
}
use carrot/fixtures/base.{
  buyer, distribution_date, drink, escrow_script, event_date, event_script,
  merch, mock_ref, platform_pkh, reference_script, sample_config, settings_name,
  settings_policy, staff_a, stranger, tickets_script, with_event_ref,
  with_reference_input, with_settings, with_signer, with_validity,
}
use carrot/fixtures/escrow.{
  distributing_event, escrow_batch, escrow_utxo, release_tx,
} as escrow_fixtures
use carrot/fixtures/event.{new_event, staff_list}
use carrot/fixtures/lot as lot_fixtures
use carrot/lot.{LotParams, validate_buy}
use carrot/ticket_mint.{
  validate_burn_ticket, validate_mint_ticket, validate_redeem_voucher,
}
use carrot/ticket_reference.{validate_burn_reference}
use carrot/tickets.{
  validate_buy_resale, validate_list, validate_redeem, validate_unlist,
  validate_withdraw,
}
use carrot/types.{
  Cancelled, Currency, EscrowDatum, EventDatum, LotDatum, Percentage,
  PlatformConfig, Refund, Release, StaffMember, TicketDatum,
}

const policy_e: PolicyId =
  #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0"

const policy_q: PolicyId =
  #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

const reference_hash =
  #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

const lot_hash = #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"

const holder = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

fn out_ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: index,
  }
}

fn ada(lovelace: Int) -> Assets {
  assets.from_lovelace(lovelace)
}

/// UTxO at `ticket_reference` holding `P.100(n)`.
fn reference_utxo(index: Int, policy: PolicyId, n: Int) -> Input {
  Input {
    output_reference: out_ref(index),
    output: Output {
      address: from_script(reference_hash),
      value: ada(2_000_000) |> assets.add(policy, reference_token_name(n), 1),
      datum: InlineDatum(Void),
      reference_script: None,
    },
  }
}

/// Wallet UTxO holding `P.222(n)` and `v` vouchers (after `Withdraw`).
fn wallet_utxo(index: Int, policy: PolicyId, n: Int, v: Int) -> Input {
  Input {
    output_reference: out_ref(index),
    output: Output {
      address: from_verification_key(holder),
      value: ada(2_000_000)
        |> assets.add(policy, user_token_name(n), 1)
        |> assets.add(policy, drink, v),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn lot_utxo(index: Int) -> Input {
  Input {
    output_reference: out_ref(index),
    output: Output {
      address: from_script(lot_hash),
      value: ada(2_000_000) |> assets.add(policy_e, lot_token_name, 1),
      datum: InlineDatum(Void),
      reference_script: None,
    },
  }
}

fn mint_of(entries: List<(PolicyId, AssetName, Int)>) -> Assets {
  list.foldl(
    entries,
    assets.zero,
    fn((p, name, q), acc) { assets.add(acc, p, name, q) },
  )
}

fn tx(inputs: List<Input>, entries: List<(PolicyId, AssetName, Int)>) {
  Transaction { ..placeholder, inputs, mint: mint_of(entries) }
}

fn burn_pair(policy: PolicyId, n: Int) -> List<(PolicyId, AssetName, Int)> {
  [(policy, user_token_name(n), -1), (policy, reference_token_name(n), -1)]
}

/// Every script the tx runs: `E` with its redeemer, plus `BurnReference` for
/// each `ticket_reference` input.
fn all_pass(
  e_branch: fn(PolicyId, Transaction) -> Bool,
  reference_refs: List<OutputReference>,
  tx: Transaction,
) -> Bool {
  and {
    e_branch(policy_e, tx),
    list.all(reference_refs, fn(r) { validate_burn_reference(r, tx) }),
  }
}

// --- Burning a ticket: BurnTicket (E) + BurnReference (ticket_reference) ---

test burn_ticket_with_reference_and_vouchers() {
  let t = tx(
    [wallet_utxo(0, policy_e, 24, 2), reference_utxo(1, policy_e, 24)],
    list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)]),
  )
  all_pass(validate_burn_ticket, [out_ref(1)], t)
}

test burn_two_tickets_in_one_tx() {
  let t = tx(
    [
      wallet_utxo(0, policy_e, 1, 0),
      wallet_utxo(1, policy_e, 2, 0),
      reference_utxo(2, policy_e, 1),
      reference_utxo(3, policy_e, 2),
    ],
    list.concat(burn_pair(policy_e, 1), burn_pair(policy_e, 2)),
  )
  all_pass(validate_burn_ticket, [out_ref(2), out_ref(3)], t)
}

/// With the pair burnt, only `BurnTicket` accepts the mint: no other branch
/// of `E` can be used to authorise it.
test burn_mint_only_accepted_by_burn_ticket() {
  let t = tx(
    [wallet_utxo(0, policy_e, 24, 0), reference_utxo(1, policy_e, 24)],
    burn_pair(policy_e, 24),
  )
  and {
    all_pass(validate_burn_ticket, [out_ref(1)], t),
    !all_pass(validate_redeem_voucher, [out_ref(1)], t),
    !all_pass(validate_mint_ticket, [out_ref(1)], t),
  }
}

/// EC-L2-03: burning the 222 alone (the 100 stays at `ticket_reference`) is
/// rejected by `E` whatever the redeemer.
test burn_222_alone_is_rejected() {
  let t = tx(
    [wallet_utxo(0, policy_e, 24, 0)],
    [(policy_e, user_token_name(24), -1)],
  )
  and {
    !validate_burn_ticket(policy_e, t),
    !validate_redeem_voucher(policy_e, t),
    !validate_mint_ticket(policy_e, t),
  }
}

/// Two reference UTxOs spent but only one pair burnt: the other one's
/// `BurnReference` fails.
test spend_two_references_burn_one_pair() fail {
  let t = tx(
    [
      wallet_utxo(0, policy_e, 1, 0),
      reference_utxo(1, policy_e, 1),
      reference_utxo(2, policy_e, 2),
    ],
    burn_pair(policy_e, 1),
  )
  all_pass(validate_burn_ticket, [out_ref(1), out_ref(2)], t)
}

/// An attacker burning a pair of its own policy `Q` cannot use it to release
/// `E.100(n)` from `ticket_reference`.
test foreign_pair_cannot_release_reference() fail {
  let t = tx(
    [reference_utxo(0, policy_e, 24), wallet_utxo(1, policy_q, 24, 0)],
    burn_pair(policy_q, 24),
  )
  validate_burn_reference(out_ref(0), t)
}

/// Releasing the 100 while also re-minting the same number under `E` is
/// rejected: `BurnTicket` forbids positive quantities and the net mint is
/// not a burn.
test burn_and_remint_same_tx_is_rejected() {
  let t = tx(
    [lot_utxo(0), reference_utxo(1, policy_e, 24)],
    [
      (policy_e, user_token_name(24), -1),
      (policy_e, reference_token_name(24), -1),
      (policy_e, user_token_name(25), 1),
      (policy_e, reference_token_name(25), 1),
    ],
  )
  and {
    !validate_burn_ticket(policy_e, t),
    !validate_mint_ticket(policy_e, t),
  }
}

// --- Primary sale shape: MintTicket ----------------------------------------

/// The mint of a `Buy` tx (lot input, pair + vouchers): `E` accepts it only
/// as `MintTicket`. `lot.Buy` (L1) checks the number and the outputs.
test buy_mint_only_accepted_by_mint_ticket() {
  let t = tx(
    [lot_utxo(0), wallet_utxo(1, policy_q, 9, 0)],
    [
      (policy_e, user_token_name(24), 1),
      (policy_e, reference_token_name(24), 1),
      (policy_e, drink, 3),
    ],
  )
  and {
    validate_mint_ticket(policy_e, t),
    !validate_redeem_voucher(policy_e, t),
    !validate_burn_ticket(policy_e, t),
  }
}

/// A `Buy` tx cannot also spend a reference UTxO: the 100 it holds is not
/// burnt.
test buy_cannot_release_a_reference() fail {
  let t = tx(
    [lot_utxo(0), reference_utxo(1, policy_e, 3)],
    [
      (policy_e, user_token_name(24), 1),
      (policy_e, reference_token_name(24), 1),
    ],
  )
  all_pass(validate_mint_ticket, [out_ref(1)], t)
}

// --- Voucher redemption: RedeemVoucher -------------------------------------

/// Redeeming vouchers cannot release a reference UTxO.
test redeem_cannot_release_a_reference() fail {
  let t = tx(
    [wallet_utxo(0, policy_e, 24, 3), reference_utxo(1, policy_e, 24)],
    [(policy_e, drink, -2)],
  )
  all_pass(validate_redeem_voucher, [out_ref(1)], t)
}

// --- Resale listings: List / Unlist (tickets) ---------------------------------
// A List/Unlist tx runs one `tickets` spend per ticket input and nothing else
// (Settings is a reference input; nothing is minted).

fn ticket_datum(n: Int, listed: Option<Int>) -> TicketDatum {
  TicketDatum {
    event_policy: policy_e,
    number: n,
    owner: buyer,
    organizer: holder,
    currency: Currency { policy: "", name: "" },
    original_price: 10_000_000,
    max_price: 12_000_000,
    resale_fee: 500,
    resale_close: event_date,
    withdraw_from: distribution_date,
    listed,
  }
}

fn ticket_value(n: Int, v: Int) -> Assets {
  ada(2_000_000)
    |> assets.add(policy_e, user_token_name(n), 1)
    |> assets.add(policy_e, drink, v)
}

fn ticket_output(value: Assets, datum: TicketDatum) -> Output {
  Output {
    address: from_script(tickets_script),
    value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

/// Ticket `n` at the tickets script, with 2 vouchers.
fn ticket_utxo(index: Int, n: Int, listed: Option<Int>) -> Input {
  Input {
    output_reference: out_ref(index),
    output: ticket_output(ticket_value(n, 2), ticket_datum(n, listed)),
  }
}

/// Continuation of ticket `n` with 2 vouchers.
fn ticket_next(n: Int, listed: Option<Int>) -> Output {
  ticket_output(ticket_value(n, 2), ticket_datum(n, listed))
}

/// A tx signed by the owner, valid before `resale_close`.
fn listing_tx(inputs: List<Input>, outputs: List<Output>) -> Transaction {
  Transaction { ..placeholder, inputs, outputs }
    |> with_signer(buyer)
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
}

fn list_ok(index: Int, n: Int, price: Int, t: Transaction) -> Bool {
  validate_list(
    settings_policy,
    settings_name,
    ticket_datum(n, None),
    price,
    out_ref(index),
    t,
  )
}

fn unlist_ok(index: Int, n: Int, price: Int, t: Transaction) -> Bool {
  validate_unlist(ticket_datum(n, Some(price)), out_ref(index), t)
}

test list_with_settings_reference() {
  let t = listing_tx(
    [ticket_utxo(0, 24, None)],
    [ticket_next(24, Some(11_000_000))],
  )
    |> with_settings(sample_config())
  list_ok(0, 24, 11_000_000, t)
}

test list_two_tickets_in_one_tx() {
  let t = listing_tx(
    [ticket_utxo(0, 1, None), ticket_utxo(1, 2, None)],
    [ticket_next(1, Some(5_000_000)), ticket_next(2, Some(6_000_000))],
  )
    |> with_settings(sample_config())
  and {
    list_ok(0, 1, 5_000_000, t),
    list_ok(1, 2, 6_000_000, t),
  }
}

/// Invariant 6: unlisting needs no Settings, even with several tickets.
test unlist_two_tickets_without_settings() {
  let t = listing_tx(
    [ticket_utxo(0, 1, Some(5_000_000)), ticket_utxo(1, 2, Some(6_000_000))],
    [ticket_next(1, None), ticket_next(2, None)],
  )
  and {
    unlist_ok(0, 1, 5_000_000, t),
    unlist_ok(1, 2, 6_000_000, t),
  }
}

/// Invariant 6: unlisting passes with the platform paused, while a List in
/// the same tx is stopped.
test paused_platform_stops_list_not_unlist() {
  let t = listing_tx(
    [ticket_utxo(0, 1, None), ticket_utxo(1, 2, Some(6_000_000))],
    [ticket_next(1, Some(5_000_000)), ticket_next(2, None)],
  )
    |> with_settings(PlatformConfig { ..sample_config(), paused: True })
  and {
    unlist_ok(1, 2, 6_000_000, t),
    !list_ok(0, 1, 5_000_000, t),
  }
}

/// Double satisfaction: one output holding both 222s (and both vouchers)
/// cannot be the continuation of the two tickets.
test two_tickets_one_merged_continuation_is_rejected() {
  let merged = ticket_output(
    ticket_value(1, 2) |> assets.merge(ticket_value(2, 2)),
    ticket_datum(1, Some(5_000_000)),
  )
  let t = listing_tx(
    [ticket_utxo(0, 1, None), ticket_utxo(1, 2, None)],
    [merged],
  )
    |> with_settings(sample_config())
  and {
    !list_ok(0, 1, 5_000_000, t),
    !list_ok(1, 2, 5_000_000, t),
  }
}

/// The continuations swap their datums: each 222 would end up with the other
/// ticket's number.
test two_tickets_with_swapped_datums_are_rejected() {
  let t = listing_tx(
    [ticket_utxo(0, 1, None), ticket_utxo(1, 2, None)],
    [
      ticket_output(ticket_value(1, 2), ticket_datum(2, Some(5_000_000))),
      ticket_output(ticket_value(2, 2), ticket_datum(1, Some(5_000_000))),
    ],
  )
    |> with_settings(sample_config())
  and {
    !list_ok(0, 1, 5_000_000, t),
    !list_ok(1, 2, 5_000_000, t),
  }
}

/// A List tx cannot burn a voucher: `RedeemVoucher` accepts the mint, but the
/// continuation must keep the input's vouchers.
test list_cannot_burn_a_voucher() {
  let t = Transaction {
    ..listing_tx(
      [ticket_utxo(0, 24, None)],
      [ticket_output(ticket_value(24, 1), ticket_datum(24, Some(5_000_000)))],
    ),
    mint: mint_of([(policy_e, drink, -1)]),
  }
    |> with_settings(sample_config())
  and {
    validate_redeem_voucher(policy_e, t),
    !list_ok(0, 24, 5_000_000, t),
  }
}

/// The burn side of `unlist_cannot_burn_the_ticket` is accepted on its own:
/// only the tickets script stops it.
test unlist_and_burn_mint_is_otherwise_valid() {
  let t = Transaction {
    ..listing_tx(
      [ticket_utxo(0, 24, Some(5_000_000)), reference_utxo(1, policy_e, 24)],
      [],
    ),
    mint: mint_of(list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)])),
  }
  all_pass(validate_burn_ticket, [out_ref(1)], t)
}

/// `Unlist` cannot take the 222 out of the contract (to burn it): it needs a
/// continuation holding it. Only `Withdraw` releases it (invariant 7).
test unlist_cannot_burn_the_ticket() fail {
  let t = Transaction {
    ..listing_tx(
      [ticket_utxo(0, 24, Some(5_000_000)), reference_utxo(1, policy_e, 24)],
      [],
    ),
    mint: mint_of(list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)])),
  }
  unlist_ok(0, 24, 5_000_000, t)
}

/// `List` cannot move the 222 to a wallet.
test list_cannot_move_the_ticket_to_a_wallet() fail {
  let t = listing_tx(
    [ticket_utxo(0, 24, None)],
    [
      Output {
        address: from_verification_key(stranger),
        value: ticket_value(24, 2),
        datum: InlineDatum(ticket_datum(24, Some(5_000_000))),
        reference_script: None,
      },
    ],
  )
    |> with_settings(sample_config())
  list_ok(0, 24, 5_000_000, t)
}

// --- Resale: BuyResale (tickets) ----------------------------------------------
// `stranger` sells; `buyer` buys. Fees on the 10 ADA `original_price`:
// organizer (`holder`) 5 % = 500 000, platform 1 % = 100 000. Nobody signs.

fn resale_datum(n: Int, price: Int) -> TicketDatum {
  TicketDatum { ..ticket_datum(n, Some(price)), owner: stranger }
}

fn resale_utxo(index: Int, n: Int, price: Int) -> Input {
  Input {
    output_reference: out_ref(index),
    output: ticket_output(ticket_value(n, 2), resale_datum(n, price)),
  }
}

/// Continuation of ticket `n` after the sale: owned by `buyer`, unlisted.
fn sold_next(n: Int, price: Int) -> Output {
  ticket_output(
    ticket_value(n, 2),
    TicketDatum { ..resale_datum(n, price), owner: buyer, listed: None },
  )
}

fn paid(pkh: ByteArray, lovelace: Int) -> Output {
  Output {
    address: from_verification_key(pkh),
    value: ada(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

/// A resale tx: valid before `resale_close`, Settings as a reference input,
/// no signers.
fn resale_tx(inputs: List<Input>, outputs: List<Output>) -> Transaction {
  Transaction { ..placeholder, inputs, outputs }
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
    |> with_settings(sample_config())
    |> with_event_ref(new_event(100, 1, []))
}

fn buy_ok(index: Int, n: Int, price: Int, t: Transaction) -> Bool {
  validate_buy_resale(
    settings_policy,
    settings_name,
    resale_datum(n, price),
    buyer,
    out_ref(index),
    t,
  )
}

test buy_resale_alone() {
  let t = resale_tx(
    [resale_utxo(0, 24, 11_000_000)],
    [
      sold_next(24, 11_000_000),
      paid(stranger, 11_000_000),
      paid(holder, 500_000),
      paid(platform_pkh, 100_000),
    ],
  )
  buy_ok(0, 24, 11_000_000, t)
}

/// X-9, EC-L2-09: two tickets of the same seller, one output paying a single
/// price. Each spend alone would see the price paid: both are rejected.
test buy_resale_two_tickets_one_seller_payment_is_rejected() {
  let t = resale_tx(
    [resale_utxo(0, 1, 11_000_000), resale_utxo(1, 2, 11_000_000)],
    [
      sold_next(1, 11_000_000),
      sold_next(2, 11_000_000),
      paid(stranger, 11_000_000),
      paid(holder, 1_000_000),
      paid(platform_pkh, 200_000),
    ],
  )
  and {
    !buy_ok(0, 1, 11_000_000, t),
    !buy_ok(1, 2, 11_000_000, t),
  }
}

/// One ticket per `BuyResale` tx, even with both prices paid in full: the
/// buyer makes two txs.
test buy_resale_two_tickets_both_paid_is_rejected() {
  let t = resale_tx(
    [resale_utxo(0, 1, 11_000_000), resale_utxo(1, 2, 11_000_000)],
    [
      sold_next(1, 11_000_000),
      sold_next(2, 11_000_000),
      paid(stranger, 22_000_000),
      paid(holder, 1_000_000),
      paid(platform_pkh, 200_000),
    ],
  )
  and {
    !buy_ok(0, 1, 11_000_000, t),
    !buy_ok(1, 2, 11_000_000, t),
  }
}

/// `BuyResale` next to another `tickets` branch (the buyer unlists one of
/// their own tickets): `Unlist` passes, `BuyResale` does not (one input at the
/// tickets script), so the tx is rejected.
test buy_resale_with_unlist_of_another_ticket_is_rejected() {
  let t = resale_tx(
    [resale_utxo(0, 24, 11_000_000), ticket_utxo(1, 25, Some(9_000_000))],
    [
      sold_next(24, 11_000_000),
      ticket_next(25, None),
      paid(stranger, 11_000_000),
      paid(holder, 500_000),
      paid(platform_pkh, 100_000),
    ],
  )
    |> with_signer(buyer)
  and {
    unlist_ok(1, 25, 9_000_000, t),
    !buy_ok(0, 24, 11_000_000, t),
  }
}

/// `BuyResale` next to branches of other scripts: the buyer burns an old
/// ticket of theirs from the wallet in the same tx. `tickets` (BuyResale),
/// `E` (BurnTicket) and `ticket_reference` (BurnReference) all pass.
test buy_resale_with_burn_of_a_wallet_ticket() {
  let t = Transaction {
    ..resale_tx(
      [
        resale_utxo(0, 24, 11_000_000),
        wallet_utxo(1, policy_e, 7, 1),
        reference_utxo(2, policy_e, 7),
      ],
      [
        sold_next(24, 11_000_000),
        paid(stranger, 11_000_000),
        paid(holder, 500_000),
        paid(platform_pkh, 100_000),
      ],
    ),
    mint: mint_of(list.concat(burn_pair(policy_e, 7), [(policy_e, drink, -1)])),
  }
  and {
    buy_ok(0, 24, 11_000_000, t),
    all_pass(validate_burn_ticket, [out_ref(2)], t),
  }
}

/// The bought ticket cannot be burnt in the same tx: without a continuation
/// holding its 222, `BuyResale` fails.
test buy_resale_and_burn_the_bought_ticket() fail {
  let t = Transaction {
    ..resale_tx(
      [resale_utxo(0, 24, 11_000_000), reference_utxo(1, policy_e, 24)],
      [
        paid(stranger, 11_000_000),
        paid(holder, 500_000),
        paid(platform_pkh, 100_000),
      ],
    ),
    mint: mint_of(list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)])),
  }
  buy_ok(0, 24, 11_000_000, t)
}

// --- Voucher types: lot.Buy + MintTicket (L2.12) ---------------------------
// A real purchase with the round of `["DRINK", "MERCH", "DRINK"]` and two
// vouchers per ticket. Ticket 2 takes indices 2, 3 → DRINK, DRINK; ticket 3
// takes 4, 5 → MERCH, DRINK.

fn typed_lot_buy(sold: Int, tx: Transaction) -> Bool {
  validate_buy(
    LotParams {
      settings_policy,
      settings_name,
      tickets_script,
      reference_script,
      escrow_script,
    },
    LotDatum { event_policy: policy_e, first: 1, last: 3, sold },
    buyer,
    mock_ref(20),
    tx,
  )
}

fn typed_event() -> EventDatum {
  EventDatum {
    ..new_event(25, 10, []),
    vouchers: ["DRINK", "MERCH", "DRINK"],
    vouchers_per_ticket: 2,
  }
}

test buy_with_voucher_types_runs_lot_and_policy() {
  let t = lot_fixtures.buy_tx(typed_event(), 1, 3, 2)
  and {
    assets.quantity_of(t.mint, policy_e, merch) == 1,
    assets.quantity_of(t.mint, policy_e, drink) == 1,
    typed_lot_buy(2, t),
    validate_mint_ticket(policy_e, t),
    !validate_redeem_voucher(policy_e, t),
    !validate_burn_ticket(policy_e, t),
  }
}

/// The buyer of ticket 3 takes ticket 2's DRINK, DRINK instead of its MERCH,
/// DRINK (mint and ticket output agree). `MintTicket` accepts the shape;
/// `lot.Buy` refuses it.
test buy_with_the_wrong_voucher_types_is_rejected() {
  let t = lot_fixtures.buy_tx(typed_event(), 1, 3, 2)
  let swap = fn(value) {
    value
      |> assets.add(policy_e, merch, -1)
      |> assets.add(policy_e, drink, 1)
  }
  let cheat = Transaction {
    ..t,
    mint: swap(t.mint),
    outputs: list.map(
      t.outputs,
      fn(o) {
        if assets.quantity_of(o.value, policy_e, merch) == 1 {
          Output { ..o, value: swap(o.value) }
        } else {
          o
        }
      },
    ),
  }
  and {
    validate_mint_ticket(policy_e, cheat),
    !typed_lot_buy(2, cheat),
  }
}

/// Issue #1: a primary sale and a resale in one tx would let the single
/// platform fee output (750 000 for the primary sale) also count for the
/// resale's 100 000. `BuyResale` passes on its own; `lot.Buy` refuses any
/// input at the tickets script, so the tx is rejected.
test buy_resale_with_a_primary_sale_is_rejected() {
  let primary = lot_fixtures.buy_tx(new_event(25, 10, []), 1, 3, 1)
    |> with_validity(Some(event_date - 3_600_000), Some(event_date - 1))
  let t = Transaction {
    ..primary,
    inputs: list.concat(primary.inputs, [resale_utxo(5, 24, 11_000_000)]),
    outputs: list.concat(
      primary.outputs,
      [
        sold_next(24, 11_000_000),
        paid(stranger, 11_000_000),
        paid(holder, 500_000),
      ],
    ),
  }
  let lot_buy = fn(tx) {
    validate_buy(
      LotParams {
        settings_policy,
        settings_name,
        tickets_script,
        reference_script,
        escrow_script,
      },
      LotDatum { event_policy: policy_e, first: 1, last: 3, sold: 1 },
      buyer,
      mock_ref(20),
      tx,
    )
  }
  and {
    lot_buy(primary),
    buy_ok(5, 24, 11_000_000, t),
    !lot_buy(t),
  }
}

// --- Voucher redemption: Redeem (tickets) + RedeemVoucher (E) ------------------
// The owner (`buyer`) and the active staff member `staff_a` sign, in the hour
// before `distribution_date`, with the `OnSale` event as a reference input.
// The tx runs `tickets.Redeem` for the ticket and `E` as `RedeemVoucher`.

fn door_event() -> EventDatum {
  new_event(
    100,
    1,
    [
      StaffMember {
        pkh: staff_a,
        payment: Percentage { bp: 1_000 },
        active: True,
      },
    ],
  )
}

/// Ticket `n` (unlisted unless `listed`) holding `v` vouchers.
fn voucher_utxo(index: Int, n: Int, listed: Option<Int>, v: Int) -> Input {
  Input {
    output_reference: out_ref(index),
    output: ticket_output(ticket_value(n, v), ticket_datum(n, listed)),
  }
}

fn door_tx(inputs: List<Input>, outputs: List<Output>, burn: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs,
    outputs,
    mint: mint_of([(policy_e, drink, -burn)]),
  }
    |> with_event_ref(door_event())
    |> with_signer(staff_a)
    |> with_signer(buyer)
    |> with_validity(
        Some(distribution_date - 3_600_000),
        Some(distribution_date - 1),
      )
}

fn redeem_ok(
  index: Int,
  n: Int,
  listed: Option<Int>,
  amount: Int,
  t: Transaction,
) -> Bool {
  validate_redeem(ticket_datum(n, listed), "DRINK", amount, out_ref(index), t)
}

/// Both scripts of a redemption pass: 2 of 3 vouchers burnt.
test redeem_runs_tickets_and_policy() {
  let t = door_tx(
    [voucher_utxo(0, 24, None, 3)],
    [ticket_next_with(24, None, 1)],
    2,
  )
  and {
    redeem_ok(0, 24, None, 2, t),
    validate_redeem_voucher(policy_e, t),
  }
}

// --- Voucher types: Redeem + RedeemVoucher (L2.12) -------------------------
// Ticket 24 holds 3 DRINK and 2 MERCH.

fn typed_ticket_value(entries: List<(AssetName, Int)>) -> Assets {
  list.foldl(
    entries,
    ada(2_000_000) |> assets.add(policy_e, user_token_name(24), 1),
    fn((name, q), acc) { assets.add(acc, policy_e, name, q) },
  )
}

fn typed_door_tx(
  burn: List<(AssetName, Int)>,
  kept: List<(AssetName, Int)>,
) -> Transaction {
  Transaction {
    ..door_tx(
      [
        Input {
          output_reference: out_ref(0),
          output: ticket_output(
            typed_ticket_value([(drink, 3), (merch, 2)]),
            ticket_datum(24, None),
          ),
        },
      ],
      [ticket_output(typed_ticket_value(kept), ticket_datum(24, None))],
      0,
    ),
    mint: mint_of(list.map(burn, fn((name, q)) { (policy_e, name, q) })),
  }
}

fn typed_redeem(code: ByteArray, amount: Int, t: Transaction) -> Bool {
  validate_redeem(ticket_datum(24, None), code, amount, out_ref(0), t)
}

/// One MERCH redeemed: both scripts pass and the DRINKs stay.
test redeem_one_voucher_type_runs_tickets_and_policy() {
  let t = typed_door_tx([(merch, -1)], [(drink, 3), (merch, 1)])
  and {
    typed_redeem("MERCH", 1, t),
    validate_redeem_voucher(policy_e, t),
  }
}

/// Two types burnt in one tx: `RedeemVoucher` and `Redeem` both refuse.
test redeem_two_voucher_types_is_rejected() {
  let t = typed_door_tx([(drink, -1), (merch, -1)], [(drink, 2), (merch, 1)])
  and {
    !validate_redeem_voucher(policy_e, t),
    !typed_redeem("MERCH", 1, t),
    !typed_redeem("DRINK", 1, t),
  }
}

/// The redeemer names MERCH but a DRINK is burnt: `E` accepts the burn,
/// `tickets` does not.
test redeem_another_voucher_type_than_the_redeemer_is_rejected() {
  let t = typed_door_tx([(drink, -1)], [(drink, 2), (merch, 2)])
  and {
    validate_redeem_voucher(policy_e, t),
    !typed_redeem("MERCH", 1, t),
  }
}

/// Continuation of ticket `n` holding `v` vouchers.
fn ticket_next_with(n: Int, listed: Option<Int>, v: Int) -> Output {
  ticket_output(ticket_value(n, v), ticket_datum(n, listed))
}

/// EC-L2-12: two tickets, a single aggregated burn of 2. `E` accepts the
/// burn and each `Redeem` alone would see `{VOUCHER_DRINK: -2}` with its
/// continuation emptied; the other 2 vouchers go to a wallet. Both spends
/// are rejected (one ticket per tx).
test redeem_two_tickets_one_aggregated_burn_is_rejected() {
  let t = door_tx(
    [voucher_utxo(0, 1, None, 2), voucher_utxo(1, 2, None, 2)],
    [
      ticket_next_with(1, None, 0),
      ticket_next_with(2, None, 0),
      Output {
        address: from_verification_key(buyer),
        value: ada(2_000_000) |> assets.add(policy_e, drink, 2),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    2,
  )
  and {
    validate_redeem_voucher(policy_e, t),
    !redeem_ok(0, 1, None, 2, t),
    !redeem_ok(1, 2, None, 2, t),
  }
}

/// EC-L2-12: one ticket per tx even when both burns are complete.
test redeem_two_tickets_both_burnt_is_rejected() {
  let t = door_tx(
    [voucher_utxo(0, 1, None, 2), voucher_utxo(1, 2, None, 2)],
    [ticket_next_with(1, None, 0), ticket_next_with(2, None, 0)],
    4,
  )
  and {
    validate_redeem_voucher(policy_e, t),
    !redeem_ok(0, 1, None, 4, t),
    !redeem_ok(1, 2, None, 4, t),
  }
}

/// `Redeem` next to an `Unlist` of another ticket: one input at the tickets
/// script, so the redemption is rejected.
test redeem_with_unlist_of_another_ticket_is_rejected() {
  let t = door_tx(
    [voucher_utxo(0, 24, None, 3), ticket_utxo(1, 25, Some(9_000_000))],
    [ticket_next_with(24, None, 1), ticket_next(25, None)],
    2,
  )
  and {
    unlist_ok(1, 25, 9_000_000, t),
    validate_redeem_voucher(policy_e, t),
    !redeem_ok(0, 24, None, 2, t),
  }
}

/// EC-L2-11: a staff member redeems their own ticket alone. `E` accepts the
/// burn; `tickets` does not.
test redeem_staff_own_ticket_is_rejected() {
  let datum = TicketDatum { ..ticket_datum(24, None), owner: staff_a }
  let t = Transaction {
    ..door_tx(
      [
        Input {
          output_reference: out_ref(0),
          output: ticket_output(ticket_value(24, 3), datum),
        },
      ],
      [ticket_output(ticket_value(24, 1), datum)],
      2,
    ),
    extra_signatories: [staff_a],
  }
  and {
    validate_redeem_voucher(policy_e, t),
    !validate_redeem(datum, "DRINK", 2, out_ref(0), t),
  }
}

/// EC-L2-10: a listed ticket cannot be redeemed (a buyer would get it
/// without vouchers). `E` accepts the burn; `tickets` does not.
test redeem_listed_ticket_is_rejected() {
  let t = door_tx(
    [voucher_utxo(0, 24, Some(9_000_000), 3)],
    [ticket_next_with(24, Some(9_000_000), 1)],
    2,
  )
  and {
    validate_redeem_voucher(policy_e, t),
    !redeem_ok(0, 24, Some(9_000_000), 2, t),
  }
}

/// A fake event: an `OnSale` datum at the event address without `E.EVENT`
/// (the real event is not referenced). `event_ref` finds no event.
test redeem_fake_event_without_the_nft_is_rejected() fail {
  let t = Transaction {
    ..door_tx(
      [voucher_utxo(0, 24, None, 3)],
      [ticket_next_with(24, None, 1)],
      2,
    ),
    reference_inputs: [],
  }
    |> with_reference_input(
        Input {
          output_reference: out_ref(901),
          output: Output {
            address: from_script(event_script),
            value: ada(2_000_000),
            datum: InlineDatum(door_event()),
            reference_script: None,
          },
        },
      )
  redeem_ok(0, 24, None, 2, t)
}

/// A fake event of another policy `Q` (its own `Q.EVENT`, `OnSale`) next to
/// the real `E` event, cancelled: `event_ref(E)` reads the real one.
test redeem_event_of_another_policy_is_ignored() {
  let t = Transaction {
    ..door_tx(
      [voucher_utxo(0, 24, None, 3)],
      [ticket_next_with(24, None, 1)],
      2,
    ),
    reference_inputs: [],
  }
    |> with_event_ref(EventDatum { ..door_event(), event_policy: policy_q })
    |> with_event_ref(EventDatum { ..door_event(), status: Cancelled })
  and {
    validate_redeem_voucher(policy_e, t),
    !redeem_ok(0, 24, None, 2, t),
  }
}

/// Only an event of another policy is referenced: no `E` event at all.
test redeem_only_an_event_of_another_policy_is_rejected() fail {
  let t = Transaction {
    ..door_tx(
      [voucher_utxo(0, 24, None, 3)],
      [ticket_next_with(24, None, 1)],
      2,
    ),
    reference_inputs: [],
  }
    |> with_event_ref(EventDatum { ..door_event(), event_policy: policy_q })
  redeem_ok(0, 24, None, 2, t)
}

// --- Withdraw, then burn: Withdraw (tickets), then BurnTicket (E) + ---------
// --- BurnReference (ticket_reference) --------------------------------------
// Plan L2.7: tx A moves ticket 24 (222 and 2 vouchers) from the tickets script
// to the holder's wallet; tx B burns it from the wallet together with its 100.

test withdraw_then_burn_ticket_reference_and_vouchers() {
  let withdrawn = wallet_utxo(0, policy_e, 24, 2)
  let datum = TicketDatum {
    ..ticket_datum(24, Some(11_000_000)),
    owner: holder,
  }
  let tx_a = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: out_ref(0),
        output: ticket_output(ticket_value(24, 2), datum),
      },
    ],
    outputs: [withdrawn.output],
  }
    |> with_signer(holder)
    |> with_validity(Some(distribution_date), None)
  let tx_b = tx(
    [withdrawn, reference_utxo(1, policy_e, 24)],
    list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)]),
  )
  and {
    validate_withdraw(datum, out_ref(0), tx_a),
    all_pass(validate_burn_ticket, [out_ref(1)], tx_b),
  }
}

// --- Release: escrow spends (Release) + withdraw-zero (Release) ---------------
// Plan L2.8: every escrow input runs the spend handler, which only demands the
// withdrawal from the escrow's own stake credential; the withdraw handler runs
// the batch rule once.

/// Every script a `Release` tx runs: one spend per escrow input and the
/// withdraw-zero.
fn release_passes(t: Transaction) -> Bool {
  and {
    list.all(
      t.inputs,
      fn(input) {
        if input.output.address.payment_credential == address.Script(
          escrow_script,
        ) {
          expect InlineDatum(raw) = input.output.datum
          expect datum: EscrowDatum = raw
          validate_escrow_spend(datum, Release, input.output_reference, t)
        } else {
          True
        }
      },
    ),
    validate_escrow_withdraw(Release, address.Script(escrow_script), t),
  }
}

/// Payouts of `release_shares` for `n` escrow inputs of 10 ADA.
fn release_payouts(n: Int, event: EventDatum) -> List<Output> {
  let (shares, organizer_share) = release_shares(n * 10_000_000, event.staff)
  [
    paid(event.organizer, organizer_share),
    ..list.map(shares, fn(Pair(pkh, share)) { paid(pkh, share) })
  ]
}

/// 3 escrow inputs, 2 staff members: 3 spends + 1 withdraw pass.
test release_three_spends_and_the_withdrawal() {
  let event = distributing_event(staff_list(2, 1000))
  release_passes(release_tx(escrow_batch(3), event, release_payouts(3, event)))
}

/// Without the withdrawal no spend passes: the batch rule cannot be skipped.
test release_without_the_withdrawal_is_rejected() fail {
  let event = distributing_event(staff_list(2, 1000))
  let t = release_tx(escrow_batch(3), event, release_payouts(3, event))
  release_passes(Transaction { ..t, withdrawals: [] })
}

/// 40 escrow inputs plus the executor's wallet input for fees.
fn budget_inputs() -> List<Input> {
  [
    Input { output_reference: out_ref(500), output: paid(stranger, 5_000_000) },
    ..escrow_batch(40)
  ]
}

/// ExUnits (plan L2.8, D-13): 40 escrow inputs (+ 1 wallet input) and 10
/// staff members of 10 % (the organizer gets 0, so 10 payouts): 40 spends +
/// 1 withdraw on the same tx. Includes building the fixture: see `release_budget_fixture_only`.
test release_budget_40_inputs_10_staff() {
  let event = distributing_event(staff_list(10, 1000))
  release_passes(release_tx(budget_inputs(), event, release_payouts(40, event)))
}

/// Baseline of the test above: the same fixture without running any script,
/// to subtract its cost from the measurement.
test release_budget_fixture_only() {
  let event = distributing_event(staff_list(10, 1000))
  let t = release_tx(budget_inputs(), event, release_payouts(40, event))
  list.length(t.inputs) == 41 && list.length(t.outputs) == 11
}

/// Withdraw alone with 40 inputs and 10 staff (fixture included).
test release_budget_withdraw_only() {
  let event = distributing_event(staff_list(10, 1000))
  let t = release_tx(budget_inputs(), event, release_payouts(40, event))
  validate_escrow_withdraw(Release, address.Script(escrow_script), t)
}

/// Regression of hallazgo L2.8 (double satisfaction across scripts): a
/// `Release` of event Q and a `BuyResale` of a ticket of event E in the same
/// tx. The seller (`stranger`) is the only staff member of Q at 100 %: one
/// 20 ADA output would satisfy both their Release share and the 11 ADA resale
/// price. `BuyResale` alone passes (`resale_next_to_a_release_passes_alone`),
/// but `Release` rejects any input of another script, so the tx fails.
fn resale_and_release_tx() -> Transaction {
  let q_event = EventDatum {
    ..distributing_event(
      [
        StaffMember {
          pkh: stranger,
          payment: Percentage { bp: 10_000 },
          active: True,
        },
      ],
    ),
    event_policy: policy_q,
  }
  let escrows = [
    escrow_utxo(policy_q, 1, 10_000_000),
    escrow_utxo(policy_q, 2, 10_000_000),
  ]
  resale_tx(
    [resale_utxo(0, 24, 11_000_000), ..escrows],
    [
      sold_next(24, 11_000_000),
      paid(stranger, 20_000_000),
      paid(holder, 500_000),
      paid(platform_pkh, 100_000),
    ],
  )
    |> with_event_ref(q_event)
    |> escrow_fixtures.with_escrow_withdrawal
}

test release_with_a_resale_of_another_event_is_rejected() fail {
  let t = resale_and_release_tx()
  and {
    buy_ok(0, 24, 11_000_000, t),
    release_passes(t),
  }
}

test resale_next_to_a_release_passes_alone() {
  buy_ok(0, 24, 11_000_000, resale_and_release_tx())
}

// --- Refund: escrow spend (Refund) + whatever brings the 222 ------------------
// Plan L2.9 [D-2]: the refund follows the ticket. Each escrow input runs the
// spend handler with `Refund`; no withdrawal is involved.

/// Every escrow spend of a `Refund` tx passes.
fn refund_passes(t: Transaction) -> Bool {
  list.all(
    t.inputs,
    fn(input) {
      if input.output.address.payment_credential == address.Script(
        escrow_script,
      ) {
        expect InlineDatum(raw) = input.output.datum
        expect datum: EscrowDatum = raw
        validate_escrow_spend(datum, Refund, input.output_reference, t)
      } else {
        True
      }
    },
  )
}

/// Ticket 24 at the tickets script, owned by `owner`, listing ended.
fn owned_ticket(owner: ByteArray) -> TicketDatum {
  TicketDatum { ..ticket_datum(24, None), owner }
}

/// Refund of ticket 24 with the event cancelled: the escrow of the primary
/// sale, the given `inputs` and the event as reference input.
fn cancelled_refund_tx(
  inputs: List<Input>,
  mint: List<(PolicyId, AssetName, Int)>,
  signer: ByteArray,
) -> Transaction {
  Transaction {
    ..tx([escrow_utxo(policy_e, 24, 10_000_000), ..inputs], mint),
    outputs: [paid(signer, 10_000_000)],
  }
    |> with_signer(signer)
    |> with_event_ref(escrow_fixtures.cancelled_event())
}

/// All-in-one: `Refund` (escrow) + `Withdraw` (tickets, the 222 leaves the
/// contract) + `BurnReference` (ticket_reference) + `BurnTicket` (E), in one
/// tx. Every script passes.
test refund_withdraw_and_burn_in_one_tx() {
  let datum = owned_ticket(holder)
  let t = cancelled_refund_tx(
    [
      Input {
        output_reference: out_ref(0),
        output: ticket_output(ticket_value(24, 2), datum),
      },
      reference_utxo(1, policy_e, 24),
    ],
    list.concat(burn_pair(policy_e, 24), [(policy_e, drink, -2)]),
    holder,
  )
  and {
    refund_passes(t),
    validate_withdraw(datum, out_ref(0), t),
    all_pass(validate_burn_ticket, [out_ref(1)], t),
  }
}

/// EC-L2-15 [D-2]: `buyer` bought ticket 24 in the primary sale
/// and resold it to `holder`; then the event is cancelled. The new
/// owner claims (Withdraw + Refund) and passes. The seller cannot: without the
/// 222 the refund fails, and the ticket UTxO is not theirs to withdraw.
test refund_after_resale_goes_to_the_new_owner() {
  let datum = owned_ticket(holder)
  let ticket = Input {
    output_reference: out_ref(0),
    output: ticket_output(ticket_value(24, 2), datum),
  }
  let seller_wallet = Input {
    output_reference: out_ref(2),
    output: paid(buyer, 5_000_000),
  }
  let by_new_owner = cancelled_refund_tx([ticket], [], holder)
  let by_seller = cancelled_refund_tx([seller_wallet], [], buyer)
  let by_seller_with_ticket = cancelled_refund_tx(
    [seller_wallet, ticket],
    [],
    buyer,
  )
  and {
    refund_passes(by_new_owner),
    validate_withdraw(datum, out_ref(0), by_new_owner),
    !refund_passes(by_seller),
    !validate_withdraw(datum, out_ref(0), by_seller_with_ticket),
  }
}

/// L2.10 regression (L2.9 finding): the event is cancelled while `stranger`
/// still lists ticket 24 at 5 ADA. A bot buys it and, in the same tx, claims
/// the 10 ADA refund of its primary sale: the seller would lose the
/// difference. `Refund` passes on its own (it follows the 222, D-2), but
/// `BuyResale` requires the event `OnSale`, so the tx is rejected.
test buy_resale_and_refund_with_the_event_cancelled_is_rejected() {
  let t = Transaction {
    ..resale_tx(
      [resale_utxo(0, 24, 5_000_000), escrow_utxo(policy_e, 24, 10_000_000)],
      [
        sold_next(24, 5_000_000),
        paid(stranger, 5_000_000),
        paid(holder, 500_000),
        paid(platform_pkh, 100_000),
        paid(buyer, 10_000_000),
      ],
    ),
    reference_inputs: [],
  }
    |> with_settings(sample_config())
    |> with_event_ref(escrow_fixtures.cancelled_event())
  and {
    refund_passes(t),
    !buy_ok(0, 24, 5_000_000, t),
  }
}
