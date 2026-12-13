# L2: On-chain · entradas CIP-68, vouchers, reventa y escrow

**Rama:** `feat/l2-onchain-tickets-escrow` · **Componente:** `on-chain/` (Aiken) · **Spec:** [`spec/carrot.md`](../../spec/carrot.md) §4, §5, §7.1 (ramas de entradas), §7.4–§7.6, §8 · **Plan general:** [README](README.md)

## Alcance

| Produce | Para |
|---|---|
| `lib/carrot/cip68.ak`: labels 222/100, `user_token_name(n)`, `reference_token_name(n)`, `number_of(name)`, constantes de nombres (`EVENT`, `LOT`, `VOUCHER`) | L1 (Buy), L3 |
| Ramas `MintTicket`, `RedeemVoucher`, `BurnTicket` de `event_policy` (`lib/carrot/ticket_mint.ak`) | L1 (composición de Buy), L3 |
| Validador `ticket_reference` (custodia del 100) | L3 |
| Validador `tickets` (`List`, `Unlist`, `BuyResale`, `Redeem`, `Withdraw`) | L3 |
| Validador `escrow` (spend + withdraw-zero + publish): `Release` en batch y `Refund` por entrada (D-2) | L3 |
| Vectores CBOR de `TicketDatum`, `EscrowDatum`, `Cip68Datum`, `TicketAction`, `EscrowAction`, `ReferenceAction` y de los nombres de token | L3 |

**Consume:** L1.1 (`types.ak`, esqueletos), L1.2 (`utils.ak`, `platform.read_config`, `fixtures/base.ak`).

**No toca:** `event_mint.ak`, `event.ak`, `lot.ak`, `types.ak` (salvo con un PR de contrato). En `validators/event_policy.ak` solo agrega las llamadas a sus ramas.

## Steps

Ciclo por step: **Red → Green → Verificación → PR**. Comandos: `just test-on-chain`, `just build-on-chain`.

### L2.0: Preparación
- Aiken v1.1.24 y `just`; `just test-on-chain` en verde.
- Leer el spec (§4, §7.4–§7.6, §8) y en especial D-2, D-5, D-7, D-8 y D-9.
- Estudiar `contracts_library/withdraw_zero.ak`, `authorization.ak` y el patrón de `contracts_library/event_triggered/vault.ak` (contabilidad de pagos agregados por dirección, protección contra doble satisfacción).
- Dependencias propuestas para F0.0: `aiken-lang/fuzz` **v3.0.0** (solo para property tests; es la versión para Aiken ≥ v1.1.24 y la misma que usa contracts-library). Aiken no resuelve dependencias transitivas, así que hay que declararla en `on-chain/aiken.toml`.
- **Verificación:** `just test-on-chain` en verde en tu máquina.

### L2.1: Nombres CIP-68 (Fase 0, día 1)
- **Red** (`lib/carrot/cip68.ak`):
  - `user_token_name(24) == #"000de1403234"`, `reference_token_name(24) == #"000643b03234"`, n=1, n=1 000 000.
  - `number_of(user_token_name(n)) == Some(n)`; `number_of` rechaza nombres con otro label, ceros a la izquierda (`"024"`), vacío o no dígitos.
  - Los nombres miden ≤ 32 bytes para todo n < 10^28.
  - Property: ida y vuelta para n ∈ [1, 10^9].
  - Vectores en `spec/vectors/token-names.json` (nombres de ejemplo y su hex), con la estructura `{ description, vectors: [{ name, value, hex?, cbor? }] }`.
- **Green:** labels CIP-67 `#"000de140"` (222) y `#"000643b0"` (100); decimal ASCII con `aiken/primitive/string` o una conversión propia.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: CIP-68 token naming". Mergear el día 1 (L1.5 lo necesita).

### L2.2: Ramas de la policy · `MintTicket`, `RedeemVoucher`, `BurnTicket` (§7.1)
- **Red** (`lib/carrot/ticket_mint.ak`):
  - `MintTicket`: happy con v>0 y con v=0. Falla si: no hay input con `E.LOT`; hay 2 inputs con `E.LOT`; se mintean 2 entradas; 222 y 100 tienen números distintos; se mintea `EVENT`/`LOT`; `VOUCHER` es negativo; hay un nombre desconocido.
  - `RedeemVoucher`: happy (−3). Falla si: hay una cantidad positiva; se quema un 222; `q = 0` (no representable) o no hay minteo de `E`.
  - `BurnTicket`: happy con el par solo y con el par más vouchers. Falla si: se quema el 222 sin el 100 (dejaría el 100 bloqueado para siempre); el 100 sin el 222; un par con números distintos; −2 de un 222; cualquier cantidad positiva.
