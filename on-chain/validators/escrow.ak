//// Escrow of ticket payments (spec/carrot.md §7.6): one UTxO per sale,
//// released in batches through the withdraw-zero pattern or refunded when the
//// event is cancelled. No parameters. The logic lives in `carrot/escrow`.

use cardano/address.{Credential, Script}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use carrot/escrow.{
  validate_escrow_publish, validate_escrow_spend, validate_escrow_withdraw,
} as escrow_rules
use carrot/fixtures/base.{escrow_script, event_policy, key_output, organizer}
use carrot/fixtures/escrow.{
  cancelled_event, distributing_event, escrow_batch, escrow_utxo, price,
  refund_tx, release_tx, wallet_ticket_utxo,
} as escrow_fixtures
use carrot/types.{EscrowAction, EscrowDatum, Refund, Release}

validator escrow {
  spend(
    datum: Option<EscrowDatum>,
    redeemer: EscrowAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    validate_escrow_spend(datum, redeemer, own_ref, tx)
  }

  /// `Release`: the batch rule, run once per transaction (withdraw-zero).
  withdraw(redeemer: EscrowAction, credential: Credential, tx: Transaction) {
    validate_escrow_withdraw(redeemer, credential, tx)
  }

  /// Only the registration of the escrow's own stake credential passes; the
  /// redeemer carries no information.
  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    validate_escrow_publish(certificate)
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------- tests
// The wrapper only: the rules are tested in carrot/escrow.

fn sample_release() -> Transaction {
  release_tx(
    escrow_batch(1),
    distributing_event([]),
    [key_output(organizer, 10_000_000)],
  )
}

fn spend_first(datum: Option<EscrowDatum>, redeemer: EscrowAction) -> Bool {
  let tx = sample_release()
  expect [input, ..] = tx.inputs
  escrow.spend(datum, redeemer, input.output_reference, tx)
}

fn first_datum() -> EscrowDatum {
  expect [input, ..] = sample_release().inputs
  expect InlineDatum(raw) = input.output.datum
  expect datum: EscrowDatum = raw
  datum
}

test spend_release() {
  spend_first(Some(first_datum()), Release)
}

/// A UTxO without datum at the address can never be spent.
test spend_without_datum() fail {
  spend_first(None, Release)
}

/// `Refund` with the event cancelled and the 222 from the holder's wallet.
test spend_refund() {
  let utxo = escrow_utxo(event_policy, 7, price)
  expect InlineDatum(raw) = utxo.output.datum
  expect datum: EscrowDatum = raw
  let tx = refund_tx(
    [utxo, wallet_ticket_utxo(500, event_policy, 7)],
    cancelled_event(),
  )
  escrow.spend(Some(datum), Refund, utxo.output_reference, tx)
}

/// `Refund` on a UTxO without datum fails before any rule runs, even with the
/// event cancelled and the 222 present (deferred test of #25, L2.9).
test spend_refund_without_datum() fail {
  let utxo = escrow_utxo(event_policy, 7, price)
  let tx = refund_tx(
    [utxo, wallet_ticket_utxo(500, event_policy, 7)],
    cancelled_event(),
  )
  escrow.spend(None, Refund, utxo.output_reference, tx)
}

test withdraw_release() {
  escrow.withdraw(Release, Script(escrow_script), sample_release())
}

test withdraw_refund() fail {
  escrow.withdraw(Refund, Script(escrow_script), sample_release())
}

test publish_registration() {
  escrow.publish(
    Void,
    RegisterCredential { credential: Script(escrow_script), deposit: Never },
    transaction.placeholder,
  )
}

/// Only the spend, withdraw and publish purposes are handled.
test other_purpose() fail {
  escrow.else(transaction.Mint(escrow_script))
}
