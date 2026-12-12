//// Per-event minting policy `E` (spec/carrot.md §4.1, §7.1). One policy mints
//// every token of an event: EVENT, LOT, the CIP-68 222/100 pair and VOUCHER.
//// L1 owns the dispatcher and the `CreateEvent`/`BurnLot` branches; L2 adds
//// the `MintTicket`, `RedeemVoucher` and `BurnTicket` branches.

use aiken/crypto.{ScriptHash}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use carrot/ticket_mint.{
  validate_burn_ticket, validate_mint_ticket, validate_redeem_voucher,
}
use carrot/types.{BurnTicket, MintAction, MintTicket, RedeemVoucher}

validator event_policy(
  seed: OutputReference,
  event_script: ScriptHash,
  lot_script: ScriptHash,
) {
  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      MintTicket -> validate_mint_ticket(policy_id, tx)
      RedeemVoucher -> validate_redeem_voucher(policy_id, tx)
      BurnTicket -> validate_burn_ticket(policy_id, tx)
      // `CreateEvent` and `BurnLot` belong to L1.
      _ -> fail @"not implemented"
    }
  }

  else(_) {
    fail
  }
}
