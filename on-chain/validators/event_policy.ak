//// Per-event minting policy `E` (spec/carrot.md §4.1, §7.1). One policy mints
//// every token of an event: EVENT, LOT, the CIP-68 222/100 pair and VOUCHER.
//// L1 owns the dispatcher and the `CreateEvent`/`BurnLot` branches; L2 adds
//// the `MintTicket`, `RedeemVoucher` and `BurnTicket` branches.

use aiken/crypto.{ScriptHash}
use cardano/address.{from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use carrot/cip68.{
  lot_token_name, reference_token_name, user_token_name, voucher_token_name,
}
use carrot/ticket_mint.{
  validate_burn_ticket, validate_mint_ticket, validate_redeem_voucher,
}
use carrot/types.{
  BurnLot, BurnTicket, CreateEvent, MintAction, MintTicket, RedeemVoucher,
}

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

// ------------------------------------------------------------------- tests
// The dispatcher routes each redeemer to its branch (the branches are unit
// tested in `carrot/ticket_mint`; composition in `carrot/tests/composition`).

const policy_e: PolicyId =
  #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0"

const seed_ref: OutputReference =
  OutputReference {
    transaction_id: #"2222222222222222222222222222222222222222222222222222222222222222",
    output_index: 0,
  }

const event_hash: ScriptHash =
  #"0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"

const lot_hash: ScriptHash =
  #"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"

fn run(redeemer: MintAction, tx: Transaction) -> Bool {
  event_policy.mint(seed_ref, event_hash, lot_hash, redeemer, policy_e, tx)
}

fn buy_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: seed_ref,
        output: Output {
          address: from_script(lot_hash),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(policy_e, lot_token_name, 1),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(policy_e, user_token_name(24), 1)
      |> assets.add(policy_e, reference_token_name(24), 1)
      |> assets.add(policy_e, voucher_token_name, 2),
  }
}

fn burn_tx() -> Transaction {
  Transaction {
    ..placeholder,
    mint: assets.from_asset(policy_e, user_token_name(24), -1)
      |> assets.add(policy_e, reference_token_name(24), -1),
  }
}

fn redeem_tx() -> Transaction {
  Transaction {
    ..placeholder,
    mint: assets.from_asset(policy_e, voucher_token_name, -2),
  }
}

test dispatch_mint_ticket() {
  and {
    run(MintTicket, buy_tx()),
    !run(MintTicket, burn_tx()),
    !run(MintTicket, redeem_tx()),
  }
}

test dispatch_redeem_voucher() {
  and {
    run(RedeemVoucher, redeem_tx()),
    !run(RedeemVoucher, buy_tx()),
    !run(RedeemVoucher, burn_tx()),
  }
}

test dispatch_burn_ticket() {
  and {
    run(BurnTicket, burn_tx()),
    !run(BurnTicket, buy_tx()),
    // Burning only vouchers is also a valid `BurnTicket` (PR #10).
    run(BurnTicket, redeem_tx()),
  }
}

/// Regression marker for L1: until L1.3 lands, `CreateEvent` and `BurnLot`
/// reject everything (never accept by accident).
test dispatch_create_event_not_implemented() fail {
  run(CreateEvent, buy_tx())
}

test dispatch_burn_lot_not_implemented() fail {
  run(BurnLot, burn_tx())
}
