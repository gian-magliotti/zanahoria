//// Platform configuration (spec/carrot.md §4.2, §7.0 `config()`, §8).
////
//// The platform is one contracts-library Settings instance (`settings_typed`,
//// shipped precompiled in @contracts-library/meshjs). Its datum's `current`
//// field holds a `PlatformSettings`. Only `Buy`, `List` and `BuyResale` read
//// it, so pausing or closing Settings never freezes user value (invariant 6).

use aiken/fuzz
use cardano/address
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, Output, Transaction}
use carrot/fixtures/base.{
  mock_input, mock_tx, other_policy, sample_config, settings_name,
  settings_policy, settings_script, with_reference_input, with_settings,
}
use carrot/types.{PlatformConfig, PlatformSettings}
use carrot/utils
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/settings/utils as settings_utils

/// `config()`: the `PlatformConfig` in the reference input that holds the
/// Settings NFT `settings_policy.settings_name`. Fails when that reference
/// input is missing or its `current` value is not a `PlatformSettings`.
/// Both arguments must come from validator parameters, never from a datum or
/// a redeemer.
pub fn read_config(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_name: AssetName,
) -> PlatformConfig {
  let datum = settings_utils.get_settings_datum(
    tx,
    settings_policy,
    settings_name,
  )
  expect settings: PlatformSettings = datum.current
  settings.config
}

/// `platform_fee(price)` (§8): `fee_fixed + price × fee_bp / BP`, floor
/// division, in lovelace.
pub fn platform_fee(config: PlatformConfig, price: Int) -> Int {
  config.fee_fixed + price * config.fee_bp / utils.bp
}

/// The Settings value of the template's gift card (now removed):
/// `Constr 0 [Bool]`.
type OldProtocolSettings {
  pause_protocol: Bool,
}

fn settings_utxo(value: assets.Assets, current: Data) {
  mock_input(
    900,
    Output {
      address: address.from_script(settings_script),
      value,
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  )
}

fn settings_nft() -> assets.Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(settings_policy, settings_name, 1)
}

// --- read_config -------------------------------------------------------------

test read_config_from_the_settings_reference_input() {
  let tx = mock_tx() |> with_settings(sample_config())
  read_config(tx, settings_policy, settings_name) == sample_config()
}

test read_config_reads_the_paused_flag() {
  let paused = PlatformConfig { ..sample_config(), paused: True }
  let tx = mock_tx() |> with_settings(paused)
  read_config(tx, settings_policy, settings_name).paused
}

test read_config_without_settings_fails() fail {
  read_config(mock_tx(), settings_policy, settings_name).paused
}

test read_config_with_the_old_pause_protocol_datum_fails() fail {
  let old: Data = OldProtocolSettings { pause_protocol: False }
  let tx = mock_tx() |> with_reference_input(settings_utxo(settings_nft(), old))
  read_config(tx, settings_policy, settings_name).paused
}

test read_config_with_a_lookalike_nft_of_another_policy_fails() fail {
  let current: Data = types.PlatformSettings { config: sample_config() }
  let lookalike = assets.from_lovelace(2_000_000)
    |> assets.add(other_policy, settings_name, 1)
  let tx = mock_tx() |> with_reference_input(settings_utxo(lookalike, current))
  read_config(tx, settings_policy, settings_name).paused
}

test read_config_with_an_extra_token_of_the_settings_policy_fails() fail {
  let current: Data = types.PlatformSettings { config: sample_config() }
  let crowded = settings_nft() |> assets.add(settings_policy, "other", 1)
  let tx = mock_tx() |> with_reference_input(settings_utxo(crowded, current))
  read_config(tx, settings_policy, settings_name).paused
}

// --- platform_fee ------------------------------------------------------------

test platform_fee_fixed_plus_percentage() {
  platform_fee(sample_config(), 10_000_000) == 750_000
}

test platform_fee_rounds_down() {
  let config = PlatformConfig { ..sample_config(), fee_fixed: 0, fee_bp: 333 }
  platform_fee(config, 2_000_001) == 66_600
}

// ------------------------------------------------------------ properties

/// Any configuration with `fee_bp ∈ [0, BP]` and `fee_fixed ∈ [0, 10 ADA]`.
fn configs() -> Fuzzer<PlatformConfig> {
  fuzz.map2(
    fuzz.int_between(0, utils.bp),
    fuzz.int_between(0, 10_000_000),
    fn(fee_bp, fee_fixed) {
      PlatformConfig { ..sample_config(), fee_bp, fee_fixed }
    },
  )
}

/// Half of the prices are in the range of `fee_fixed` (up to 20 ADA), where the
/// `fee_fixed` lower bound matters; the rest go up to 1 000 000 ADA.
fn prices() -> Fuzzer<Int> {
  fuzz.either(
    fuzz.int_between(0, 20_000_000),
    fuzz.int_between(0, 1_000_000_000_000),
  )
}

/// The fee is at least `fee_fixed` and never above `fee_fixed + price`.
test prop_platform_fee_bounds(input via fuzz.tuple(configs(), prices())) {
  let (config, price) = input
  fuzz.label_when(
    price <= 20_000_000,
    @"price up to 20 ADA",
    @"price above 20 ADA",
  )
  let fee = platform_fee(config, price)
  fee >= config.fee_fixed && fee <= config.fee_fixed + price
}

/// The fee never decreases when the price grows, small steps included.
test prop_platform_fee_is_monotonic(
  input via fuzz.tuple3(configs(), prices(), fuzz.int_between(0, 1_000_000)),
) {
  let (config, price, step) = input
  platform_fee(config, price) <= platform_fee(config, price + step)
}

// ------------------------------------------------------------------ vectors
// Asserted against the platform_fee vectors of spec/vectors/formulas.json.

fn fee(fee_fixed: Int, fee_bp: Int, price: Int) -> Int {
  platform_fee(PlatformConfig { ..sample_config(), fee_fixed, fee_bp }, price)
}

test vector_platform_fee_fixed_plus_percentage() {
  fee(500_000, 250, 10_000_000) == 750000
}

test vector_platform_fee_zero() {
  fee(0, 0, 2_000_000) == 0
}

test vector_platform_fee_fixed_only() {
  fee(1_000_000, 0, 5_000_000) == 1000000
}

test vector_platform_fee_rounds_down() {
  fee(0, 333, 2_000_001) == 66600
}

test vector_platform_fee_full_percentage() {
  fee(170_000, 10_000, 3_000_000) == 3170000
}
