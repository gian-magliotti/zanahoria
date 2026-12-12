//// Carrot protocol types: the on-chain half of the interface contract.
////
//// This module mirrors spec/carrot.md §5 exactly. Any change here is a change
//// to the contract: update the spec and spec/vectors/*.json in the same pull
//// request, reviewed by every line that consumes them.
////
//// Encoding: every record is `Constr 0 [fields in declaration order]`; sum
//// types use the declaration order as constructor index.

use aiken/cbor
use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{AssetName, PolicyId}
use contracts_library/settings/types.{SettingsDatum} as settings_types

/// Basis points, 10_000 = 100%.
pub type Bp =
  Int

pub type Lovelace =
  Int

/// POSIX time in milliseconds.
pub type PosixMs =
  Int

/// Empty policy and name = ADA. The MVP only accepts ADA.
pub type Currency {
  policy: PolicyId,
  name: AssetName,
}

/// Open sum type: fixed amounts or per-sale commissions can be added later.
pub type Payment {
  Percentage { bp: Bp }
}

pub type StaffMember {
  pkh: VerificationKeyHash,
  payment: Payment,
  active: Bool,
}

pub type EventStatus {
  OnSale
  Cancelled
  Distributing
}

pub type EventDatum {
  organizer: VerificationKeyHash,
  event_policy: PolicyId,
  currency: Currency,
  /// >= 2_000_000 lovelace
  ticket_price: Int,
  /// Resale cap over the original price.
  max_resale_surcharge: Bp,
  /// Royalty to the organizer, on the original price.
  resale_fee: Bp,
  max_tickets: Int,
  /// K
  lot_count: Int,
  vouchers_per_ticket: Int,
  /// <= 10 members, unique pkhs, sum(bp) <= 10_000
  staff: List<StaffMember>,
  event_date: PosixMs,
  distribution_date: PosixMs,
  status: EventStatus,
  /// Voucher codes handed out round-robin (§7.3, L2.12): <= 10 codes of 1 to
  /// 16 bytes, repeats allowed; empty iff `vouchers_per_ticket == 0`.
  vouchers: List<ByteArray>,
}

pub type EventAction {
  MarkAbsent { staff_pkh: VerificationKeyHash }
  UpdateVouchers { vouchers: List<ByteArray>, amount: Int }
  Cancel
  Distribute
}

pub type LotDatum {
  event_policy: PolicyId,
  first: Int,
  last: Int,
  sold: Int,
}

pub type LotAction {
  Buy { buyer: VerificationKeyHash }
  CloseLot
}

pub type EscrowDatum {
  event_policy: PolicyId,
  /// Primary buyer, informational.
  buyer: VerificationKeyHash,
  /// Ticket the payment belongs to [D-2].
  number: Int,
  /// Informational; accounting uses the UTxO value [D-8].
  amount: Int,
}

pub type EscrowAction {
  Release
  Refund
}

pub type TicketDatum {
  event_policy: PolicyId,
  number: Int,
  owner: VerificationKeyHash,
  organizer: VerificationKeyHash,
  currency: Currency,
  original_price: Int,
  max_price: Int,
  resale_fee: Bp,
  /// = event_date
  resale_close: PosixMs,
  /// = distribution_date
  withdraw_from: PosixMs,
  /// Price in currency units.
  listed: Option<Int>,
}

pub type TicketAction {
  List { price: Int }
  Unlist
  BuyResale { buyer: VerificationKeyHash }
  Redeem { code: ByteArray, amount: Int }
  Withdraw
}

pub type ReferenceAction {
  BurnReference
}

pub type MintAction {
  CreateEvent
  BurnLot
  MintTicket
  RedeemVoucher
  BurnTicket
}

pub type PlatformConfig {
  platform_pkh: VerificationKeyHash,
  fee_bp: Bp,
  fee_fixed: Lovelace,
  resale_fee_bp: Bp,
  paused: Bool,
}

/// `SettingsDatum.current`. `settings_typed` only accepts `Constr(0, [_])`,
/// hence the single-field wrapper.
pub type PlatformSettings {
  config: PlatformConfig,
}

