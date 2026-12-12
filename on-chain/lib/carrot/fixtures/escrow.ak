//// Escrow fixtures: escrow UTxOs, a `Distributing` event and a `Release`
//// transaction (escrow inputs + the withdraw-zero from the escrow's own stake
//// credential + the event as reference input). Used by `carrot/escrow` and the
//// composition tests; L2.9 (`Refund`) can reuse `escrow_utxo`.

use aiken/collection/list
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{Input, Output, Transaction}
use carrot/fixtures/base.{
  escrow_script, event_policy, mock_input, mock_tx, script_output,
  with_event_ref, with_input, with_output,
}
use carrot/fixtures/event.{new_event}
use carrot/types.{Distributing, EscrowDatum, EventDatum, StaffMember}

/// Ticket price of `new_event`, which every primary sale leaves in escrow.
pub const price: Int = 10_000_000

/// The escrow output of the primary sale of ticket `number` of event
/// `policy`: canonical escrow address, ADA only, inline `EscrowDatum`.
pub fn escrow_output(policy: ByteArray, number: Int, lovelace: Int) -> Output {
  script_output(
    escrow_script,
    assets.from_lovelace(lovelace),
    EscrowDatum {
      event_policy: policy,
      buyer: #"04040404040404040404040404040404040404040404040404040404",
      number,
      amount: lovelace,
    },
  )
}

/// `escrow_output(policy, number, lovelace)` as input `mock_ref(100 + number)`.
pub fn escrow_utxo(policy: ByteArray, number: Int, lovelace: Int) -> Input {
  mock_input(100 + number, escrow_output(policy, number, lovelace))
}

/// Escrow inputs of tickets `1..n` of the test event, `price` each.
pub fn escrow_batch(n: Int) -> List<Input> {
  list.map(list.range(1, n), fn(i) { escrow_utxo(event_policy, i, price) })
}

/// The test event after `Distribute`, with the given staff.
pub fn distributing_event(staff: List<StaffMember>) -> EventDatum {
  EventDatum { ..new_event(100, 1, staff), status: Distributing }
}

/// Adds the zero withdrawal from the escrow's own stake credential.
pub fn with_escrow_withdrawal(tx: Transaction) -> Transaction {
  Transaction {
    ..tx,
    withdrawals: [Pair(Script(escrow_script), 0), ..tx.withdrawals],
  }
}

/// A `Release` transaction: spends `inputs`, withdraws zero from the escrow's
/// stake credential, references `event` and pays `outputs`.
pub fn release_tx(
  inputs: List<Input>,
  event: EventDatum,
  outputs: List<Output>,
) -> Transaction {
  let with_inputs = list.foldl(
    inputs,
    mock_tx(),
    fn(input, tx) { tx |> with_input(input) },
  )
  list.foldl(outputs, with_inputs, fn(output, tx) { tx |> with_output(output) })
    |> with_event_ref(event)
    |> with_escrow_withdrawal
}
