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

## L2.7 (#27) · testing diferido (#25)

Tests en `on-chain/lib/carrot/tests/tickets.ak` (46 nuevos). Los fixtures de
`carrot/tickets` son privados, así que el módulo copia los pocos builders que
necesita y toma el resto de `fixtures/base` y `fixtures/event`.

| Mutantes | Sobrevivientes | Equivalentes |
|---|---|---|
| 33 | 0 | 0 |

Corridos con `aiken check -m carrot/tickets -m carrot/tests/tickets`
(`-m tickets` no sirve: filtra por nombre de test, no por módulo).

- **Sin bugs.** `validate_withdraw` implementa la fila `Withdraw` de §7.4 tal
  cual. Spec: sin cambios.
- **Mutantes que solo matan los tests nuevos.** Con la cobertura reducida de
  #27, 10 de los 33 sobrevivían: `after(withdraw_from - 1)` y
  `!before(withdraw_from)` (`withdraw_from_one_ms_before_withdraw_from`),
  `status != OnSale` (`withdraw_before_the_date_event_distributing`),
  credencial de pago → dirección completa
  (`withdraw_222_back_with_another_stake_credential`), `> 0` → `>= 0`
  (`withdraw_with_another_output_at_the_tickets_script`), `!list.any` →
  `!list.all` (`withdraw_222_back_next_to_a_wallet_output`), buscar el
  `VOUCHER` en lugar del 222 (`withdraw_222_back_without_the_vouchers`),
  `own_ticket` sin chequeo de cantidad o con `<= 1`
  (`withdraw_input_without_the_222` y los de otro número u otra policy) y
  el dispatch `Withdraw -> True` (`spend_withdraw_without_signature_is_rejected`).
  El dispatch `Withdraw -> Unlist` ya lo mataba `spend_withdraw` en
  `validators/tickets.ak`.
- **EC-L2-13 por credencial de pago.** El 222 que vuelve a tickets con otro
  stake credential, con el mismo datum, sin los vouchers o al lado de otra
  salida a la wallet se rechaza (`withdraw_222_back_*`). Otra salida en
  tickets sin este 222 (ADA, vouchers, el 222 de otro número o de otra
  policy) no molesta (`withdraw_with_another_output_at_the_tickets_script`,
  `withdraw_with_a_222_of_another_policy_at_the_tickets_script`).
- **Bordes de fecha.** Validez desde `withdraw_from` pasa, desde
  `withdraw_from - 1` falla, una validez que cruza la fecha falla, y sin lower
  bound solo pasa con el evento `Cancelled`
  (`withdraw_without_lower_bound_*`). Un lower bound exclusivo en
  `withdraw_from - 1` cuenta como "desde `withdraw_from`". EC-L2-14: la fecha
  sale del datum, no del evento (`withdraw_date_from_the_datum_not_the_event`).
- **Sin ref de evento, falla con error, no con `False`.** Antes de la fecha,
  o con una validez que no alcanza para `after`, el `or` evalúa
  `utils.event_ref`, que hace `expect` y aborta. El resultado es el mismo
  (tx rechazada); los tests correspondientes son `fail`.
- **Autenticación del evento.** Un `Cancelled` de otra policy o con el
  `EVENT` de otra policy no cuenta; un `OnSale` falso de otra policy al lado
  del `Cancelled` real no molesta. Después de la fecha el evento no se lee
  (`withdraw_after_the_date_event_on_sale`, `..._distributing`).
- **Invariante 6.** `Withdraw` pasa con Settings pausado y sin Settings.
- **Composición.** `Withdraw` + `BurnTicket` + `BurnReference` en una sola tx
  pasa (`withdraw_burn_ticket_and_burn_reference_in_one_tx`); dos tickets en
  la misma tx, en salidas separadas o en una sola, también. Si uno vuelve a
  tickets, su `Withdraw` falla aunque el del otro pase.
- **Wrapper.** Los módulos de validadores no se pueden importar, así que el
  rechazo se prueba sobre `validate_tickets` con `Withdraw`
  (`spend_withdraw_without_signature_is_rejected`,
  `spend_withdraw_222_back_is_rejected`). Un test negativo dentro de
  `validators/tickets.ak` (lo único que agrega es `expect Some(datum)`) queda
  pendiente.
- **Pendiente:** Refund del escrow + `Withdraw` en la misma tx (L2.9).

## L2.8 (#28) · escrow `Release` (withdraw-zero)

