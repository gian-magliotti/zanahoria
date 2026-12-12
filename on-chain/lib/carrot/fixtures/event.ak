//// Event and lot fixtures: a valid `CreateEvent` transaction that each test
//// mutates in exactly one way, plus the event and lot UTxOs used by the
//// `event` and `lot` validator tests.

use aiken/collection/list
use aiken/primitive/bytearray
use cardano/assets
use cardano/transaction.{Input, Output, OutputReference, Transaction}
use carrot/cip68.{event_token_name, lot_token_name}
use carrot/fixtures/base.{
  distribution_date, event_date, event_policy, event_script, key_output,
  lot_script, mock_ref, mock_tx, organizer, script_output, with_event_ref,
  with_input, with_mint, with_output, with_signer, with_validity,
}
use carrot/types.{
  Currency, EventDatum, LotDatum, OnSale, Percentage, StaffMember,
}

/// The UTxO the organizer spends to make the event policy one-shot.
pub const seed: OutputReference =
  OutputReference {
    transaction_id: #"5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed",
    output_index: 0,
  }

pub const one_hour: Int = 3_600_000

pub const ada: Currency = Currency { policy: "", name: "" }

/// `n` distinct active staff members with `bp` each. Their keys are 27 bytes
/// of `f0` prefixed with the member's index.
pub fn staff_list(n: Int, bp: Int) -> List<StaffMember> {
  list.map(
    list.range(1, n),
    fn(i) {
      StaffMember {
        pkh: bytearray.push(
          #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0",
          i,
        ),
        payment: Percentage { bp },
        active: True,
      }
    },
  )
}

/// A new event in `OnSale` with the given size, lot count and staff. Every
/// ticket gets two `DRINK` vouchers.
pub fn new_event(
  max_tickets: Int,
  lot_count: Int,
  staff: List<StaffMember>,
) -> EventDatum {
  EventDatum {
    organizer,
    event_policy,
    currency: ada,
    ticket_price: 10_000_000,
    max_resale_surcharge: 2_000,
    resale_fee: 500,
    max_tickets,
    lot_count,
    vouchers_per_ticket: 2,
    staff,
    event_date,
    distribution_date,
    status: OnSale,
    vouchers: ["DRINK"],
  }
}

/// The event UTxO: `E."EVENT"` plus min-ADA at the canonical event address.
pub fn event_output(datum: EventDatum) -> Output {
  script_output(
    event_script,
    assets.from_lovelace(2_000_000)
      |> assets.add(event_policy, event_token_name, 1),
    datum,
  )
}

/// A lot UTxO: one `E."LOT"` plus min-ADA at the canonical lot address.
pub fn lot_output(first: Int, last: Int, sold: Int) -> Output {
  script_output(
    lot_script,
    assets.from_lovelace(1_500_000)
      |> assets.add(event_policy, lot_token_name, 1),
    LotDatum { event_policy, first, last, sold },
  )
}

pub fn seed_input() -> Input {
  Input { output_reference: seed, output: key_output(organizer, 100_000_000) }
}

/// A valid `CreateEvent` transaction for `datum` with one fresh lot per range,
/// in the given order: seed spent, exact mint, organizer signature and a
/// validity range that ends one hour before `event_date`.
pub fn create_event_tx(
  datum: EventDatum,
  ranges: List<(Int, Int)>,
) -> Transaction {
  let with_event = mock_tx()
    |> with_input(seed_input())
    |> with_output(event_output(datum))
  let with_lots = list.foldl(
    ranges,
    with_event,
    fn(range, tx) {
      let (first, last) = range
      tx |> with_output(lot_output(first, last, 0))
    },
  )
  with_lots
    |> with_mint(
        assets.from_asset(event_policy, event_token_name, 1)
          |> assets.add(event_policy, lot_token_name, list.length(ranges)),
      )
    |> with_signer(organizer)
    |> with_validity(
        Some(event_date - 24 * one_hour),
        Some(event_date - one_hour),
      )
}

// --- Event UTxO spends -------------------------------------------------------

/// The event UTxO as the input being spent (output reference `mock_ref(10)`).
pub fn event_input(datum: EventDatum) -> Input {
  Input { output_reference: mock_ref(10), output: event_output(datum) }
}

/// A transaction that spends the event UTxO holding `old` and recreates it
/// with `new`, signed by the organizer, valid in the hour that ends one hour
/// before `event_date`.
pub fn event_spend_tx(old: EventDatum, new: EventDatum) -> Transaction {
  mock_tx()
    |> with_input(event_input(old))
    |> with_output(event_output(new))
    |> with_signer(organizer)
    |> with_validity(
        Some(event_date - 2 * one_hour),
        Some(event_date - one_hour),
      )
}

// --- Lot UTxO spends ---------------------------------------------------------

/// Lot `index` as the input being spent (output reference `mock_ref(20 + index)`).
pub fn lot_input(index: Int, first: Int, last: Int, sold: Int) -> Input {
  Input {
    output_reference: mock_ref(20 + index),
    output: lot_output(first, last, sold),
  }
}

/// A transaction that closes `lots` of the event `event`: spends them, burns
/// their `LOT` tokens, returns the min-ADA to the organizer and carries the
/// event as a reference input. Signed by the organizer, one hour after the
/// event date.
pub fn close_lots_tx(lots: List<Input>, event: EventDatum) -> Transaction {
  list.foldl(lots, mock_tx(), fn(lot, tx) { tx |> with_input(lot) })
    |> with_event_ref(event)
    |> with_mint(
        assets.from_asset(event_policy, lot_token_name, -list.length(lots)),
      )
    |> with_output(key_output(organizer, 1_500_000 * list.length(lots)))
    |> with_signer(organizer)
    |> with_validity(
        Some(event_date + one_hour),
        Some(event_date + 2 * one_hour),
      )
}