- **Green:** funciones `validate_mint_ticket`, `validate_redeem_voucher`, `validate_burn_ticket` y su llamada en el dispatcher (coordinar con L1 por el archivo compartido).
- **Verificación:** `just test-on-chain`. Avisar a L1 para que sume el test de composición de `Buy`.
- **PR:** "on-chain: ticket mint branches".

### L2.3: Validador `ticket_reference` (§7.5)
- **Red:**
  - Happy: gastar el UTxO del 100(n) quemando 100(n) y 222(n) de la misma policy.
  - Negativos: sin quema; quema solo del 100; quema de un 222 de otro número o de otra policy; mover el 100 a otra salida sin quemarlo; UTxO sin token 100 (basura) → siempre falla; dos tokens 100 en el mismo UTxO.
- **Green:** `validators/ticket_reference.ak` (sin parámetros; la policy `P` se toma del token del propio input).
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: ticket_reference validator".

### L2.4: Validador `tickets` · continuidad, `List`, `Unlist` (§7.4). Requiere L1.2
- **Red:**
  - Continuidad común: input sin el 222(d.number) (basura o datum de otra entrada) → falla; dos salidas con el mismo 222; continuación en otra dirección (también el stake); baja el lovelace; se saca un voucher; datum no inline; cambia `reference_script`.
  - `List`: happy; re-listar con otro precio; `price > max_price`; `price < 0`; `price = max_price` (borde, pasa); después de `resale_close`; `paused`; sin la firma del dueño; el datum cambia otro campo (owner, max_price, number…).
  - `Unlist`: happy; no estaba publicada → falla; **pasa con `paused`**; pasa sin el ref de Settings (invariante 6); pasa después de `resale_close`.
- **Green:** `lib/carrot/tickets.ak` (helper `ticket_continuation`) + `validators/tickets.ak`.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: tickets List/Unlist".

### L2.5: `BuyResale` (§7.4, D-4, D-5)
- **Red:**
  - Happy: precio > 0 con las 3 fees; precio 0 (transferencia: no se exige salida al vendedor); `resale_fee = 0` y `resale_fee_bp = 0` (no se exigen salidas); vendedor = organizador y organizador = plataforma (pagos agregados por PKH).
  - Negativos: no publicada; después de `resale_close`; `paused`; falta Settings; vendedor recibe menos que `price`; fee al organizador o a la plataforma menor que la fórmula (calculada sobre `original_price`, **no** sobre el precio de reventa); **dos entradas del mismo vendedor en una tx** (X-9); continuación con `owner ≠ buyer`, con `listed ≠ None` o sin vouchers.
  - Property: con precios y bps aleatorios, el pago exacto pasa y cualquier pago 1 lovelace menor en cualquiera de las partes falla.
- **Green:** rama `BuyResale` usando `utils.payments_ok`.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: tickets BuyResale".

### L2.6: `Redeem` (canje de vouchers) (§7.4, D-7)
- **Red:**
  - Happy: el dueño y un staff activo firman, se queman 2 de 3 vouchers y la continuación queda con 1.
  - Negativos: staff ausente (`active = False`); firmante que no es staff; staff = dueño; falta la firma del dueño; `amount ≤ 0`; quema ≠ `amount`; la continuación conserva más o menos vouchers; entrada publicada; evento `Cancelled` o `Distributing`; tx después de `ev.distribution_date`; ref de evento de otra policy o sin NFT; **dos entradas en la misma tx**.
- **Green:** rama `Redeem` (usa `utils.event_ref`).
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: tickets Redeem".

### L2.7: `Withdraw` y composición con `BurnTicket` (§7.4, §7.5)
- **Red:**
  - Happy: después de `withdraw_from` sin ref de evento; antes de la fecha con el evento `Cancelled`; publicada (la publicación termina).
  - Negativos: antes de la fecha con evento `OnSale`; "evento cancelado" falso (UTxO con datum `Cancelled` pero sin el NFT `E.EVENT`); sin la firma del dueño; el 222 vuelve a la dirección de `tickets` (sería un cambio gratis de datum).
  - Composición: tx A = `Withdraw`; tx B = quemar el 222 desde la wallet + gastar el 100 (`BurnReference`) + quemar los vouchers restantes (`BurnTicket`). Pasan los 3 scripts.
- **Green:** rama `Withdraw`.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: tickets Withdraw".