/// CIP-68 reference datum (label 100).
pub type Cip68Datum {
  metadata: Pairs<ByteArray, Data>,
  version: Int,
  extra: Data,
}

// ------------------------------------------------------------------ vectors
// Asserted against spec/vectors/{event,lot,mint-actions,platform-settings}.json.
// The hex comes from a Plutus Data encoder written from the §5 rules,
// independent of Aiken.

const organizer = #"01010101010101010101010101010101010101010101010101010101"

const staff_a = #"02020202020202020202020202020202020202020202020202020202"

const staff_b = #"03030303030303030303030303030303030303030303030303030303"

const buyer = #"04040404040404040404040404040404040404040404040404040404"

const platform = #"05050505050505050505050505050505050505050505050505050505"

const event_policy = #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0"

const event_date = 1_798_761_600_000

const distribution_date = 1_798_848_000_000

fn ada() -> Currency {
  Currency { policy: "", name: "" }
}

fn staff_active() -> StaffMember {
  StaffMember { pkh: staff_a, payment: Percentage { bp: 1500 }, active: True }
}

fn staff_absent() -> StaffMember {
  StaffMember { pkh: staff_b, payment: Percentage { bp: 0 }, active: False }
}

fn sample_event(status, staff) -> EventDatum {
  sample_event_with(status, staff, 2, ["DRINK", "DRINK", "MERCH"])
}

fn sample_event_with(status, staff, vouchers_per_ticket, vouchers) -> EventDatum {
  EventDatum {
    organizer,
    event_policy,
    currency: ada(),
    ticket_price: 10_000_000,
    max_resale_surcharge: 2_000,
    resale_fee: 500,
    max_tickets: 25,
    lot_count: 10,
    vouchers_per_ticket,
    staff,
    event_date,
    distribution_date,
    status,
    vouchers,
  }
}

fn config(paused: Bool) -> PlatformConfig {
  PlatformConfig {
    platform_pkh: platform,
    fee_bp: 250,
    fee_fixed: 500_000,
    resale_fee_bp: 100,
    paused,
  }
}

fn settings(paused: Bool) -> Data {
  let settings: Data = PlatformSettings { config: config(paused) }
  settings
}

// --- event.json --------------------------------------------------------------

test vector_event_datum_on_sale() {
  cbor.serialise(sample_event(OnSale, [staff_active(), staff_absent()])) == #"d8799f581c01010101010101010101010101010101010101010101010101010101581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0d8799f4040ff1a009896801907d01901f418190a029fd8799f581c02020202020202020202020202020202020202020202020202020202d8799f1905dcffd87a80ffd8799f581c03030303030303030303030303030303030303030303030303030303d8799f00ffd87980ffff1b000001a2ce8bd4001b000001a2d3b23000d879809f454452494e4b454452494e4b454d45524348ffff"
}

test vector_event_datum_cancelled_no_staff() {
  cbor.serialise(sample_event(Cancelled, [])) == #"d8799f581c01010101010101010101010101010101010101010101010101010101581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0d8799f4040ff1a009896801907d01901f418190a02801b000001a2ce8bd4001b000001a2d3b23000d87a809f454452494e4b454452494e4b454d45524348ffff"
}

test vector_event_datum_distributing() {
  cbor.serialise(sample_event(Distributing, [staff_active()])) == #"d8799f581c01010101010101010101010101010101010101010101010101010101581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0d8799f4040ff1a009896801907d01901f418190a029fd8799f581c02020202020202020202020202020202020202020202020202020202d8799f1905dcffd87a80ffff1b000001a2ce8bd4001b000001a2d3b23000d87b809f454452494e4b454452494e4b454d45524348ffff"
}

test vector_event_datum_without_vouchers() {
  cbor.serialise(sample_event_with(OnSale, [staff_active()], 0, [])) == #"d8799f581c01010101010101010101010101010101010101010101010101010101581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0d8799f4040ff1a009896801907d01901f418190a009fd8799f581c02020202020202020202020202020202020202020202020202020202d8799f1905dcffd87a80ffff1b000001a2ce8bd4001b000001a2d3b23000d8798080ff"
}

