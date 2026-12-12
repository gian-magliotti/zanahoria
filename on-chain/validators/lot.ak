//// Sale lots (spec/carrot.md §7.3): each lot UTxO holds one `E."LOT"` and a
//// range of ticket numbers with its own counter. The rules live in
//// lib/carrot/lot.ak.

use aiken/crypto.{ScriptHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/fixtures/base
use carrot/fixtures/event as fixtures
use carrot/fixtures/lot as sale
use carrot/lot.{LotParams} as rules
use carrot/types.{Buy, CloseLot, LotAction, LotDatum}

validator lot(
  settings_policy: PolicyId,
  settings_name: AssetName,
  tickets_script: ScriptHash,
  reference_script: ScriptHash,
  escrow_script: ScriptHash,
) {
  spend(
    datum: Option<LotDatum>,
    redeemer: LotAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(lot_datum) = datum
    when redeemer is {
      Buy { buyer } ->
        rules.validate_buy(
          LotParams {
            settings_policy,
            settings_name,
            tickets_script,
            reference_script,
            escrow_script,
          },
          lot_datum,
          buyer,
          own_ref,
          tx,
        )
      CloseLot -> rules.validate_close_lot(lot_datum, own_ref, tx)
    }
  }

  else(_) {
    fail
  }
}

// --- Wiring --------------------------------------------------------------------

fn close_through_the_validator(redeemer: LotAction) -> Bool {
  let event = fixtures.new_event(25, 10, [])
  lot.spend(
    base.settings_policy,
    base.settings_name,
    base.tickets_script,
    base.reference_script,
    base.escrow_script,
    Some(
      LotDatum { event_policy: base.event_policy, first: 1, last: 3, sold: 1 },
    ),
    redeemer,
    base.mock_ref(20),
    fixtures.close_lots_tx([fixtures.lot_input(0, 1, 3, 1)], event),
  )
}

test close_lot_through_the_validator() {
  close_through_the_validator(CloseLot)
}

test buy_redeemer_on_a_close_transaction_fails() fail {
  close_through_the_validator(Buy { buyer: base.buyer })
}

test spend_lot_without_datum_fails() fail {
  let event = fixtures.new_event(25, 10, [])
  lot.spend(
    base.settings_policy,
    base.settings_name,
    base.tickets_script,
    base.reference_script,
    base.escrow_script,
    None,
    CloseLot,
    base.mock_ref(20),
    fixtures.close_lots_tx([fixtures.lot_input(0, 1, 3, 1)], event),
  )
}

test buy_through_the_validator() {
  lot.spend(
    base.settings_policy,
    base.settings_name,
    base.tickets_script,
    base.reference_script,
    base.escrow_script,
    Some(
      LotDatum { event_policy: base.event_policy, first: 1, last: 3, sold: 1 },
    ),
    Buy { buyer: base.buyer },
    base.mock_ref(20),
    sale.buy_tx(fixtures.new_event(25, 10, []), 1, 3, 1),
  )
}
