//// Tickets contract (spec/carrot.md §7.4): custody of the CIP-68 222 token and
//// its vouchers, owned through `TicketDatum.owner`.
////
//// Parameters: the Settings NFT (`settings_policy.settings_name`) that
//// identifies the platform; only `List` and `BuyResale` read it. The logic
//// lives in `carrot/tickets`.

use aiken/collection/list
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Output, OutputReference, Transaction}
use carrot/cip68
use carrot/fixtures/base.{
  buyer, distribution_date, drink, event_date, event_policy, key_output,
  mock_input, mock_ref, mock_tx, organizer, platform_pkh, sample_config,
  script_output, settings_name, settings_policy, staff_a, stranger,
  tickets_script, with_event_ref, with_input, with_mint, with_output,
  with_settings, with_signer, with_validity,
}
use carrot/fixtures/event.{new_event}
use carrot/tickets.{validate_tickets} as ticket_rules
use carrot/types.{
  BuyResale, Currency, Percentage, Redeem, StaffMember, TicketAction,
  TicketDatum, Unlist, Withdraw,
}

validator tickets(settings_policy: PolicyId, settings_name: AssetName) {
  spend(
    datum: Option<TicketDatum>,
    redeemer: TicketAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    validate_tickets(
      settings_policy,
      settings_name,
      datum,
      redeemer,
      own_ref,
      tx,
    )
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------- tests
// The wrapper only: the rules are tested in carrot/tickets.

fn sample_ticket(listed: Option<Int>) -> TicketDatum {
  TicketDatum {
    event_policy,
    number: 7,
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

fn tx_for(datum: TicketDatum, next: TicketDatum) -> Transaction {
  let value = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(7), 1)
  mock_tx()
    |> with_input(mock_input(0, script_output(tickets_script, value, datum)))
    |> with_output(script_output(tickets_script, value, next))
    |> with_signer(buyer)
    |> with_validity(None, Some(event_date - 1))
    |> with_settings(sample_config())
}

test spend_list() {
  let datum = sample_ticket(None)
  tickets.spend(
    settings_policy,
    settings_name,
    Some(datum),
    types.List { price: 5_000_000 },
    mock_ref(0),
    tx_for(datum, sample_ticket(Some(5_000_000))),
  )
}

test spend_unlist() {
  let datum = sample_ticket(Some(5_000_000))
  tickets.spend(
    settings_policy,
    settings_name,
    Some(datum),
    Unlist,
    mock_ref(0),
    tx_for(datum, sample_ticket(None)),
  )
}

/// `stranger` sells ticket 7 at 5 ADA to `buyer`; the fees are on the 10 ADA
/// original price (organizer 5 %, platform 1 %). Nobody signs.
test spend_buy_resale() {
  let datum = TicketDatum { ..sample_ticket(Some(5_000_000)), owner: stranger }
  let tx = tx_for(datum, TicketDatum { ..datum, owner: buyer, listed: None })
  let tx = Transaction {
    ..tx,
    extra_signatories: [],
    outputs: list.concat(
      tx.outputs,
      [
        key_output(stranger, 5_000_000),
        key_output(organizer, 500_000),
        key_output(platform_pkh, 100_000),
      ],
    ),
  }
    |> with_event_ref(new_event(100, 1, []))
  tickets.spend(
    settings_policy,
    settings_name,
    Some(datum),
    BuyResale { buyer },
    mock_ref(0),
    tx,
  )
}

/// The same resale with the event `Cancelled` (deferred test of #25, L2.10).
test spend_buy_resale_event_cancelled() {
  let datum = TicketDatum { ..sample_ticket(Some(5_000_000)), owner: stranger }
  let tx = tx_for(datum, TicketDatum { ..datum, owner: buyer, listed: None })
  let tx = Transaction {
    ..tx,
    extra_signatories: [],
    outputs: list.concat(
      tx.outputs,
      [
        key_output(stranger, 5_000_000),
        key_output(organizer, 500_000),
        key_output(platform_pkh, 100_000),
      ],
    ),
  }
    |> with_event_ref(
        types.EventDatum { ..new_event(100, 1, []), status: types.Cancelled },
      )
  !tickets.spend(
    settings_policy,
    settings_name,
    Some(datum),
    BuyResale { buyer },
    mock_ref(0),
    tx,
  )
}

/// Ticket 7 holding 2 `DRINK` vouchers; `redeem_tx(code, minted)` burns 1
/// `minted` voucher (the continuation keeps the rest), signed by the owner and
/// the active staff member `staff_a`, before the event's `distribution_date`,
/// without Settings.
fn redeem_tx(minted: ByteArray) -> Transaction {
  let datum = sample_ticket(None)
  let value = fn(v) {
    assets.from_lovelace(2_000_000)
      |> assets.add(event_policy, cip68.user_token_name(7), 1)
      |> assets.add(event_policy, drink, v)
  }
  let event = new_event(
    100,
    1,
    [StaffMember { pkh: staff_a, payment: Percentage { bp: 0 }, active: True }],
  )
  let next = if minted == drink {
    value(1)
  } else {
    value(2)
  }
  mock_tx()
    |> with_input(mock_input(0, script_output(tickets_script, value(2), datum)))
    |> with_output(script_output(tickets_script, next, datum))
    |> with_mint(assets.from_asset(event_policy, minted, -1))
    |> with_event_ref(event)
    |> with_signer(staff_a)
    |> with_signer(buyer)
    |> with_validity(None, Some(distribution_date - 1))
}

/// The owner and the active staff member `staff_a` burn 1 of 2 vouchers of
/// ticket 7, before the event's `distribution_date`, without Settings.
test spend_redeem() {
  tickets.spend(
    settings_policy,
    settings_name,
    Some(sample_ticket(None)),
    Redeem { code: "DRINK", amount: 1 },
    mock_ref(0),
    redeem_tx(drink),
  )
}

/// `Redeem { code, amount }` of a type the ticket does not hold (`MERCH`),
/// even with that type's burn in the mint (deferred test of #25, L2.12).
test spend_redeem_of_a_type_the_ticket_does_not_hold() {
  !tickets.spend(
    settings_policy,
    settings_name,
    Some(sample_ticket(None)),
    Redeem { code: "MERCH", amount: 1 },
    mock_ref(0),
    redeem_tx("VOUCHER_MERCH"),
  )
}

/// The owner withdraws ticket 7 to their wallet after `withdraw_from`, without
/// an event reference nor Settings.
test spend_withdraw() {
  let datum = sample_ticket(Some(5_000_000))
  let value = assets.from_lovelace(2_000_000)
    |> assets.add(event_policy, cip68.user_token_name(7), 1)
  let tx = mock_tx()
    |> with_input(mock_input(0, script_output(tickets_script, value, datum)))
    |> with_output(Output { ..key_output(buyer, 0), value })
    |> with_signer(buyer)
    |> with_validity(Some(distribution_date), None)
  tickets.spend(
    settings_policy,
    settings_name,
    Some(datum),
    Withdraw,
    mock_ref(0),
    tx,
  )
}

/// A UTxO without datum at the address can never be spent.
test spend_without_datum() fail {
  let datum = sample_ticket(Some(5_000_000))
  tickets.spend(
    settings_policy,
    settings_name,
    None,
    Unlist,
    mock_ref(0),
    tx_for(datum, sample_ticket(None)),
  )
}

/// The Settings NFT is the validator's parameter: a Settings UTxO of another
/// policy does not count.
test spend_list_with_settings_of_another_policy() fail {
  let datum = sample_ticket(None)
  tickets.spend(
    #"5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f",
    settings_name,
    Some(datum),
    types.List { price: 5_000_000 },
    mock_ref(0),
    tx_for(datum, sample_ticket(Some(5_000_000))),
  )
}

/// Only the spend purpose is handled.
test spend_other_purpose() fail {
  tickets.else(settings_policy, settings_name, transaction.Mint(event_policy))
}