test vector_event_status_on_sale() {
  cbor.serialise(OnSale) == #"d87980"
}

test vector_event_status_cancelled() {
  cbor.serialise(Cancelled) == #"d87a80"
}

test vector_event_status_distributing() {
  cbor.serialise(Distributing) == #"d87b80"
}

test vector_staff_member_active() {
  cbor.serialise(staff_active()) == #"d8799f581c02020202020202020202020202020202020202020202020202020202d8799f1905dcffd87a80ff"
}

test vector_staff_member_absent() {
  cbor.serialise(staff_absent()) == #"d8799f581c03030303030303030303030303030303030303030303030303030303d8799f00ffd87980ff"
}

test vector_payment_percentage() {
  cbor.serialise(Percentage { bp: 1500 }) == #"d8799f1905dcff"
}

test vector_currency_ada() {
  cbor.serialise(ada()) == #"d8799f4040ff"
}

test vector_event_action_mark_absent() {
  cbor.serialise(MarkAbsent { staff_pkh: staff_a }) == #"d8799f581c02020202020202020202020202020202020202020202020202020202ff"
}

test vector_event_action_update_vouchers() {
  cbor.serialise(UpdateVouchers { vouchers: ["DRINK", "MERCH"], amount: 3 }) == #"d87a9f9f454452494e4b454d45524348ff03ff"
}

test vector_event_action_update_vouchers_none() {
  cbor.serialise(UpdateVouchers { vouchers: [], amount: 0 }) == #"d87a9f8000ff"
}

test vector_event_action_cancel() {
  cbor.serialise(Cancel) == #"d87b80"
}

test vector_event_action_distribute() {
  cbor.serialise(Distribute) == #"d87c80"
}

// --- lot.json ----------------------------------------------------------------

test vector_lot_datum_fresh() {
  cbor.serialise(LotDatum { event_policy, first: 1, last: 3, sold: 0 }) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0010300ff"
}

test vector_lot_datum_partially_sold() {
  cbor.serialise(LotDatum { event_policy, first: 16, last: 18, sold: 2 }) == #"d8799f581ce0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0101202ff"
}

test vector_lot_action_buy() {
  cbor.serialise(Buy { buyer }) == #"d8799f581c04040404040404040404040404040404040404040404040404040404ff"
}

test vector_lot_action_close_lot() {
  cbor.serialise(CloseLot) == #"d87a80"
}

// --- mint-actions.json -------------------------------------------------------

test vector_mint_action_create_event() {
  cbor.serialise(CreateEvent) == #"d87980"
}

test vector_mint_action_burn_lot() {
  cbor.serialise(BurnLot) == #"d87a80"
}

test vector_mint_action_mint_ticket() {
  cbor.serialise(MintTicket) == #"d87b80"
}

test vector_mint_action_redeem_voucher() {
  cbor.serialise(RedeemVoucher) == #"d87c80"
}

test vector_mint_action_burn_ticket() {
  cbor.serialise(BurnTicket) == #"d87d80"
}

// --- platform-settings.json --------------------------------------------------

test vector_platform_config() {
  cbor.serialise(config(False)) == #"d8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87980ff"
}

test vector_platform_settings() {
  cbor.serialise(settings(False)) == #"d8799fd8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87980ffff"
}

test vector_platform_settings_paused() {
  cbor.serialise(settings(True)) == #"d8799fd8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87a80ffff"
}

test vector_settings_datum_current_only() {
  cbor.serialise(
    SettingsDatum { current: settings(False), next: None, next_apply: None },
  ) == #"d8799fd8799fd8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87980ffffd87a80d87a80ff"
}

test vector_settings_datum_pending_pause() {
  cbor.serialise(
    SettingsDatum {
      current: settings(False),
      next: Some(settings(True)),
      next_apply: Some(event_date),
    },
  ) == #"d8799fd8799fd8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87980ffffd8799fd8799fd8799f581c0505050505050505050505050505050505050505050505050505050518fa1a0007a1201864d87a80ffffffd8799f1b000001a2ce8bd400ffff"
}
