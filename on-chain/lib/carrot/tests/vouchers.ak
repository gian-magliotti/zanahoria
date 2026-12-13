//// Deferred tests of the voucher types with round-robin distribution (issue
//// #25, section L2.12; spec/carrot.md §7.1–§7.4, L2.12): property tests of
//// `utils.valid_vouchers`, `utils.ticket_vouchers`, `cip68.is_voucher_name`,
//// `lot.Buy` with the round, `MintTicket` with voucher names and `Redeem`
//// with several types, plus the `UpdateVouchers` → `Buy` composition.
////
//// Every expected value is written out or computed by an independent copy of
//// the rule (`fixtures/lot.round_vouchers` enumerates the round voucher by
//// voucher); the code under test is never its own oracle.

use aiken/collection/dict
use aiken/collection/list
use aiken/fuzz
use aiken/primitive/bytearray
use cardano/assets.{AssetName, Assets}
use cardano/transaction.{Output, Transaction}
use carrot/cip68.{is_voucher_name, reference_token_name, user_token_name}
use carrot/event as event_rules
use carrot/fixtures/base.{
  buyer, distribution_date, drink, escrow_script, event_policy, food, merch,
  mock_input, mock_ref, mock_tx, reference_script, script_output, settings_name,
  settings_policy, staff_a, tickets_script, with_event_ref, with_input,
  with_mint, with_output, with_signer, with_validity,
}
use carrot/fixtures/event.{event_spend_tx, lot_input, new_event}
use carrot/fixtures/lot as lot_fixtures
use carrot/lot.{LotParams, validate_buy}
use carrot/ticket_mint.{validate_mint_ticket}
use carrot/tickets.{validate_redeem}
use carrot/types.{
  EventDatum, LotDatum, Percentage, StaffMember, TicketDatum, UpdateVouchers,
}
use carrot/utils

// ------------------------------------------------------------------ fixtures

/// Codes of the fuzzers: short, long (16 bytes) and one-byte codes.
fn alphabet() -> List<ByteArray> {
  ["DRINK", "MERCH", "FOOD", "A", "ABCDEFGHIJKLMNOP"]
}

/// `"VOUCHER_" ++ code`, written out (not `cip68.voucher_token_name`).
fn name_of(code: ByteArray) -> AssetName {
  bytearray.concat("VOUCHER_", code)
}

/// Sum of every quantity of `policy` in `value`.
fn total_of(value: Assets) -> Int {
  list.foldl(
    dict.to_pairs(assets.tokens(value, event_policy)),
    0,
    fn(Pair(_, q), acc) { acc + q },
  )
}

fn round_event(vouchers: List<ByteArray>, per_ticket: Int) -> EventDatum {
  EventDatum {
    ..new_event(100, 1, []),
    vouchers,
    vouchers_per_ticket: per_ticket,
  }
}

fn lot_params() -> LotParams {
  LotParams {
    settings_policy,
    settings_name,
    tickets_script,
    reference_script,
    escrow_script,
  }
}

/// `lot.Buy` of ticket `n` from lot `[1, 20]` (`n - 1` sold).
fn run_buy(n: Int, tx: Transaction) -> Bool {
  validate_buy(
    lot_params(),
    LotDatum { event_policy, first: 1, last: 20, sold: n - 1 },
    buyer,
    mock_ref(20),
    tx,
  )
}

/// Position of the ticket output in `lot_fixtures.buy_tx`.
const ticket_at = 1

/// Replaces output `index` of `tx` by `f(output)`.
fn map_output(
  tx: Transaction,
  index: Int,
  f: fn(Output) -> Output,
) -> Transaction {
  Transaction {
    ..tx,
    outputs: list.indexed_map(
      tx.outputs,
      fn(i, o) {
        if i == index {
          f(o)
        } else {
          o
        }
      },
    ),
  }
}

/// Adds `q` of `name` to the ticket output of `tx`.
fn add_to_ticket(tx: Transaction, name: AssetName, q: Int) -> Transaction {
  map_output(
    tx,
    ticket_at,
    fn(o) { Output { ..o, value: assets.add(o.value, event_policy, name, q) } },
  )
}

