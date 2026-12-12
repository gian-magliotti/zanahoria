# Hallazgos del testing: L2 (entradas, vouchers, reventa y escrow)

Este archivo registra lo que fue encontrando el testing de L2: mutation
testing, tests de ataque y revisiones del spec. Para cada hallazgo anota qué se
encontró, cómo se detectó, qué se hizo (test de regresión, cambio de código o
de spec) y qué test lo cubre.

## Método

- **Red → Green**: primero los tests del plan (`docs/plan/L2-onchain-entradas-escrow.md`),
  confirmando que fallan contra el stub; después la implementación.
- **Un positivo y un negativo por regla** de `spec/carrot.md` (§7.0, §7.1,
  §7.4–§7.6), con los bordes (`=` vs `<`, cotas exclusivas del rango de
  validez, cantidades 0).
- **Property tests** con `aiken/fuzz` para la aritmética (precios, fees,
  vouchers): el caso exacto pasa y cualquier desvío de 1 falla.
- **Composición** (`on-chain/lib/carrot/tests/composition.ak`): todos los
  scripts que corre una misma `Transaction`, incluidos los ataques de doble
  satisfacción.
- **Vectores CBOR** en `spec/vectors/`, afirmados en Aiken.
- **Mutation testing manual**: cada condición del validador se rompe a mano,
  una por vez, con un script que reescribe el archivo, corre `aiken check` y lo
  restaura. Un mutante que sobrevive se mata con un test nuevo, o se documenta
  como equivalente.

## L2.4 (#20) · tickets `List`/`Unlist`

| Mutantes | Sobrevivientes (1.ª pasada) | Sobrevivientes (final) |
|---|---|---|
| 29 | 1 | 0 |

- **Continuación sin datum inline.** En la primera pasada sobrevivió el
  mutante "no se exige datum inline en la continuación": re-listar al mismo
  precio con un datum hash, o sin datum, pasaba porque el datum esperado era
  igual al gastado. Se mató con `continuation_relist_same_price_without_datum`
  y `continuation_relist_same_price_with_datum_hash`.
- **Precisiones del spec §7.4.** El input tiene que tener *exactamente un* 222
  (antes decía "holds"). "Mismo valor" quedó definido como el mismo valor
  no-ADA, con un lovelace que solo puede subir.

## L2.5 (#21) · tickets `BuyResale`

| Mutantes | Sobrevivientes |
|---|---|
| 28 | 0 |

- **Doble satisfacción entre validadores.** Se analizó una sola salida a
  `platform_pkh` que pagara a la vez la fee de `lot.Buy` y la de `BuyResale`.
  Ya estaba bloqueada, porque `lot.Buy` rechaza los inputs en `tickets_script`
  (issue #1). Quedó como test: `buy_resale_with_a_primary_sale_is_rejected`.
- **El análogo con el organizador no es posible.** `Release` exige
  `Distributing`, que llega después de `distribution_date ≥ resale_close`.
- **Consecuencia de X-9.** `BuyResale` no puede combinarse con ningún otro
  input de tickets en la misma tx (por ejemplo, el `Unlist` de otra entrada).
  Lo documenta `buy_resale_with_unlist_of_another_ticket_is_rejected`.
- **Pendiente:** no hay vectores de `resale_fees` en
  `spec/vectors/formulas.json`.

## L2.6 · tickets `Redeem` (canje de vouchers)

| Mutantes | Sobrevivientes | Equivalentes |
|---|---|---|
| 35 | 1 | 1 (`amount > 0` → `amount >= 0`) |

- **Mutante equivalente `amount >= 0`.** Con `amount = 0`, el chequeo de mint
  exige `assets.tokens(mint, E) == [Pair(VOUCHER, 0)]`. Ningún `Value` del
  ledger tiene entradas en 0 (`assets.add` las limpia), así que la mint nunca
  coincide: el caso es inalcanzable. Se mantiene `amount > 0` porque lo pide
  el spec y protege si el chequeo de mint cambia. `redeem_amount_zero` y
  `prop_redeem_non_positive_amount` cubren el comportamiento observable.
- **`amount < 0`: solo lo detiene `amount > 0`.** Una tx coherente con un
  `amount` negativo mintea `+|amount|` vouchers, y la continuación tiene más.
  La mint y la continuación cuadran, así que dentro de `tickets` solo la
  regla `amount > 0` la frena (en la tx real también la frena `RedeemVoucher`,
  que rechaza cantidades positivas). Tests: `redeem_amount_negative` y
  `prop_redeem_non_positive_amount`.
- **EC-L2-12, doble satisfacción en la quema agregada.** Si se canjean dos
  entradas con una sola quema de 2, cada spend por separado vería
  `{VOUCHER: -2}` y su continuación vacía, y los otros 2 vouchers irían a una
  wallet. La regla de un solo input en tickets (`single_ticket_input`,
  reutilizada de L2.5) lo bloquea. Tests: `redeem_two_tickets_one_burn`, y en
  composición `redeem_two_tickets_one_aggregated_burn_is_rejected` y
  `redeem_two_tickets_both_burnt_is_rejected`. Igual que en X-9, `Redeem` no
  se combina con otro input de tickets
  (`redeem_with_unlist_of_another_ticket_is_rejected`).
- **EC-L2-11, autocanje.** Un staff no puede canjear su propia entrada solo
  (`redeem_staff_is_the_owner`, `redeem_staff_own_ticket_is_rejected`), ni con
  un miembro ausente (`redeem_staff_owner_with_an_absent_member`). Sí puede
  hacerlo con otro miembro activo, como permite D-7
  (`redeem_staff_owner_with_another_member`).
- **EC-L2-10, entrada publicada.** `redeem_listed`, `redeem_listed_free` y
  `redeem_listed_ticket_is_rejected`.
- **EC-L2-14, el plazo sale del evento, no del datum.** El mutante que usa
  `datum.withdraw_from` en lugar de `ev.distribution_date` muere con
  `redeem_deadline_from_the_event_not_the_datum` y
  `redeem_ignores_the_datum_dates`.
- **Ref de evento falso.** Un datum `OnSale` sin `E.EVENT`, un evento de otra
  policy o un evento falso `OnSale` al lado del real cancelado:
  `redeem_event_ref_without_the_nft`, `redeem_event_ref_of_another_policy`,
  `redeem_fake_event_next_to_the_cancelled_one` y, en composición,
  `redeem_fake_event_without_the_nft_is_rejected`,
  `redeem_event_of_another_policy_is_ignored` y
  `redeem_only_an_event_of_another_policy_is_rejected`. `utils.event_ref`
  autentica solo por el NFT (no mira la dirección), como dice §7.0.
- **Invariante 6.** `Redeem` no lee Settings: `redeem_paused`.
- **Spec:** sin cambios. El código implementa la fila `Redeem{amount}` de §7.4
  tal cual.