### L2.8: `escrow` · `Release` con withdraw-zero (§7.6, D-3, D-8, D-13)
- **Red:**
  - spend: falla si la tx no retira de la credencial de stake del propio script; pasa si retira.
  - withdraw `Release`: happy con 1 input y con 40 inputs; con 2 de 10 miembros ausentes (su parte va al organizador); redondeo (el resto va al organizador); Σ bp = 10 000; organizador dentro del staff (agregado); staff de 0 %.
  - Negativos: estado `OnSale` o `Cancelled`; inputs de dos eventos distintos; input del escrow con tokens; sin inputs del escrow; algún miembro recibe 1 lovelace menos; el organizador recibe 1 lovelace menos; ref de evento falso.
  - publish: acepta `RegisterCredential` y rechaza cualquier otro certificado (delegación, baja).
  - Property: `Σ shares + organizer_share == total` y cada `share ≥ 0` para staff y totales aleatorios.
- **Green:** `lib/carrot/escrow.ak` + `validators/escrow.ak`, con spend vía `authorization.is_authorized(Script(own_hash), …)` y publish vía `withdraw_zero.accept_registration`. Implementar `release_shares` exactamente como en el §8.
- **Verificación:** `just test-on-chain`; ExUnits del withdraw con 40 inputs y 10 de staff + 40 spends, por debajo del límite por tx (anotar el margen en el PR).
- **PR:** "on-chain: escrow Release (withdraw-zero)".

### L2.9: `escrow` · `Refund` (el reembolso sigue a la entrada, D-2)
- **Red:**
  - Happy: evento cancelado y la tx también gasta el UTxO de la entrada (`Withdraw`) con el 222(n). Variante con el 222 desde la wallet. Variante todo-en-uno: `Refund` + `Withdraw` + `BurnReference` + `BurnTicket`.
  - Negativos: evento `OnSale` o `Distributing`; el 222 presentado es de otro número o de otra policy; no se presenta ningún 222; el único "input" con el 222 es el mismo UTxO del escrow (debe ser **otro** input).
  - Caso documentado: después de una reventa, quien reclama es el nuevo dueño y el vendedor no puede.
- **Green:** rama `Refund` en spend.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: escrow Refund".

### L2.10: Endurecimiento
- Tests de los invariantes 3, 4, 6, 7, 8 y 10. Para el 6: `Unlist`, `Withdraw`, `Redeem`, `Release`, `Refund`, `BurnTicket` y `BurnReference` pasan **sin** el ref de Settings.
- Revisión con `review-contract`. Checklist: doble satisfacción, valores sin acotar, `expect` sobre datos del atacante, datums re-depositados (EC-L2-14).
- ExUnits y tamaños de `tickets`, `escrow` y `ticket_reference`; avisar a L3 si hay riesgo con el límite de 16 KB.
- Sincronizar `spec/carrot.md` en el mismo PR.
- **Verificación:** `just test` en verde; tabla de ExUnits en el PR.