/// Adds `q` of `name` to the mint of `tx`.
fn add_to_mint(tx: Transaction, name: AssetName, q: Int) -> Transaction {
  Transaction { ..tx, mint: assets.add(tx.mint, event_policy, name, q) }
}

// ------------------------------------------------------- utils.valid_vouchers

/// The rule of §7.1/§7.2 written apart: `per_ticket ≥ 0`, the list is empty
/// iff `per_ticket == 0`, at most 10 codes, each of 1 to 16 bytes.
fn valid_vouchers_spec(codes: List<ByteArray>, per_ticket: Int) -> Bool {
  let n = list.length(codes)
  and {
    per_ticket >= 0,
    n == 0 == ( per_ticket == 0 ),
    n <= 10,
    list.all(
      codes,
      fn(c) { bytearray.length(c) >= 1 && bytearray.length(c) <= 16 },
    ),
  }
}

/// Random lists of 0 to 12 codes of 0 to 20 bytes and `per_ticket` in
/// `-2..5`, against the rule written apart.
test prop_valid_vouchers_matches_the_rule(
  (codes, per_ticket) via fuzz.both(
    fuzz.list_between(fuzz.bytearray_between(0, 20), 0, 12),
    fuzz.int_between(-2, 5),
  ),
) {
  let ok = valid_vouchers_spec(codes, per_ticket)
  fuzz.label_when(ok, @"valid", @"invalid")
  utils.valid_vouchers(codes, per_ticket) == ok
}

/// The same, biased towards the edges of each condition: 9 to 11 codes of 0,
/// 1, 16 or 17 bytes, and `per_ticket` in `-1..1`.
test prop_valid_vouchers_edges(
  (codes, per_ticket) via fuzz.both(
    fuzz.list_between(
      fuzz.one_of(["", "A", "ABCDEFGHIJKLMNOP", "ABCDEFGHIJKLMNOPQ"]),
      0,
      11,
    ),
    fuzz.int_between(-1, 1),
  ),
) {
  let ok = valid_vouchers_spec(codes, per_ticket)
  fuzz.label_when(ok, @"valid", @"invalid")
  utils.valid_vouchers(codes, per_ticket) == ok
}

test valid_vouchers_examples() {
  and {
    utils.valid_vouchers([], 0),
    utils.valid_vouchers(["DRINK"], 1_000_000),
    utils.valid_vouchers(list.repeat("ABCDEFGHIJKLMNOP", 10), 1),
    !utils.valid_vouchers(list.repeat("A", 11), 1),
    !utils.valid_vouchers([], 1),
    !utils.valid_vouchers(["A"], 0),
    !utils.valid_vouchers(["A"], -1),
    !utils.valid_vouchers([], -1),
    !utils.valid_vouchers(["A", ""], 2),
    !utils.valid_vouchers(["ABCDEFGHIJKLMNOPQ"], 1),
  }
}

// ------------------------------------------------------ utils.ticket_vouchers

/// Quantity of `code`'s voucher that ticket `n` gets.
fn got(codes: List<ByteArray>, k: Int, n: Int, code: ByteArray) -> Int {
  assets.quantity_of(
    utils.ticket_vouchers(event_policy, codes, k, n),
    event_policy,
    name_of(code),
  )
}

/// Fair round in one cycle: over any `len` consecutive tickets, each position
/// of the list hands out exactly `k` vouchers, so each code gets `k` times its
/// number of occurrences in the list.
test prop_round_is_fair_over_a_cycle(
  (codes, k, start) via fuzz.tuple3(
    fuzz.list_between(fuzz.one_of(alphabet()), 1, 10),
    fuzz.int_between(1, 25),
    fuzz.int_between(1, 1_000_000),
  ),
) {
  let len = list.length(codes)
  let tickets = list.range(start, start + len - 1)
  list.all(
    list.unique(codes),
    fn(code) {
      let given = list.foldl(
        tickets,
        0,
        fn(n, acc) { acc + got(codes, k, n, code) },
      )
      given == k * list.count(codes, fn(c) { c == code })
    },
  )
}

