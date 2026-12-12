//// Primary sale fixtures: a valid `Buy` transaction that each test mutates in
//// exactly one way, and the ticket, reference and escrow outputs it creates.

use aiken/collection/list
use aiken/primitive/bytearray
use cardano/assets.{Assets}
use cardano/transaction.{Output, Transaction}
use carrot/cip68.{reference_token_name, user_token_name}
use carrot/fixtures/base.{
  buyer, escrow_script, event_policy, key_output, mock_input, mock_tx,
  platform_pkh, reference_script, sample_config, script_output, tickets_script,
  with_event_ref, with_input, with_mint, with_output, with_settings,
}
use carrot/fixtures/event.{lot_input, lot_output}
use carrot/types.{Cip68Datum, EscrowDatum, EventDatum, TicketDatum}

/// The ticket datum of a primary sale, written out field by field (it does
/// not reuse the code under test). `max_price` follows §8.
pub fn ticket_datum(event: EventDatum, n: Int, owner: ByteArray) -> TicketDatum {
  TicketDatum {
    event_policy: event.event_policy,
    number: n,
    owner,
    organizer: event.organizer,
    currency: event.currency,
    original_price: event.ticket_price,
    max_price: event.ticket_price * ( 10_000 + event.max_resale_surcharge ) / 10_000,
    resale_fee: event.resale_fee,
    resale_close: event.event_date,
    withdraw_from: event.distribution_date,
    listed: None,
  }
}

/// Non-ADA value of the ticket output: `222(n)` and the event's vouchers.
pub fn ticket_tokens(event: EventDatum, n: Int) -> Assets {
  assets.merge(
    assets.from_asset(event_policy, user_token_name(n), 1),
    round_vouchers(event.vouchers, event.vouchers_per_ticket, n),
  )
}

/// The vouchers of ticket `n` (§7.3, L2.12), enumerated one by one as the
/// spec words it (it does not reuse `utils.ticket_vouchers`): for `i` in
/// `0..per_ticket-1`, one `"VOUCHER_" ++ vouchers[((n-1)·per_ticket + i) mod
/// len]`, repeats summed.
pub fn round_vouchers(
  vouchers: List<ByteArray>,
  per_ticket: Int,
  n: Int,
) -> Assets {
  let len = list.length(vouchers)
  if len == 0 {
    assets.zero
  } else {
    list.foldl(
      list.range(0, per_ticket - 1),
      assets.zero,
      fn(i, acc) {
        expect Some(code) = list.at(
          vouchers,
          ( ( n - 1 ) * per_ticket + i ) % len,
        )
        assets.add(acc, event_policy, bytearray.concat("VOUCHER_", code), 1)
      },
    )
  }
}

pub fn ticket_output(event: EventDatum, n: Int) -> Output {
  script_output(
    tickets_script,
    assets.merge(assets.from_lovelace(2_000_000), ticket_tokens(event, n)),
    ticket_datum(event, n, buyer),
  )
}

pub fn sample_cip68_datum(n: Int) -> Cip68Datum {
  let name: Data = "Carrot ticket"
  let extra: Data = n
  Cip68Datum { metadata: [Pair("name", name)], version: 1, extra }
}

pub fn reference_output(n: Int) -> Output {
  script_output(
    reference_script,
    assets.from_lovelace(1_500_000)
      |> assets.add(event_policy, reference_token_name(n), 1),
    sample_cip68_datum(n),
  )
}

pub fn escrow_datum(event: EventDatum, n: Int) -> EscrowDatum {
  EscrowDatum {
    event_policy: event.event_policy,
    buyer,
    number: n,
    amount: event.ticket_price,
  }
}

pub fn escrow_output(event: EventDatum, n: Int) -> Output {
  script_output(
    escrow_script,
    assets.from_lovelace(event.ticket_price),
    escrow_datum(event, n),
  )
}

/// `platform_fee(price)` with `sample_config()` (§8), written out.
pub fn sample_platform_fee(price: Int) -> Int {
  let config = sample_config()
  config.fee_fixed + price * config.fee_bp / 10_000
}

/// What a primary sale of ticket `n` mints.
pub fn buy_mint(event: EventDatum, n: Int) -> Assets {
  ticket_tokens(event, n)
    |> assets.add(event_policy, reference_token_name(n), 1)
}

/// A valid `Buy` of the next ticket of lot `[first, last]` with `sold` sold,
/// for `buyer`. Outputs, in order: lot continuation, ticket, reference,
/// escrow, platform fee. Reference inputs: Settings, then the event.
pub fn buy_tx(
  event: EventDatum,
  first: Int,
  last: Int,
  sold: Int,
) -> Transaction {
  let n = first + sold
  mock_tx()
    |> with_input(lot_input(0, first, last, sold))
    |> with_input(mock_input(30, key_output(buyer, 100_000_000)))
    |> with_settings(sample_config())
    |> with_event_ref(event)
    |> with_output(lot_output(first, last, sold + 1))
    |> with_output(ticket_output(event, n))
    |> with_output(reference_output(n))
    |> with_output(escrow_output(event, n))
    |> with_output(
        key_output(platform_pkh, sample_platform_fee(event.ticket_price)),
      )
    |> with_mint(buy_mint(event, n))
}
