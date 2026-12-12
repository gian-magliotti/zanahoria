//// Per-event minting policy `E` (spec/carrot.md §4.1, §7.1). One policy mints
//// every token of an event: EVENT, LOT, the CIP-68 222/100 pair and one token
//// per voucher type (`"VOUCHER_" ++ code`).
//// L1 owns the dispatcher and the `CreateEvent`/`BurnLot` branches
//// (lib/carrot/event_mint.ak); L2 adds the `MintTicket`, `RedeemVoucher` and
//// `BurnTicket` branches (lib/carrot/ticket_mint.ak).

use aiken/crypto.{ScriptHash}
use cardano/address.{from_script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use carrot/cip68.{lot_token_name, reference_token_name, user_token_name}
use carrot/event_mint
use carrot/fixtures/base
use carrot/fixtures/event as fixtures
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
      CreateEvent ->
        event_mint.validate_create_event(
          seed,
          event_script,
          lot_script,
          policy_id,
          tx,
        )
      BurnLot -> event_mint.validate_burn_lot(policy_id, tx)
      MintTicket -> validate_mint_ticket(policy_id, tx)
      RedeemVoucher -> validate_redeem_voucher(policy_id, tx)
      BurnTicket -> validate_burn_ticket(policy_id, tx)
    }
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------- tests
// The dispatcher routes each redeemer to its branch (the branches are unit
// tested in `carrot/event_mint` and `carrot/ticket_mint`; composition in
// `carrot/tests/composition`).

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
      |> assets.add(policy_e, base.drink, 2),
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
    mint: assets.from_asset(policy_e, base.drink, -2),
  }
}

fn burn_lot_tx() -> Transaction {
  Transaction {
    ..placeholder,
    mint: assets.from_asset(policy_e, lot_token_name, -1),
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

test dispatch_burn_lot() {
  and {
    run(BurnLot, burn_lot_tx()),
    !run(BurnLot, burn_tx()),
    !run(BurnLot, redeem_tx()),
  }
}

/// The L1 branches reject the L2 transactions.
test dispatch_create_event_rejects_a_ticket_mint() fail {
  run(CreateEvent, buy_tx())
}

test dispatch_burn_lot_rejects_a_ticket_burn() fail {
  run(BurnLot, burn_tx())
}

// --- Wiring --------------------------------------------------------------------

test create_event_through_the_policy() {
  let datum = fixtures.new_event(25, 10, [])
  event_policy.mint(
    fixtures.seed,
    base.event_script,
    base.lot_script,
    CreateEvent,
    base.event_policy,
    fixtures.create_event_tx(datum, event_mint.lot_ranges(25, 10)),
  )
}

test create_event_with_another_seed_fails() fail {
  let datum = fixtures.new_event(25, 10, [])
  event_policy.mint(
    base.mock_ref(7),
    base.event_script,
    base.lot_script,
    CreateEvent,
    base.event_policy,
    fixtures.create_event_tx(datum, event_mint.lot_ranges(25, 10)),
  )
}
