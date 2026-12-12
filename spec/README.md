# Protocol specification

This folder holds the **specification** of zanahoria: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature (e.g. `giftcard.md`). Add new ones next
  to it and list them below.
- Each document describes **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, mint), and the **invariants** the protocol must keep.
- Keep the spec in step with the code: a pull request that changes a validator
  updates its spec in the same change.
- Formal, machine-checked specifications belong to the formal-methods
  component, not here. This folder is the human-readable source of intent.

## Documents

- [`carrot.md`](carrot.md): the Carrot protocol (event ticketing + staff
  revenue split). It is the interface contract between the on-chain and
  off-chain work lines (see [`docs/plan/`](../docs/plan/README.md)).
- [`vectors/`](vectors/): sample values and their CBOR encoding, asserted by
  both the Aiken tests and the off-chain encoders. One file per topic:
  - `event.json`, `lot.json`, `platform-settings.json`, `mint-actions.json`
    (L1, asserted in `on-chain/lib/carrot/types.ak`);
  - `token-names.json`, `ticket-reference.json`, `tickets.json` and the escrow
    file (L2);
  - `formulas.json`: the §8 formulas (`platform_fee`, `lot_ranges` and
    `max_price`, from L1, asserted next to each formula).

  Every file is `{ "description", "vectors": [...] }`. A data vector is
  `{ "name", "type", "value", "cbor" }`: `type` names the §5 type, `cbor` is
  the Plutus Data CBOR hex, and `value` uses the §5 field names (snake_case).
  In `value`, records are JSON objects; sum types are objects with a
  `"constructor"` key plus their fields; `Bool` is `true`/`false`; `Option` is
  `null` or the inner value; byte strings are lowercase hex (`""` when empty);
  integers are JSON numbers. A formula vector is
  `{ "name", "formula", "value", "expected" }`: `value` holds the inputs with
  the spec names and `expected` the result (`/` is floor division).
- [`giftcard.md`](giftcard.md): the gift-card example protocol shipped with the
  generated project. It is removed together with the gift-card code in Phase 0.
