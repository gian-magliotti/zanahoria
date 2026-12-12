//// Per-event minting policy `E` (spec/carrot.md §4.1, §7.1). One policy mints
//// every token of an event: EVENT, LOT, the CIP-68 222/100 pair and VOUCHER.
//// L1 owns the dispatcher and the `CreateEvent`/`BurnLot` branches; L2 adds
//// the `MintTicket`, `RedeemVoucher` and `BurnTicket` branches.

use aiken/crypto.{ScriptHash}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/types.{MintAction}

validator event_policy(
  seed: OutputReference,
  event_script: ScriptHash,
  lot_script: ScriptHash,
) {
  mint(_redeemer: MintAction, _policy_id: PolicyId, _tx: Transaction) {
    fail @"not implemented"
  }

  else(_) {
    fail
  }
}