### L2.11: Integración (M2 y M3) en preprod
- Reemplaza al E2E en devnet (cambio de plan del 2026-12-12, #25): el runner `off-chain/src/e2e/preprod.ts` corre M2 y M3 contra el deploy de preprod. Cada fallo on-chain empieza con un test de regresión en Aiken; un fallo off-chain, con un test unitario.
- **Verificación:** M2 y M3 del README cumplidos en preprod, con tx hashes y ExUnits en [`docs/deploy/preprod.md`](../deploy/preprod.md).

## Edge cases (L2)

| # | Caso | Tratamiento / test |
|---|---|---|
| EC-L2-01 | Nombre con ceros a la izquierda, n ≤ 0, > 32 bytes, 222 y 100 con distinto sufijo | `number_of` estricto; la policy exige el mismo n |
| EC-L2-02 | `MintTicket` mintea varias entradas o tokens `EVENT`/`LOT` | Valor de `E` exacto |
| EC-L2-03 | Quemar el 222 sin el 100 deja el 100 bloqueado (min-ADA perdido) | `BurnTicket` exige pares |
| EC-L2-04 | Minteos positivos colados en `RedeemVoucher`/`BurnTicket` | Solo cantidades negativas |
| EC-L2-05 | UTxO basura en `ticket_reference` o `tickets` | Sin token que autentique → siempre falla; L3 lo ignora |
| EC-L2-06 | `List` por encima del tope, negativo, fuera de plazo o con la plataforma en pausa | Reglas y bordes |
| EC-L2-07 | `Unlist` en pausa o sin Settings | Permitido (invariante 6) |
| EC-L2-08 | Precio 0 (transferencia), fees 0, fees menores al min-UTxO, partes coincidentes | Sin salida si el monto es 0; `≥` + agregación por PKH; L3 completa hasta el min-UTxO |
| EC-L2-09 | Comprar 2 entradas del mismo vendedor en una tx (una sola salida paga las dos) | Una entrada por `BuyResale` |
| EC-L2-10 | Canje con la entrada publicada (front-running a un comprador) | D-7: exige `listed = None` |
| EC-L2-11 | Autocanje del staff con su propia entrada | D-7: staff ≠ dueño |
| EC-L2-12 | Canje de varias entradas en una tx (la quema de vouchers es agregada) | Una entrada por tx |
| EC-L2-13 | `Withdraw` que devuelve el 222 al contrato con otro datum | Ninguna salida en `tickets` puede tener ese 222 |
| EC-L2-14 | **Re-depósito**: después de `Withdraw`, el dueño manda el 222 a `tickets` con un datum arbitrario | El re-depósito solo es posible después de `withdraw_from` o con el evento cancelado. **`BuyResale` y `Redeem` están cubiertos**: leen el evento autenticado por `E."EVENT"`, no el datum. `BuyResale` exige `ev.status = OnSale` y `before(ev.event_date)` (L2.10, #31) y `Redeem` exige `ev.status = OnSale` y `before(ev.distribution_date)`. Como `event_date ≤ distribution_date`, un 222 re-depositado nunca se revende ni se canjea. Queda como riesgo aceptado `List`/`Unlist`/`Withdraw` sobre un datum falso, que solo afecta a quien re-depositó; los portales validan el datum contra el evento (L3/L4) |
| EC-L2-15 | Reventa y después cancelación: ¿quién recibe el reembolso? | D-2: quien presenta el 222(n) |
| EC-L2-16 | Quemar la entrada antes de reclamar el reembolso | On-chain se pierde el reclamo. L3 bloquea `burnTicket` (`RefundPendingError`) si hay un escrow sin reclamar con el evento cancelado. El SDK reclama primero (`claimRefund`, con `Withdraw` si el 222 sigue en el contrato) y quema en una segunda tx (preprod: `C.refund.*` y `C.burn.afterRefund`). On-chain también se puede todo en una tx (`refund_withdraw_and_burn_in_one_tx`), pero el SDK no lo arma |
| EC-L2-17 | Batch de `Release` que mezcla eventos o incluye UTxOs con tokens | Falla; L3 agrupa por evento y descarta basura |
| EC-L2-18 | El ejecutor del `Release` es staff u organizador (su vuelto cuenta como pago) | Solo puede resignar **su propia** parte (agregación por PKH); no afecta a terceros |
| EC-L2-19 | Shares menores al min-UTxO (staff de 0,5 % con un batch chico) | `≥` on-chain; L3 elige el tamaño del batch o completa con fondos del ejecutor |
| EC-L2-20 | La credencial de stake del escrow no está registrada | Todo `Release` falla; registro en el deploy (L3.4); `publish` solo acepta el registro |
| EC-L2-21 | Delegación o baja de la credencial del escrow | `publish` lo rechaza; nunca acumula rewards |
| EC-L2-22 | `Release` con el evento `OnSale` (antes de `Distribute`) | Falla; L3 ejecuta `Distribute` primero |
| EC-L2-23 | La fee de plataforma no se reembolsa al cancelar | Documentado para la UI (L4) |
| EC-L2-24 | `BuyResale` con un `buyer` que no mide 28 bytes: nadie puede firmar por él y la entrada queda bloqueada | On-chain **no se chequea** (`lot.Buy` sí lo hace). Es una brecha reportada en #2: arreglarla cambia el hash de `tickets`. Solo pierde quien paga. El SDK rechaza esa clave desde L2.11 (`resale.test.ts`) |

## Definition of Done
- [ ] Todas las reglas de §7.1 (ramas de entradas), §7.4, §7.5 y §7.6 tienen un test positivo y uno negativo, más los tests de composición (Buy, Withdraw+Burn, Refund todo-en-uno).
- [ ] Los vectores de L2 están en `spec/vectors/` y se afirman en Aiken.
- [ ] `Release` con 40 inputs y 10 de staff entra en el presupuesto con margen documentado.
- [ ] El spec coincide con el código; `just test` en verde en `main`.
- [ ] M2 y M3 verificados en preprod junto con L3 (reemplaza al devnet, #25).
