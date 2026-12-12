//// Token names of an event policy `E` (spec §4.1, D-10).
////
//// Tickets follow CIP-68: the user token (label 222) and the reference NFT
//// (label 100) share the suffix `ascii(n)`, the decimal ticket number without
//// leading zeros. Each voucher type is `"VOUCHER_" ++ code` (L2.12); the
//// other names are fixed.

use aiken/cbor
use aiken/collection/list
use aiken/fuzz
use aiken/primitive/bytearray
use cardano/assets.{AssetName}

/// CIP-67 prefix of label 222 (user NFT).
pub const user_label: ByteArray = #"000de140"

/// CIP-67 prefix of label 100 (reference NFT).
pub const reference_label: ByteArray = #"000643b0"

pub const event_token_name: AssetName = "EVENT"

pub const lot_token_name: AssetName = "LOT"

/// Prefix of every voucher name.
pub const voucher_prefix: ByteArray = "VOUCHER_"

/// Maximum length of a voucher code, in bytes (`EventDatum.vouchers`).
pub const max_voucher_code_length: Int = 16

/// Whether `code` is a valid voucher code: 1 to 16 bytes, any content.
pub fn is_voucher_code(code: ByteArray) -> Bool {
  let length = bytearray.length(code)
  length >= 1 && length <= max_voucher_code_length
}

/// `"VOUCHER_" ++ code`. Only meaningful for a valid code (1 to 16 bytes), so
/// the name is 9 to 24 bytes long.
pub fn voucher_token_name(code: ByteArray) -> AssetName {
  bytearray.concat(voucher_prefix, code)
}

/// Whether `name` is a voucher name: `"VOUCHER_"` followed by a valid code.
/// It starts with `V` (0x56), so it is never a 222/100 name (0x00…), nor
/// `EVENT` or `LOT`.
pub fn is_voucher_name(name: AssetName) -> Bool {
  bytearray.starts_with(name, voucher_prefix) && is_voucher_code(
    bytearray.drop(name, 8),
  )
}

