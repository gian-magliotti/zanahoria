//// Tickets contract (spec/carrot.md §7.4): custody of the CIP-68 222 token and
//// its vouchers, owned through `TicketDatum.owner`.
////
//// Parameters: the Settings NFT (`settings_policy.settings_name`) that
//// identifies the platform; only `List` and `BuyResale` read it. The logic
//// lives in `carrot/tickets`.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/cip68
use carrot/fixtures/base.{
  buyer, distribution_date, event_date, event_policy, mock_input, mock_ref,
  mock_tx, organizer, sample_config, script_output, settings_name,
  settings_policy, tickets_script, with_input, with_output, with_settings,
  with_signer, with_validity,
}
use carrot/tickets.{validate_tickets} as ticket_rules
use carrot/types.{Currency, TicketAction, TicketDatum, Unlist}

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
