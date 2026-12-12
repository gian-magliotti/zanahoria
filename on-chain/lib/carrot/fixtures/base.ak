//// Transaction builders and sample values for the Carrot unit tests, shared by
//// L1 and L2. A test starts from `mock_tx()` and adds the inputs, reference
//// inputs, outputs, mint, signers and validity range it needs.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval.{
  Finite, Interval, IntervalBound, NegativeInfinity, PositiveInfinity,
}
use cardano/address
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use carrot/cip68.{event_token_name}
use carrot/types.{EventDatum, PlatformConfig, PlatformSettings}
use contracts_library/settings/types.{SettingsDatum} as settings_types

// --- Keys ----------------------------------------------------------------

pub const organizer: VerificationKeyHash =
  #"01010101010101010101010101010101010101010101010101010101"

pub const staff_a: VerificationKeyHash =
  #"02020202020202020202020202020202020202020202020202020202"

pub const staff_b: VerificationKeyHash =
  #"03030303030303030303030303030303030303030303030303030303"

pub const buyer: VerificationKeyHash =
  #"04040404040404040404040404040404040404040404040404040404"

pub const platform_pkh: VerificationKeyHash =
  #"05050505050505050505050505050505050505050505050505050505"

/// A key with no role in the protocol.
pub const stranger: VerificationKeyHash =
  #"06060606060606060606060606060606060606060606060606060606"

/// One byte short of a verification key hash (27 bytes): nobody can sign
/// for it.
pub const short_pkh: VerificationKeyHash =
  #"070707070707070707070707070707070707070707070707070707"

/// One byte longer than a verification key hash (29 bytes).
pub const long_pkh: VerificationKeyHash =
  #"0808080808080808080808080808080808080808080808080808080808"

// --- Vouchers (L2.12) ------------------------------------------------------
// Names written out (`"VOUCHER_" ++ code`), not built with the code under
// test.

/// The default voucher type of `new_event` and of the sample tickets.
pub const drink: AssetName = "VOUCHER_DRINK"

pub const merch: AssetName = "VOUCHER_MERCH"

pub const food: AssetName = "VOUCHER_FOOD"

// --- Policies and scripts --------------------------------------------------

/// The event policy `E` used across tests.
pub const event_policy: PolicyId =
  #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0"

/// Another event's policy.
pub const other_policy: PolicyId =
  #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

pub const event_script: ScriptHash =
  #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const lot_script: ScriptHash =
  #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

pub const tickets_script: ScriptHash =
  #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3"

pub const reference_script: ScriptHash =
  #"a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4"

pub const escrow_script: ScriptHash =
  #"a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5"

/// Address of the Settings UTxO (the `settings_typed` script).
pub const settings_script: ScriptHash =
  #"a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6"

/// The Settings NFT that identifies the platform: validator parameters
/// `settings_policy` and `settings_name`.
pub const settings_policy: PolicyId =
  #"5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e"

pub const settings_name: AssetName = "settings"

// --- Time --------------------------------------------------------------------

/// 2027-01-01T00:00:00Z
pub const event_date: Int = 1_798_761_600_000

/// 2027-01-02T00:00:00Z
pub const distribution_date: Int = 1_798_848_000_000

// --- Transaction builders ----------------------------------------------------

pub fn mock_ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

/// An empty transaction: no inputs, outputs, mint or signers, and an infinite
/// validity range.
pub fn mock_tx() -> Transaction {
  placeholder
}

pub fn with_signer(tx: Transaction, pkh: VerificationKeyHash) -> Transaction {
  Transaction { ..tx, extra_signatories: [pkh, ..tx.extra_signatories] }
}

/// Replaces every signature of `tx` with `pkh`'s.
pub fn signed_only_by(tx: Transaction, pkh: VerificationKeyHash) -> Transaction {
  Transaction { ..tx, extra_signatories: [pkh] }
}

/// Validity range `[lower, upper)`, the shape the ledger gives Plutus scripts;
/// `None` leaves that side infinite.
pub fn with_validity(
  tx: Transaction,
  lower: Option<Int>,
  upper: Option<Int>,
) -> Transaction {
  let lower_bound = when lower is {
    Some(t) -> IntervalBound { bound_type: Finite(t), is_inclusive: True }
    None -> IntervalBound { bound_type: NegativeInfinity, is_inclusive: True }
  }
  let upper_bound = when upper is {
    Some(t) -> IntervalBound { bound_type: Finite(t), is_inclusive: False }
    None -> IntervalBound { bound_type: PositiveInfinity, is_inclusive: True }
  }
  Transaction { ..tx, validity_range: Interval { lower_bound, upper_bound } }
}

pub fn with_input(tx: Transaction, input: Input) -> Transaction {
  Transaction { ..tx, inputs: list.concat(tx.inputs, [input]) }
}

pub fn with_reference_input(tx: Transaction, input: Input) -> Transaction {
  Transaction {
    ..tx,
    reference_inputs: list.concat(tx.reference_inputs, [input]),
  }
}

/// Appends `output` after the existing outputs.
pub fn with_output(tx: Transaction, output: Output) -> Transaction {
  Transaction { ..tx, outputs: list.concat(tx.outputs, [output]) }
}

pub fn with_mint(tx: Transaction, mint: Assets) -> Transaction {
  Transaction { ..tx, mint }
}

pub fn mock_input(index: Int, output: Output) -> Input {
  Input { output_reference: mock_ref(index), output }
}

/// An output at the canonical address of `script` with an inline datum.
pub fn script_output(script: ScriptHash, value: Assets, datum: Data) -> Output {
  Output {
    address: address.from_script(script),
    value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

/// A plain payment to the enterprise address of `pkh`.
pub fn key_output(pkh: VerificationKeyHash, lovelace: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

// --- Platform Settings -------------------------------------------------------

pub fn sample_config() -> PlatformConfig {
  PlatformConfig {
    platform_pkh,
    fee_bp: 250,
    fee_fixed: 500_000,
    resale_fee_bp: 100,
    paused: False,
  }
}

/// The Settings UTxO, holding the Settings NFT and `PlatformSettings { config }`
/// as its current value.
pub fn settings_input(config: PlatformConfig) -> Input {
  let current: Data = PlatformSettings { config }
  mock_input(
    900,
    Output {
      address: address.from_script(settings_script),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(settings_policy, settings_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  )
}

/// Adds the Settings UTxO as a reference input.
pub fn with_settings(tx: Transaction, config: PlatformConfig) -> Transaction {
  with_reference_input(tx, settings_input(config))
}

// --- Event reference ---------------------------------------------------------

/// The event UTxO as a reference input: `datum.event_policy."EVENT"` at the
/// canonical event address, with `datum` inline.
pub fn event_ref_input(datum: EventDatum) -> Input {
  mock_input(
    901,
    script_output(
      event_script,
      assets.from_lovelace(2_000_000)
        |> assets.add(datum.event_policy, event_token_name, 1),
      datum,
    ),
  )
}

/// Adds the event UTxO for `datum` as a reference input.
pub fn with_event_ref(tx: Transaction, datum: EventDatum) -> Transaction {
  with_reference_input(tx, event_ref_input(datum))
}