/// `000de140 ++ ascii(n)`. Only meaningful for `n ≥ 1`.
pub fn user_token_name(n: Int) -> AssetName {
  bytearray.concat(user_label, ascii(n, #""))
}

/// `000643b0 ++ ascii(n)`. Only meaningful for `n ≥ 1`.
pub fn reference_token_name(n: Int) -> AssetName {
  bytearray.concat(reference_label, ascii(n, #""))
}

/// The ticket number of a user token (222) name, or `None` if `name` is not
/// one.
pub fn number_of(name: AssetName) -> Option<Int> {
  number_with_label(user_label, name)
}

/// The ticket number of a reference token (100) name, or `None` if `name` is
/// not one.
pub fn reference_number_of(name: AssetName) -> Option<Int> {
  number_with_label(reference_label, name)
}

/// Decimal digits of `n ≥ 0`, most significant first, prepended to `acc`.
fn ascii(n: Int, acc: ByteArray) -> ByteArray {
  let acc = bytearray.push(acc, 48 + n % 10)
  if n < 10 {
    acc
  } else {
    ascii(n / 10, acc)
  }
}

fn number_with_label(label: ByteArray, name: AssetName) -> Option<Int> {
  if bytearray.starts_with(name, label) {
    decimal(bytearray.drop(name, bytearray.length(label)))
  } else {
    None
  }
}

/// Strict inverse of `ascii`: non-empty, only `0`–`9`, no leading zero (so
/// `"0"` is rejected too, and `n ≥ 1`).
fn decimal(digits: ByteArray) -> Option<Int> {
  if bytearray.is_empty(digits) || bytearray.at(digits, 0) == 48 {
    None
  } else {
    bytearray.foldl(
      digits,
      Some(0),
      fn(byte, acc) {
        when acc is {
          Some(n) ->
            if byte >= 48 && byte <= 57 {
              Some(n * 10 + byte - 48)
            } else {
              None
            }
          None -> None
        }
      },
    )
  }
}

// ------------------------------------------------------------------- names

test user_token_name_24() {
  user_token_name(24) == #"000de1403234"
}

test reference_token_name_24() {
  reference_token_name(24) == #"000643b03234"
}

test token_names_1() {
  and {
    user_token_name(1) == #"000de14031",
    reference_token_name(1) == #"000643b031",
  }
}

test token_names_1_000_000() {
  and {
    user_token_name(1_000_000) == #"000de14031303030303030",
    reference_token_name(1_000_000) == #"000643b031303030303030",
  }
}

test token_names_10() {
  user_token_name(10) == #"000de1403130"
}

test voucher_token_names() {
  and {
    voucher_token_name("DRINK") == "VOUCHER_DRINK",
    voucher_token_name("A") == #"564f55434845525f41",
    bytearray.length(voucher_token_name("ABCDEFGHIJKLMNOP")) == 24,
  }
}

// ---------------------------------------------------------------- vouchers

test is_voucher_name_accepts_codes_of_1_to_16_bytes() {
  and {
    is_voucher_name(voucher_token_name("A")),
    is_voucher_name(voucher_token_name("DRINK")),
    is_voucher_name(voucher_token_name("ABCDEFGHIJKLMNOP")),
    // Any byte is allowed in a code, including `_`, digits and 0x00.
    is_voucher_name(voucher_token_name("_")),
    is_voucher_name(voucher_token_name("24")),
    is_voucher_name(voucher_token_name(#"00ff")),
  }
}

test is_voucher_name_rejects_empty_and_long_codes() {
  and {
    !is_voucher_name(voucher_prefix),
    !is_voucher_name(voucher_token_name("ABCDEFGHIJKLMNOPQ")),
  }
}

/// The pre-L2.12 single token, the other fixed names, the CIP-68 pair and
/// look-alikes of the prefix are not vouchers.
test is_voucher_name_rejects_other_names() {
  and {
    !is_voucher_name("VOUCHER"),
    !is_voucher_name("VOUCHERDRINK"),
    !is_voucher_name("voucher_DRINK"),
    !is_voucher_name("XVOUCHER_DRINK"),
    !is_voucher_name(event_token_name),
    !is_voucher_name(lot_token_name),
    !is_voucher_name(user_token_name(24)),
    !is_voucher_name(reference_token_name(24)),
    !is_voucher_name(#""),
  }
}

test voucher_names_are_not_ticket_names() {
  and {
    number_of(voucher_token_name("1")) == None,
    reference_number_of(voucher_token_name("1")) == None,
  }
}

/// Every name accepted is a prefix plus a 1–16 byte code, and that code
/// round-trips; nothing shorter or longer is accepted.
test prop_is_voucher_name(code via fuzz.bytearray_between(0, 20)) {
  let length = bytearray.length(code)
  let ok = length >= 1 && length <= 16
  fuzz.label_when(ok, @"valid code", @"invalid code")
  and {
    is_voucher_code(code) == ok,
    is_voucher_name(voucher_token_name(code)) == ok,
    number_of(voucher_token_name(code)) == None,
    reference_number_of(voucher_token_name(code)) == None,
  }
}

/// Voucher names sort after every 222/100 name: `MintTicket` matches the
/// pair positionally before the vouchers.
test prop_voucher_names_sort_after_the_pair(
  (code, n) via fuzz.both(
    fuzz.bytearray_between(1, 16),
    fuzz.int_between(1, 1_000_000_000),
  ),
) {
  and {
    bytearray.compare(reference_token_name(n), voucher_token_name(code)) == Less,
    bytearray.compare(user_token_name(n), voucher_token_name(code)) == Less,
  }
}

// ----------------------------------------------------------------- parsing

test number_of_user_token() {
  and {
    number_of(user_token_name(24)) == Some(24),
    number_of(user_token_name(1)) == Some(1),
    number_of(user_token_name(10)) == Some(10),
    number_of(user_token_name(1_000_000)) == Some(1_000_000),
  }
}

test reference_number_of_reference_token() {
  and {
    reference_number_of(reference_token_name(24)) == Some(24),
    reference_number_of(reference_token_name(1)) == Some(1),
  }
}

test number_of_rejects_other_labels() {
  and {
    number_of(reference_token_name(24)) == None,
    reference_number_of(user_token_name(24)) == None,
    // Label 333 (FT).
    number_of(#"0014df103234") == None,
    number_of(event_token_name) == None,
    number_of(lot_token_name) == None,
    number_of(voucher_token_name("DRINK")) == None,
  }
}

test number_of_rejects_leading_zeros() {
  and {
    // "024"
    number_of(#"000de140303234") == None,
    // "0"
    number_of(#"000de14030") == None,
    reference_number_of(#"000643b030") == None,
  }
}

test number_of_rejects_empty_and_short() {
  and {
    number_of(#"") == None,
    number_of(#"000de1") == None,
    number_of(user_label) == None,
    reference_number_of(reference_label) == None,
  }
}

test number_of_rejects_non_digits() {
  and {
    // "2a"
    number_of(#"000de1403261") == None,
    // "-1"
    number_of(#"000de1402d31") == None,
    // "+1"
    number_of(#"000de1402b31") == None,
    // "1 "
    number_of(#"000de1403120") == None,
    // "/" (47) and ":" (58) surround the digits.
    number_of(#"000de1402f") == None,
    number_of(#"000de1403a") == None,
  }
}

// ------------------------------------------------------------------ length

test names_fit_32_bytes_below_10_pow_28() {
  let n = 9_999_999_999_999_999_999_999_999_999
  and {
    bytearray.length(user_token_name(n)) == 32,
    bytearray.length(reference_token_name(n)) == 32,
    number_of(user_token_name(n)) == Some(n),
  }
}

test names_exceed_32_bytes_from_10_pow_28() {
  bytearray.length(user_token_name(10_000_000_000_000_000_000_000_000_000)) == 33
}

// -------------------------------------------------------------- round trip

/// Boundaries of every digit count in [1, 10^9]: 10^k − 1, 10^k, 10^k + 1.
fn digit_boundaries() -> List<Int> {
  [
    1, 2, 8, 9, 10, 11, 99, 100, 101, 999, 1_000, 1_001, 9_999, 10_000, 10_001,
    99_999, 100_000, 100_001, 999_999, 1_000_000, 1_000_001, 9_999_999,
    10_000_000, 10_000_001, 99_999_999, 100_000_000, 100_000_001, 999_999_999,
    1_000_000_000,
  ]
}

test round_trip_digit_boundaries() {
  list.all(
    digit_boundaries(),
    fn(n) {
      and {
        number_of(user_token_name(n)) == Some(n),
        reference_number_of(reference_token_name(n)) == Some(n),
      }
    },
  )
}

test prop_round_trip(n via fuzz.int_between(1, 1_000_000_000)) {
  and {
    number_of(user_token_name(n)) == Some(n),
    reference_number_of(reference_token_name(n)) == Some(n),
    number_of(reference_token_name(n)) == None,
    reference_number_of(user_token_name(n)) == None,
  }
}

test prop_names_fit_32_bytes(
  n via fuzz.int_between(1, 9_999_999_999_999_999_999_999_999_999),
) {
  and {
    bytearray.length(user_token_name(n)) <= 32,
    bytearray.length(reference_token_name(n)) <= 32,
  }
}

/// Every suffix `number_of` accepts is the canonical `ascii(n)`: no two names
/// map to the same ticket.
test prop_number_of_is_canonical(suffix via fuzz.bytearray_between(0, 8)) {
  let name = bytearray.concat(user_label, suffix)
  when number_of(name) is {
    Some(n) -> {
      fuzz.label(@"accepted")
      user_token_name(n) == name
    }
    None -> {
      fuzz.label(@"rejected")
      True
    }
  }
}

/// Same as above, biased towards digit-only suffixes so both branches run.
test prop_number_of_is_canonical_digits(
  digits via fuzz.list_between(fuzz.int_between(48, 57), 1, 8),
) {
  let suffix = list.foldr(digits, #"", fn(d, acc) { bytearray.push(acc, d) })
  let name = bytearray.concat(user_label, suffix)
  when number_of(name) is {
    Some(n) -> {
      fuzz.label(@"accepted")
      user_token_name(n) == name
    }
    None -> {
      fuzz.label(@"leading zero")
      bytearray.at(bytearray.drop(name, 4), 0) == 48
    }
  }
}

// ------------------------------------------------------------------ vectors
// Asserted against `spec/vectors/token-names.json` (CBOR of the asset name as
// a ByteArray).

test vector_user_token_name_24() {
  cbor.serialise(user_token_name(24)) == #"46000de1403234"
}

test vector_reference_token_name_24() {
  cbor.serialise(reference_token_name(24)) == #"46000643b03234"
}

test vector_user_token_name_1() {
  cbor.serialise(user_token_name(1)) == #"45000de14031"
}

test vector_reference_token_name_1() {
  cbor.serialise(reference_token_name(1)) == #"45000643b031"
}

test vector_event_token_name() {
  cbor.serialise(event_token_name) == #"454556454e54"
}

test vector_lot_token_name() {
  cbor.serialise(lot_token_name) == #"434c4f54"
}

test vector_voucher_token_name_drink() {
  cbor.serialise(voucher_token_name("DRINK")) == #"4d564f55434845525f4452494e4b"
}

test vector_voucher_token_name_one_byte() {
  cbor.serialise(voucher_token_name("A")) == #"49564f55434845525f41"
}

test vector_voucher_token_name_sixteen_bytes() {
  cbor.serialise(voucher_token_name("ABCDEFGHIJKLMNOP")) == #"5818564f55434845525f4142434445464748494a4b4c4d4e4f50"
}