Cobertura reducida (#25): sin property tests ni mutation testing.

- **Doble satisfacción entre `Release` y `BuyResale` de otro evento
  (corregido).** `Release` y `BuyResale` podían ir en la misma tx si el
  `BuyResale` era de un evento E (todavía antes de `resale_close`) y el
  `Release` de otro evento Q ya en `Distributing`. Cada script agrega solo sus
  propios requisitos por PKH, así que una misma salida podía cubrir la parte
  de un miembro (u organizador) en Q y el precio o la regalía que le
  corresponde en la reventa de E. Ejemplo: el vendedor es el único staff de Q
  al 100 %; con 2 escrows de 10 ADA, una salida de 20 ADA pagaba su parte y el
  precio de 11 ADA, y el vendedor cobraba 20 en lugar de 31. Lo mismo con la
  regalía si el organizador de E y de Q es el mismo. Dentro del mismo evento
  no se puede (`BuyResale` exige `before(event_date)` y `Distributing` llega
  después de `distribution_date ≥ event_date`), que es lo que analizó L2.5;
  el caso entre eventos distintos había quedado afuera. **Opción elegida (a):**
  el withdraw `Release` exige que todo input que no sea del escrow tenga
  credencial de pago `VerificationKey`, así ningún otro script corre sobre un
  spend de esa tx. Se chequea dentro del mismo fold que suma el batch. Se
  descartó la opción (b), pasar `escrow_script` como parámetro a `tickets`,
  porque cambia el blueprint de `tickets`. Spec §7.6 actualizado. Tests:
  `release_with_an_input_of_another_script` (falla),
  `release_with_a_wallet_input_for_fees` (pasa) y, como regresión en
  composición, `release_with_a_resale_of_another_event_is_rejected`, con
  `resale_next_to_a_release_passes_alone` para mostrar que es `Release` el que
  la frena. Consecuencia: un `Release` no se combina con el spend de ningún
  otro script en la misma tx.
- **ExUnits (D-13).** 40 inputs del escrow + 1 input de wallet del ejecutor
  + 10 de staff al 10 %, 40 spends + 1 withdraw sobre la misma tx
  (`release_budget_40_inputs_10_staff`): 13 495 521 mem / 5 687 640 725 cpu,
  contando la construcción del fixture. El fixture solo
  (`release_budget_fixture_only`) cuesta 3 807 100 / 1 159 108 959, así que el
  costo neto estimado es ≈ 9 688 421 mem / 4 528 531 766 cpu: 58,7 % de la
  memoria y 45,3 % del cpu del límite por tx de mainnet (16,5 M / 10 G;
  preprod tiene 17,5 M de memoria). Aun sin restar el fixture entra (81,8 % de
  la memoria). Por partes: el withdraw solo ≈ 4,05 M mem / 1,50 G cpu, cada
  spend ≈ 141 k mem / 76 M cpu (busca su input entre los 41). Medido con el
  chequeo de inputs de wallet. Son números de `aiken check`; el costo real en
  la cadena incluye decodificar el `ScriptContext`, así que conviene
  confirmarlo en devnet (L3/L2.11).
- **El datum del escrow tiene que ser inline.** El §7.6 decía "un
  `EscrowDatum`"; el código exige `InlineDatum` (lo que crea `lot.Buy`). Spec
  actualizado. También se aclaró que `ins` cuenta cualquier credencial de
  stake, que `withdraw` con `Refund` falla y que un UTxO sin datum no se puede
  gastar.

## L2.9 (#30) · escrow `Refund` (el reembolso sigue a la entrada, D-2)

Cobertura reducida (ver #25): 8 tests de la regla, el del wrapper y dos de
composición. Sin cambios de spec: el §7.6 ya describía lo implementado.

- **Doble satisfacción: no hay ataque.** `Refund` no restringe salidas, así
  que no hay un pago que otro script pueda contar dos veces; el que arma la tx
  es el dueño del 222 y decide a dónde va su plata.
  - *Dos escrows con un solo 222:* cada spend busca
    `event_policy.222(number)` de **su** datum, así que un 222 solo sirve para
    escrows de ese mismo número y evento. El legítimo es único (la entrada `n`
    se vende una sola vez). Cualquiera puede mandar al escrow un UTxO con un
    `EscrowDatum` falso del mismo número, pero lo paga él: el dueño del 222 lo
    cobraría como una donación. No le quita nada a nadie.
  - *El mismo 222 para `Refund` y otra cosa en la misma tx:* el input con el
    222 lo tiene que gastar su script (`tickets.Withdraw`/`Unlist`/`List`
    firmados por el dueño, `Redeem` firmado por dueño y staff) o la wallet
    dueña. `Release` no puede ir en la misma tx: exige el evento
    `Distributing` y `Refund` lo exige `Cancelled` (hay un solo NFT `EVENT`).
  - *El 222 dentro del propio escrow:* rechazado
    (`refund_222_only_in_the_escrow_itself`). Si no, alguien podría dejar
    un 222 junto al pago y el escrow se reembolsaría sin la entrada.
- **Ambigüedad de diseño (no resuelta, para decidir): `BuyResale` con el
  evento cancelado.** `tickets.BuyResale` no lee el estado del evento: solo
  pide `before(resale_close)`. Si el evento se cancela antes de `event_date` y
  una entrada sigue publicada, cualquiera puede comprarla al precio publicado y
  cobrar el reembolso (el precio original, D-2), incluso en la misma tx con la
  plata del escrow. Si el precio publicado es menor que el reembolso, un bot
  se queda con la diferencia y el vendedor la pierde. No es un bug de `Refund`
  (cumple D-2), pero conviene decidir en L2.10. Opciones: (a) `BuyResale`
  exige `event_ref(E).status = OnSale` (agrega el evento como referencia
  obligatoria y cambia el §7.4); (b) dejarlo on-chain y que L3/L4 hagan
  `Unlist` o avisen al cancelar; (c) aceptarlo como riesgo documentado.
- **EC-L2-16 sigue vigente.** Quemar la entrada sin reclamar pierde el
  reembolso on-chain; el test todo-en-uno
  (`refund_withdraw_and_burn_in_one_tx`) muestra que `Refund` + `Withdraw` +
  `BurnReference` + `BurnTicket` en una sola tx pasa, que es el flujo que L3
  tiene que ofrecer.
