//// Sale lots (spec/carrot.md §7.3): each lot UTxO holds one `E."LOT"` and a
//// range of ticket numbers with its own counter.

use aiken/crypto.{ScriptHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{LotAction, LotDatum}

validator lot(
  settings_policy: PolicyId,
  settings_name: AssetName,
  tickets_script: ScriptHash,
  reference_script: ScriptHash,
  escrow_script: ScriptHash,
) {
  spend(
    _datum: Option<LotDatum>,
    _redeemer: LotAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