/// With distinct codes, position `j` of the list is code `j`: each one gets
/// exactly `k` vouchers over any `len` consecutive tickets.
test prop_round_is_fair_per_position(
  (len, k, start) via fuzz.tuple3(
    fuzz.int_between(1, 10),
    fuzz.int_between(1, 40),
    fuzz.int_between(1, 1_000_000),
  ),
) {
  let codes = list.take(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"], len)
  list.all(
    codes,
    fn(code) {
      list.foldl(
        list.range(start, start + len - 1),
        0,
        fn(n, acc) { acc + got(codes, k, n, code) },
      ) == k
    },
  )
}

/// Each ticket gets exactly `k` vouchers in total, only of listed types, with
/// random lists, `k` up to 10¹² and `n` up to 10⁹ (far above any
/// `max_tickets`).
test prop_each_ticket_gets_k_vouchers(
  (codes, k, n) via fuzz.tuple3(
    fuzz.list_between(fuzz.one_of(alphabet()), 1, 10),
    fuzz.either(fuzz.int_between(0, 30), fuzz.int_between(0, 1_000_000_000_000)),
    fuzz.either(fuzz.int_between(1, 100), fuzz.int_between(1, 1_000_000_000)),
  ),
) {
  let vouchers = utils.ticket_vouchers(event_policy, codes, k, n)
  let policies = if k == 0 {
    []
  } else {
    [event_policy]
  }
  and {
    total_of(vouchers) == k,
    list.all(
      dict.keys(assets.tokens(vouchers, event_policy)),
      fn(name) { list.any(codes, fn(c) { name_of(c) == name }) },
    ),
    assets.policies(vouchers) == policies,
  }
}

/// `n` near the 10 000 tickets an event may sell and `k` near its limits:
/// the window keeps cycling from `(n-1)·k`, compared with the enumeration.
test prop_round_near_the_last_ticket(
  (codes, k, n) via fuzz.tuple3(
    fuzz.list_between(fuzz.one_of(alphabet()), 1, 10),
    fuzz.int_between(1, 12),
    fuzz.int_between(9_990, 10_000),
  ),
) {
  utils.ticket_vouchers(event_policy, codes, k, n) == lot_fixtures.round_vouchers(
    codes,
    k,
    n,
  )
}

/// Without codes there are no vouchers, whatever `k` and `n` (a valid event
/// has `k == 0` then).
test prop_round_without_codes(
  (k, n) via fuzz.both(fuzz.int_between(0, 100), fuzz.int_between(1, 10_000)),
) {
  utils.ticket_vouchers(event_policy, [], k, n) == assets.zero
}

// --------------------------------------------------------- cip68 voucher names

/// `is_voucher_name` written apart: the first 8 bytes are `"VOUCHER_"` and
/// 1 to 16 bytes follow.
fn is_voucher_name_spec(name: ByteArray) -> Bool {
  let n = bytearray.length(name)
  n >= 9 && n <= 24 && bytearray.slice(name, 0, 7) == "VOUCHER_"
}

/// Any name: a valid or broken prefix (`VOUCHER_`, `VOUCHER`, `VOUCHER-`,
/// `voucher_`, `XVOUCHER_`, none) followed by 0 to 20 random bytes.
test prop_is_voucher_name_matches_the_rule(
  (prefix, rest) via fuzz.both(
    fuzz.one_of(
      ["VOUCHER_", "VOUCHER", "VOUCHER-", "voucher_", "XVOUCHER_", ""],
    ),
    fuzz.bytearray_between(0, 20),
  ),
) {
  let name = bytearray.concat(prefix, rest)
  let ok = is_voucher_name_spec(name)
  fuzz.label_when(ok, @"voucher", @"not a voucher")
  and {
    is_voucher_name(name) == ok,
    cip68.is_voucher_code(rest) == (
      bytearray.length(rest) >= 1 && bytearray.length(rest) <= 16
    ),
  }
}

test is_voucher_code_edges() {
  and {
    !cip68.is_voucher_code(""),
    cip68.is_voucher_code("A"),
    cip68.is_voucher_code("ABCDEFGHIJKLMNOP"),
    !cip68.is_voucher_code("ABCDEFGHIJKLMNOPQ"),
  }
}

/// The prefix must be at the start, and exactly `"VOUCHER_"`: one byte off on
/// each position fails.
test is_voucher_name_each_prefix_byte_counts() {
  list.all(
    list.range(0, 7),
    fn(i) {
      let broken = bytearray.concat(
        bytearray.concat(
          bytearray.take("VOUCHER_", i),
          bytearray.push(#"", bytearray.at("VOUCHER_", i) + 1),
        ),
        bytearray.drop("VOUCHER_DRINK", i + 1),
      )
      !is_voucher_name(broken)
    },
  )
}

// -------------------------------------------------------- lot.Buy with the round

/// Random list, `k` and ticket number: the exact round passes; adding or
/// removing 1 of any minted type, or swapping one voucher for another type, in
/// the mint, in the ticket output or in both, fails.
test prop_buy_with_the_exact_round(
  (codes, k, n, pick) via fuzz.tuple4(
    fuzz.list_between(fuzz.one_of(alphabet()), 1, 5),
    fuzz.int_between(1, 6),
    fuzz.int_between(1, 20),
    fuzz.int_between(0, 1_000),
  ),
) {
  let tx = lot_fixtures.buy_tx(round_event(codes, k), 1, 20, n - 1)
  let names = dict.keys(
    assets.tokens(lot_fixtures.round_vouchers(codes, k, n), event_policy),
  )
  expect Some(name) = list.at(names, pick % list.length(names))
  // A type outside the round for this ticket, or outside the list.
  let other = when
    list.find(alphabet(), fn(c) { !list.has(names, name_of(c)) })
  is {
    Some(c) -> name_of(c)
    None -> "VOUCHER_ZZZ"
  }
  let both = fn(t, nm, q) { t |> add_to_mint(nm, q) |> add_to_ticket(nm, q) }
  and {
    run_buy(n, tx),
    validate_mint_ticket(event_policy, tx),
    !run_buy(n, tx |> add_to_mint(name, 1)),
    !run_buy(n, tx |> add_to_mint(name, -1)),
    !run_buy(n, tx |> add_to_ticket(name, 1)),
    !run_buy(n, tx |> add_to_ticket(name, -1)),
    !run_buy(n, both(tx, name, 1)),
    !run_buy(n, both(tx, name, -1)),
    !run_buy(n, both(both(tx, name, -1), other, 1)),
    !run_buy(n, tx |> add_to_mint(name, -1) |> add_to_mint(other, 1)),
    !run_buy(n, tx |> add_to_ticket(name, -1) |> add_to_ticket(other, 1)),
  }
}

// ------------------------------------------------------------ MintTicket names

/// `MintTicket` mint of ticket `n` plus `vouchers`, with a lot input.
fn mint_ticket_tx(n: Int, vouchers: List<(AssetName, Int)>) -> Transaction {
  mock_tx()
    |> with_input(lot_input(0, 1, 20, 0))
    |> with_mint(
        list.foldl(
          vouchers,
          assets.from_asset(event_policy, user_token_name(n), 1)
            |> assets.add(event_policy, reference_token_name(n), 1),
          fn((name, q), acc) { assets.add(acc, event_policy, name, q) },
        ),
      )
}

/// Any set of valid voucher names (codes of 1 to 16 random bytes) with
/// positive quantities passes; adding one name that is not a voucher (similar
/// prefix, empty code, code over 16 bytes) fails.
test prop_mint_ticket_voucher_names(
  (n, vouchers, bad_prefix, bad_code) via fuzz.tuple4(
    fuzz.int_between(1, 10_000),
    fuzz.list_between(
      fuzz.both(fuzz.bytearray_between(1, 16), fuzz.int_between(1, 1_000)),
      0,
      10,
    ),
    fuzz.one_of(
      ["VOUCHER-", "voucher_", "XVOUCHER_", "VOUCHE_", "OUCHER_", "VOUCHER_"],
    ),
    fuzz.either(fuzz.constant(""), fuzz.bytearray_between(17, 24)),
  ),
) {
  let good = list.map(vouchers, fn((code, q)) { (name_of(code), q) })
  // With the `VOUCHER_` prefix the code is broken (empty or too long); with a
  // broken prefix any short code.
  let bad = if bad_prefix == "VOUCHER_" {
    bytearray.concat(bad_prefix, bad_code)
  } else {
    bytearray.concat(bad_prefix, "DRINK")
  }
  and {
    validate_mint_ticket(event_policy, mint_ticket_tx(n, good)),
    !validate_mint_ticket(event_policy, mint_ticket_tx(n, [(bad, 1), ..good])),
  }
}

// ------------------------------------------------------- Redeem with several types

/// Ticket 24 of the test event, owned by `buyer`.
fn redeem_datum() -> TicketDatum {
  lot_fixtures.ticket_datum(new_event(100, 1, []), 24, buyer)
}

fn holding(vouchers: List<(AssetName, Int)>) -> Assets {
  list.foldl(
    vouchers,
    assets.from_lovelace(2_000_000)
      |> assets.add(event_policy, user_token_name(24), 1),
    fn((name, q), acc) { assets.add(acc, event_policy, name, q) },
  )
}

/// `Redeem` tx: the ticket holding `held`, the continuation holding `next`,
/// `mint` of `E`, the event `OnSale` with `staff_a` active, signed by the
/// owner and `staff_a`, before `distribution_date`.
fn redeem_tx(held: Assets, next: Assets, mint: Assets) -> Transaction {
  mock_tx()
    |> with_input(
        mock_input(0, script_output(tickets_script, held, redeem_datum())),
      )
    |> with_output(script_output(tickets_script, next, redeem_datum()))
    |> with_mint(mint)
    |> with_event_ref(
        new_event(
          100,
          1,
          [
            StaffMember {
              pkh: staff_a,
              payment: Percentage { bp: 0 },
              active: True,
            },
          ],
        ),
      )
    |> with_signer(staff_a)
    |> with_signer(buyer)
    |> with_validity(None, Some(distribution_date - 1))
}

fn redeem(code: ByteArray, amount: Int, tx: Transaction) -> Bool {
  validate_redeem(redeem_datum(), code, amount, mock_ref(0), tx)
}

/// Random holdings of 1 to 5 types: redeeming `amount` of one held type
/// passes; `amount ± 1` in the redeemer, another type in the mint (instead
/// or on top), or another type touched in the continuation fail.
test prop_redeem_one_type_of_several(
  (held, pick, amount_seed) via fuzz.tuple3(
    fuzz.list_between(fuzz.int_between(1, 50), 1, 5),
    fuzz.int_between(0, 1_000),
    fuzz.int_between(0, 1_000),
  ),
) {
  // Distinct codes, one quantity each.
  let types = list.indexed_map(
    held,
    fn(i, q) {
      expect Some(c) = list.at(alphabet(), i)
      (c, q)
    },
  )
  expect Some((code, q)) = list.at(types, pick % list.length(types))
  let amount = 1 + amount_seed % q
  let name = name_of(code)
  let own = holding(list.map(types, fn((c, x)) { (name_of(c), x) }))
  let next = assets.add(own, event_policy, name, -amount)
  let burn = assets.from_asset(event_policy, name, -amount)
  // Another type: held if there is one, otherwise one the ticket lacks.
  let other = when list.find(types, fn((c, _)) { c != code }) is {
    Some((c, _)) -> name_of(c)
    None -> "VOUCHER_ZZZ"
  }
  and {
    redeem(code, amount, redeem_tx(own, next, burn)),
    !redeem(code, amount + 1, redeem_tx(own, next, burn)),
    !redeem(code, amount - 1, redeem_tx(own, next, burn)),
    !redeem(
      code,
      amount,
      redeem_tx(
        own,
        assets.add(own, event_policy, other, -1),
        assets.from_asset(event_policy, other, -1),
      ),
    ),
    !redeem(
      code,
      amount,
      redeem_tx(
        own,
        assets.add(next, event_policy, other, -1),
        assets.add(burn, event_policy, other, -1),
      ),
    ),
    !redeem(
      code,
      amount,
      redeem_tx(own, assets.add(next, event_policy, other, 1), burn),
    ),
    !redeem(
      code,
      amount,
      redeem_tx(own, assets.add(next, event_policy, other, -1), burn),
    ),
  }
}

// ---------------------------------------- Composition: UpdateVouchers, then Buy

/// Tickets 1 and 2 are sold with two `DRINK` each. The organizer then runs
/// `UpdateVouchers` to `["MERCH", "FOOD", "FOOD"]`, 1 per ticket. The round
/// keeps going by ticket number with the new list (ticket 3 → index 2 →
/// `FOOD`, ticket 4 → index 3 mod 3 = 0 → `MERCH`); it does not restart at
/// index 0 (which would give ticket 3 a `MERCH`). The tickets already sold
/// keep their `DRINK` and can still redeem them.
test update_vouchers_mid_sale_then_buy() {
  let before = new_event(100, 1, [])
  let after = EventDatum {
    ..before,
    vouchers: ["MERCH", "FOOD", "FOOD"],
    vouchers_per_ticket: 1,
  }
  let update = event_rules.validate_event(
    before,
    UpdateVouchers { vouchers: ["MERCH", "FOOD", "FOOD"], amount: 1 },
    mock_ref(10),
    event_spend_tx(before, after),
  )
  let sale_1 = lot_fixtures.buy_tx(before, 1, 20, 0)
  let sale_3 = lot_fixtures.buy_tx(after, 1, 20, 2)
  let sale_4 = lot_fixtures.buy_tx(after, 1, 20, 3)
  let pair = fn(n) {
    assets.from_asset(event_policy, user_token_name(n), 1)
      |> assets.add(event_policy, reference_token_name(n), 1)
  }
  // Ticket 3 with the round restarted at index 0: one MERCH.
  let restarted = sale_3
    |> add_to_mint(food, -1)
    |> add_to_mint(merch, 1)
    |> add_to_ticket(food, -1)
    |> add_to_ticket(merch, 1)
  // Ticket 3 with the old round (two DRINK) against the new event.
  let old_round = sale_3
    |> add_to_mint(food, -1)
    |> add_to_mint(drink, 2)
    |> add_to_ticket(food, -1)
    |> add_to_ticket(drink, 2)
  // A ticket bought before the update redeems a DRINK afterwards, with the
  // updated event (no DRINK in its list any more) as reference.
  let redeem_after_tx = Transaction {
    ..redeem_tx(
      holding([(drink, 2)]),
      holding([(drink, 1)]),
      assets.from_asset(event_policy, drink, -1),
    ),
    reference_inputs: [
      base.event_ref_input(
        EventDatum {
          ..after,
          staff: [
            StaffMember {
              pkh: staff_a,
              payment: Percentage { bp: 0 },
              active: True,
            },
          ],
        },
      ),
    ],
  }
  let redeem_after = redeem("DRINK", 1, redeem_after_tx)
  and {
    update,
    run_buy(1, sale_1),
    sale_1.mint == assets.add(pair(1), event_policy, drink, 2),
    run_buy(3, sale_3),
    sale_3.mint == assets.add(pair(3), event_policy, food, 1),
    run_buy(4, sale_4),
    sale_4.mint == assets.add(pair(4), event_policy, merch, 1),
    !run_buy(3, restarted),
    !run_buy(3, old_round),
    redeem_after,
  }
}
