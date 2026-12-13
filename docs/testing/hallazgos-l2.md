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
- **Vectores de `resale_fees`** en `spec/vectors/formulas.json`, verificados
  en Aiken y TypeScript en el trabajo diferido de #25.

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

## L2.8 (#28) · testing diferido (#25)

Tests en `on-chain/lib/carrot/tests/escrow.ak` (39 unitarios y 2 property
tests). Los fixtures públicos de `fixtures/escrow`, `fixtures/base` y
`fixtures/event` alcanzan; los pocos builders locales (`payouts`,
`release_with_third_escrow`, `staked`, `escrow_with_amount`) están en el mismo
archivo. `aiken check`: 2894 → 3133 checks (main con L2.9).

| Mutantes | Sobrevivientes | Equivalentes |
|---|---|---|
| 48 | 0 | 0 |

Por función: `release_shares` 13, spend 4, withdraw 4, `validate_release` 8,
`escrow_batch_total` 13, publish 6. Corridos con
`aiken check -m carrot/escrow -m carrot/tests/escrow -m carrot/tests/composition`
más los tests del wrapper (`-m "escrow.{withdraw_refund}"`, etc.: el módulo
`validators/escrow` no se puede filtrar por nombre de módulo). Corridos antes y
después del rebase sobre L2.9 (#30), con el mismo resultado.

- **Sin bugs.** `release_shares`, `validate_release` y los handlers implementan
  §7.6 y §8 tal cual. Spec: sin cambios.
- **Mutantes que solo matan los tests nuevos (15 de 48).** Con la cobertura de
  #28 sobrevivían:
  - `foldr` → `foldl` (shares en orden inverso): `release_shares_keep_the_staff_order`
    y el property. No es equivalente para el off-chain, que replica el orden.
  - spend con `Script(escrow_script)` fijo en lugar del hash propio, y
    withdraw con el hash fijo o aceptando una credencial de clave:
    `spend_release_at_another_script_*`, `release_at_another_script_with_its_credential`,
    `release_with_a_key_credential`.
  - `event_ref` con `event_policy` fijo y la policy del batch fija:
    `release_of_another_event`, `release_of_another_event_ignores_the_test_event`.
  - Sin inputs del escrow tratado como total 0 (en vez de fallar):
    `release_without_escrow_inputs`, `release_with_no_inputs`.
  - `ins` por dirección completa (sin stake) en vez de credencial de pago:
    `release_escrow_input_with_a_stake_credential_*`.
  - D-8, total tomado del `amount` del datum: `release_total_is_the_lovelace_*`.
  - Datum inline o hash aceptado: `release_escrow_input_without_datum`,
    `release_escrow_input_with_a_datum_hash`.
  - Opción a reducida a "rechazar inputs con datum":
    `release_with_a_script_input_without_datum`,
    `release_with_a_wallet_input_with_an_inline_datum`.
  - publish aceptando la baja, registro + delegación, delegación a pool o
    registro de DRep: `publish_rejects_*`.
- **Negativos que fallaban por la razón equivocada.** La primera versión de
  los tests de datum (sin datum, hash, datum ajeno) agregaba un tercer input
  del escrow pero pagaba solo 2: el mutante que acepta un datum no inline
  igual daba `False` por pagos cortos, y un test `fail` lo cuenta como pasado.
  Ahora pagan los 3 inputs (`release_with_third_escrow`) y
  `release_with_a_valid_third_escrow` muestra que con un datum válido pasa.
- **Σ bp = 10 000 y staff de 0 %.** El organizador recibe 0 (o solo el resto
  del redondeo) y no necesita salida; el miembro al 0 % aparece en `shares`
  con 0 y tampoco necesita salida, sin bajar el requisito de nadie
  (`release_full_staff_*`, `release_member_at_zero_percent*`).
- **40 inputs.** `release_40_inputs_functional` corre los 40 spends y el
  withdraw con 10 miembros al 5 % y el input de wallet del ejecutor;
  `release_40_inputs_one_member_short` falla con 1 lovelace menos al último.
- **Opción a (inputs de otros scripts).** Fallan: un input de tickets con el
  222, uno de lot primero en la lista, otro script con la credencial de stake
  del escrow, otro script sin datum y un "lookalike" (solo ADA y
  `EscrowDatum` del mismo evento, en otra dirección de script). Pasan: inputs
  de wallet con stake de script o con datum inline. Decide la credencial de
  pago, nunca el stake ni el datum.
- **Publish.** Solo `RegisterCredential`. Se rechazan la baja,
  `RegisterAndDelegateCredential` (es una delegación, EC-L2-21), la
  delegación a pool, a DRep y ambas, los certificados de DRep, de pool y del
  comité. Nota: `accept_registration` acepta el registro de cualquier
  credencial; el ledger solo corre `publish` del escrow para certificados
  cuya credencial es el script, así que no es un problema.
- **Property tests.** `prop_release_shares_conserve_the_total`: para staff de
  0 a 10 miembros (0 a 1000 bp cada uno, así Σ bp ≤ 10 000) con `active`
  aleatorio y totales hasta 10¹⁴, `Σ shares + organizer_share == total`,
  `share ≥ 0`, `organizer_share ≥ 0`, una share por miembro activo y cada una
  igual a `total × bp / BP`. `prop_release_exact_payouts`: 1 a 4 inputs de
  lovelace aleatorio; los pagos exactos pasan y 1 lovelace menos al
  organizador falla (si le toca algo).

## L2.10 (#31) · Endurecimiento

Cobertura reducida (ver #25): sin property tests ni mutation testing. Los
tests nuevos se confirmaron en rojo comentando la condición que cubren.

### `BuyResale` exige el evento `OnSale` (corregido, opción (a) de L2.9)

- **Fix.** `validate_buy_resale` lee `utils.event_ref(tx, E)` y exige
  `status == OnSale`. Ya no se puede comprar una entrada publicada de un
  evento cancelado por menos del reembolso y cobrarlo en la misma tx. Spec
  §7.4 (fila `BuyResale`), §9 (la tx de reventa referencia el evento) y el
  invariante 7 actualizados.
- **Además, `before(ev.event_date)` (EC-L2-14, corregido).** Al revisar los
  datums re-depositados apareció un hueco: después de `Withdraw` (pasado
  `withdraw_from`) el evento puede seguir `OnSale` si nadie corrió
  `Distribute`. El dueño podía re-depositar el 222 en `tickets` con un datum
  falso (`resale_close` lejano, `original_price` y `resale_fee` en 0) y
  venderlo sin regalía ni fee de plataforma. Con el plazo leído del evento
  (autenticado), no del datum, un 222 re-depositado nunca se puede revender:
  o pasó `event_date ≤ distribution_date`, o el evento está cancelado. Es
  local (sin cambio de parámetros ni de blueprint) y para una entrada
  legítima no cambia nada (`resale_close = event_date`). Se mantiene también
  el chequeo contra `d.resale_close`.
- **Efecto lateral cerrado.** Antes, el dueño podía cobrar el `Refund`
  dejando la entrada en `tickets` (el input del ticket con `List`/`Unlist`
  cuenta como "otro input con el 222") y después vender esa entrada ya
  reembolsada. Ahora `BuyResale` con el evento cancelado falla.
- **Tests.** En `carrot/tickets`: `buy_resale_event_on_sale`,
  `buy_resale_event_cancelled`, `buy_resale_event_distributing`,
  `buy_resale_without_event_ref` (fail), `buy_resale_event_ref_without_the_nft`
  (fail), `buy_resale_fake_event_next_to_the_cancelled_one`,
  `buy_resale_redeposited_datum_after_the_event` y
  `buy_resale_upper_bound_at_the_event_date`. Regresión en composición:
  `buy_resale_and_refund_with_the_event_cancelled_is_rejected` (el `Refund`
  pasa solo; `BuyResale` lo frena). Los fixtures de reventa
  (`resale_tx_paying`, `resale_tx` de composición y `spend_buy_resale` del
  wrapper) agregan el evento `OnSale`; `without_settings`/`paused_settings`
  ahora solo sacan el UTxO de Settings.
- **Off-chain.** `buildBuyResaleParts` recibe `event` y `eventUtxo`, agrega
  el evento como reference input, rechaza un evento que no esté `OnSale`, de
  otra policy o con `eventDate` vencido, y acota la validez a
  `eventDate - 1 s`. `buildBuyResaleTx` busca el UTxO del evento. Tests en
  `resale.test.ts`. **Pendiente para L3:** el cliente mock (`mock.ts`,
  `buyResale`) no chequea el estado del evento.
- **Costo.** `tickets` pasa de 5 305 a 5 369 bytes (+64). `buy_resale_happy`
  1 052 309 mem / 347 729 002 cpu.

### Invariantes (`on-chain/lib/carrot/tests/invariants.ak`, 33 tests)

| Inv. | Tests |
|---|---|
| 3 · toda entrada está pagada | `lot.Buy` + `MintTicket` pasan; escrow 1 lovelace corto, escrow de otro número, fee de plataforma 1 lovelace corta y `MintTicket` sin lot fallan |
| 4 · salidas del escrow | `Release` solo con `Distributing` (con `OnSale`/`Cancelled` aborta; una parte corta falla); `Refund` solo con `Cancelled` y con el 222 de ese número |
| 6 · pausa/cierre | `Unlist`, `Withdraw`, `Redeem`, `Release`, `Refund`, `BurnTicket` y `BurnReference` pasan en txs sin el ref de Settings (y el test lo afirma) |
| 7 · custodia | `Withdraw` temprano o firmado por otro falla; `Unlist` no saca el 222; `List` no cambia el dueño; `BuyResale` pagado pasa, corto o después de `resale_close` falla |
| 8 · metadata inmutable | El 100 no se mueve sin quemar, no se quema sin el 222 (ni por `ticket_reference` ni por `E`), ni con el par de otro número; con el 222 pasa |
| 10 · sin valor varado | `Withdraw` + `BurnTicket` + `BurnReference` en una tx (después de `withdraw_from` y con el evento cancelado); `CloseLot` de dos lots |

### Revisión de seguridad (checklist)

| Punto | Resultado |
|---|---|
| Doble satisfacción dentro del script | `tickets`: X-9 (un input en tickets) en `BuyResale` y `Redeem`. `escrow`: cada `Refund` busca el 222 de su propio número; `Release` corre una vez (withdraw-zero). `ticket_reference`: cada spend exige la quema de su propio par. Sin hallazgos. |
| Doble satisfacción entre validadores | `BuyResale` + `lot.Buy` (issue #1) y `Release` + cualquier script (L2.8) ya bloqueados. `BuyResale` + `Refund`: era el hallazgo de L2.9, corregido. `Refund`, `CloseLot`, `event.*` y Settings no exigen pagos, así que no hay salida que contar dos veces. Sin hallazgos nuevos. |
| Valores sin acotar | Continuaciones de `tickets` con el valor no-ADA exacto y el mismo `reference_script`; el lovelace puede subir (es del dueño y vuelve con `Withdraw`). Salidas de `lot.Buy` con valor no-ADA exacto y sin script de referencia. **Excepción conocida (D-9):** el datum del 100 solo se valida como `Cip68Datum`, sin tope de tamaño; ver "decisiones sin resolver". |
| `expect` sobre datos del atacante (DoS a terceros) | Todos los `expect` miran inputs, referencias o salidas que elige quien arma la tx. Basura en la dirección del escrow (con tokens o sin datum) solo hace fallar el `Release` que la incluya; L3 la descarta (EC-L2-17) y queda varada a costa de quien la mandó. Sin hallazgos. |
| Datums re-depositados (EC-L2-14) | `Redeem` ya usaba el evento. `BuyResale` ahora usa `ev.status` y `ev.event_date`: un 222 re-depositado no se puede revender (corregido arriba). `List`/`Unlist`/`Withdraw` sobre un datum falso solo afectan al propio dueño. |

### Decisiones de diseño sin resolver

- **Tamaño del datum del 100 (D-9).** Quien compra arma el `Cip68Datum` del
  100; el validador no acota su tamaño. Un comprador puede inflarlo (paga él
  el min-ADA), y quien queme la entrada más tarde (por ejemplo, después de
  una reventa) paga la fee de ese input grande. Opciones: (a) aceptarlo
  (D-9: la autenticidad no sale de la metadata); (b) acotar el tamaño
  serializado en `lot.Buy` (cambia `lot`, fuera de este paso); (c) fijar el
  datum on-chain a partir del evento.
- **`List` con el evento cancelado.** Sigue permitido (no lee el evento).
  Ya no tiene efecto, porque `BuyResale` falla; L3/L4 deberían ocultarlo.

## L2.12 (#35) · Vouchers por tipo, con reparto en ronda

Parte L1 (#1) y parte L2 (#2) en un solo PR. Cobertura reducida (ver #25):
una sola property nueva (la equivalencia de la ronda) y sin mutation testing
sistemático. Los tests nuevos se confirmaron en rojo rompiendo a mano cada
condición nueva, una por vez: los 15 mutantes murieron (tenencia en
`Redeem`, `is_voucher_name` en las tres ramas de `E`, cada condición de
`valid_vouchers`, el inicio y el resto de la ronda, el largo del código y la
lista en el datum de `UpdateVouchers`).

### Diseño

- **La ronda se calcula por código, no por voucher.** La regla de #1
  enumera `vouchers_per_ticket` índices. `utils.ticket_vouchers` cuenta
  cuántas veces cae cada posición de la lista en la ventana:
  `full = k / len` vueltas completas, más 1 para las `rest = k mod len`
  posiciones que siguen a `s = (n−1)·k mod len`. El costo depende de
  `len ≤ 10` y no de `k`. La property
  `lot.prop_round_matches_the_enumeration` compara contra la enumeración
  literal de la regla (`fixtures/lot.round_vouchers`, que también arma las
  txs de los tests).
- **`MintTicket` ya no fija los vouchers.** Acepta el par 100/222 más cero o
  más nombres de voucher con cantidad `≥ 1`. Sigue exigiendo exactamente un
  input con `E.LOT`, así que siempre corre `lot.Buy`, que compara el mint
  completo de `E` con `{222, 100} ∪ ticket_vouchers(ev, n)`. Sin `LOT` no se
  puede mintear ningún voucher, y `CloseLot` quema `LOT`, que `MintTicket`
  rechaza. El test `buy_round_minting_an_extra_type_fails` muestra que
  `MintTicket` solo acepta un tipo de más y `lot.Buy` lo frena.
- **`is_voucher_name`.** `"VOUCHER_"` + un código de 1 a 16 bytes (cualquier
  contenido). Empieza con `V` (0x56), así que nunca coincide con `EVENT`,
  `LOT` ni con un nombre 222/100 (0x00…), y ordena después de ellos, que es
  lo que necesita el patrón posicional de `MintTicket`
  (`cip68.prop_voucher_names_sort_after_the_pair`). El `"VOUCHER"` anterior
  ya no es un voucher.
- **`Redeem{code, amount}` comprueba la tenencia explícitamente.** Además
  del mint exacto `{voucher_token_name(code): −amount}` y de la
  continuación sin ese tipo, exige
  `quantity_of(input, voucher) ≥ amount`. Con valores del ledger esa
  condición ya se deduce de la continuación (no hay cantidades negativas),
  pero así la regla no depende de eso. Los tests
  `redeem_a_type_the_ticket_does_not_have_fails` y
  `redeem_more_of_a_type_than_held_fails` arman una continuación con
  cantidad negativa para que solo la frene este chequeo.
- **`UpdateVouchers` aplica solo a las ventas futuras.** Las entradas
  vendidas conservan sus tokens. La ronda sigue por número de entrada con la
  lista nueva: no vuelve a empezar desde el índice 0. Es lo que dice la regla
  de #1, que indexa por `n`.
- **Validación compartida.** `utils.valid_vouchers` la usan `CreateEvent` y
  `UpdateVouchers`: como mucho 10 códigos (los repetidos cuentan), cada uno
  de 1 a 16 bytes, y la lista vacía si y solo si `vouchers_per_ticket == 0`.

### Costo

ExUnits del validador `lot.Buy` solo, medidos como la diferencia entre armar
la tx y armarla y validarla:

| Caso | mem | cpu |
|---|---|---|
| main, `VOUCHER: 2` | 913 644 | 323 762 387 |
| `["DRINK"]`, 2 por entrada | 949 590 | 333 998 989 |
| 10 códigos, 1 por entrada | 1 069 013 | 369 185 599 |
| 10 códigos, 10 por entrada (10 tipos) | 1 260 803 | 431 490 034 |
| 10 códigos, 1 000 000 por entrada | 1 260 803 | 431 490 034 |
| 10 códigos de 16 bytes, 10 por entrada | 1 260 813 | 432 038 685 |

El peor caso usa alrededor del 9 % de la memoria máxima de una tx (14 M).
`redeem_happy` pasa de 736 834 a 774 624 de mem. Tamaños: `lot` 4 832 →
5 041 bytes, `event` 2 288 → 2 543, `event_policy` 3 874 → 4 039,
`tickets` 5 369 → 5 427 y `escrow` 2 490 → 2 536 (`escrow` decodifica
`EventDatum` a través de `event_ref`).

### Decisiones de diseño sin resolver

- **Tope de `vouchers_per_ticket`.** El spec no tiene tope y el costo no lo
  necesita. Hay un único límite real: una cantidad de mint mayor que
  2⁶³ − 1 no entra en el ledger. Con ese valor, el propio organizador deja
  su evento sin poder vender, y lo puede corregir con `UpdateVouchers`. No
  afecta a terceros. Opciones: (a) dejarlo así; (b) un tope razonable en
  `valid_vouchers`, por ejemplo `≤ 100`, que acota el min-ADA de la salida
  de la entrada y evita errores de carga.
- **Código por defecto off-chain.** `CreateEventInput.vouchers` es opcional
  y, si falta con `vouchersPerTicket > 0`, el off-chain usa `["GENERAL"]`
  (`DEFAULT_VOUCHER_CODE`). Queda hasta que L3/L4 permitan elegir los
  códigos.

## L2.11 (#42) · Corrida E2E en preprod (M2 y M3)

Verificación completa de M2 y M3 sobre la red real de preprod con los
validadores de L2.12 (`off-chain/carrot.deployment.json`). Los 13 criterios
pasaron y los 6 UTxOs con scripts de referencia en la wallet de deploy
permanecieron intactos al finalizar. Detalle de transacciones y ExUnits reales
en [`docs/deploy/preprod.md`](../deploy/preprod.md).

- **Firma de `Withdraw`.** El runner reutilizaba un estado de intentos previos
  y enviaba el retiro con una wallet distinta al dueño guardado en el datum.
  Koios devolvía `MissingVKeyWitnessesUTXOW` con la credencial del comprador de
  reventa. El runner elige la wallet a partir del datum actual de la entrada y
  verifica los firmantes requeridos por el plan antes de enviar. Las pruebas
  Aiken `withdraw_without_signatures` y
  `spend_withdraw_without_signature_is_rejected` cubren el requisito on-chain.
- **Mínimo de `List`.** El campo `listed = Some(price)` amplía el datum. El
  caso observado llevaba 1 706 760 lovelace y requería 1 732 620. El builder
  calcula el mínimo de la continuación y conserva cualquier saldo por encima de
  él (`off-chain/src/carrot/tx/resale.test.ts` verifica el incremento).
- **Continuación del evento.** `MarkAbsent`, `Cancel` y `Distribute` deben
  conservar el script de referencia del UTxO de evento. #36 incorporó la
  preservación en el builder; la regresión en
  `off-chain/src/carrot/tx/eventAdmin.test.ts` cubre `MarkAbsent` sin pasar
  código explícito.
- **Reloj de Koios.** La validez usa el tiempo del último bloque. Para Koios,
  `chainTime` consulta `/tip` y lee `block_time`;
  `off-chain/src/settings.test.ts` cubre ese formato y el de Blockfrost/Yaci.
- **`CloseLot` y `Release` en red real.** Cerrar 20 lotes juntos consumió
  14 791 862 unidades de memoria y 4 641 247 853 pasos; el SDK limita las
  tandas a 16 lotes (`B.closeLots.batch1`: 10 226 734 mem = 58,4 % del límite,
  3 202 062 139 pasos = 32,0 %). `B.release.batch1` con 40 escrows + 1 withdraw
  consumió 7 319 736 mem (41,8 %) y 3 571 979 793 pasos (35,7 %), confirmando
  en cadena real que `DEFAULT_RELEASE_MAX_INPUTS = 40` mantiene amplio margen.

## L2.11 · Retiro por fecha en preprod y spec sincronizado (#2)

- **Retiro por fecha y quema, con vouchers.** Se retiró y quemó la entrada #1
  del Evento A. Tenía un `VOUCHER_DRINK` restante y había pasado por una
  reventa. Hashes y ExUnits en
  [`docs/deploy/preprod.md`](../deploy/preprod.md#m2-y-m3-resultados-por-criterio).
  Sin bugs.
- **Brecha on-chain: `BuyResale` no valida el largo de `buyer`.** `lot.Buy`
  exige `is_pkh(buyer)`, y el comentario de `utils.is_pkh` dice que cada
  clave guardada por un validador se chequea con esa función. `BuyResale`
  guarda `buyer` como nuevo `owner` sin chequearlo. Con una clave que no mide
  28 bytes, nadie puede firmar `Unlist`, `Redeem` ni `Withdraw`, y la entrada
  queda bloqueada para siempre. Solo pierde quien paga. **No se tocó el
  validador**, porque cambiaría el hash de `tickets` y obligaría a
  redeployar: queda reportado en #2 y como EC-L2-24. Mitigación off-chain:
  `buildBuyResaleParts` rechaza una clave que no sean 56 caracteres hex en
  minúscula (`resale.test.ts`, "buyResale rejects a buyer key that is not
  28 bytes").
- **Spec.** Se revisaron §5, §7.1, §7.4, §7.5, §7.6, §8, §9 y §10 contra el
  código. Los tipos, las ramas y las fórmulas coinciden. Se corrigió la
  redacción del §7.5 y de las filas del §9 (Release, Buy resale, Redeem,
  Withdraw y Burn ticket), y se anotó la brecha de arriba en §7.4.

## #25 · Cobertura diferida de L2.9, L2.10 y L2.12

Se aplicó un mutante por vez en copias descartables de `on-chain/`. Se
ejecutaron las suites filtradas con `aiken check -m carrot/<módulo> -m
carrot/tests/<módulo>` y se restauró el archivo original entre ejecuciones.
Para los invariantes se usó el filtro `carrot/tests/invariants`.

| Alcance | Mutantes | Detectados | Equivalentes |
|---|---:|---:|---:|
| L2.9 · Refund y su wrapper | 18 | 18 | 0 |
| L2.10 · BuyResale | 14 | 14 | 0 |
| L2.10 · Invariantes | 30 | 30 | 0 |
| L2.12 · vouchers, Buy, mint, Redeem y UpdateVouchers | 67 | 63 | 4 |
| **Total** | **129** | **125** | **4** |

- **Fechas de reventa independientes.** Las pruebas que usaban la misma fecha
  en el evento y en el datum no distinguían la ausencia de una de las dos
  cotas. `inv7_resale_bounded_by_the_datum_resale_close` y
  `inv7_resale_bounded_by_the_event_date` hicieron fallar ambos mutantes.
- **Quema del par CIP-68.** `inv8_burn_222_only_and_move_the_100_is_rejected`
  distingue la ausencia del chequeo de quema del 100. El mutante sobrevivió
  a la primera pasada sobre la suite de invariantes.
- **Refund del escrow del mismo número.** Se documenta con
  `refund_forged_escrow_of_the_same_number_is_a_donation` que el tenedor del
  222 puede cobrar un escrow adicional financiado para esa entrada.
- **L2.12.** Cuatro mutantes equivalentes dejan pasar el cero en un chequeo
  aislado. `MintTicket` con `q >= 0`, `RedeemVoucher` y `BurnTicket` con
  `q <= 0` conservan el comportamiento porque el ledger omite entradas de
  mint con cantidad cero. `Redeem` con `amount >= 0` sigue exigiendo un
  mint exacto con una entrada de cantidad cero, que no existe en el ledger.

## Fix · Staff buscado por un email sin verificar (L4, EC-L4-20)

- **Hallazgo.** El login social (UTXOS) manda el email desde el navegador y el
  backend lo guardaba como propio de la wallet, sin verificarlo. UTXOS no da
  un token firmado (ni ID token de Google) que el backend pueda chequear. Un
  atacante podía entrar primero con el email de un empleado: el organizador lo
  buscaba con `POST /users/lookup`, recibía la wallet del atacante y la ponía
  como staff (cobro en `Release` y co-firma de canjes). Además, el dueño real
  recibía 409 al entrar.
- **Fix.** Columna `users.email_verified` (migración `0007`). El email del
  login social queda sin verificar: no es único, no bloquea a nadie y el lookup
  lo ignora. La UI del organizador muestra la wallet encontrada y pide
  confirmarla; el camino normal es el link de invitación. Tests en
  `backend/test/people.e2e.test.ts`, `auth.e2e.test.ts`, `db.test.ts` y
  `web/test/staff-editor.test.tsx`.
