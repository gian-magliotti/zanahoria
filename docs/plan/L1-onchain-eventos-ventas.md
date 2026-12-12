# L1: On-chain · plataforma, eventos, lotes y venta primaria

**Rama:** `feat/l1-onchain-events-sales` · **Componente:** `on-chain/` (Aiken) · **Spec:** [`spec/carrot.md`](../../spec/carrot.md) §4–§8 · **Plan general:** [README](README.md)

## Alcance

| Produce | Para |
|---|---|
| `lib/carrot/types.ak` (§5) y el esqueleto de los 6 validadores (blueprint con títulos y parámetros finales) | L2, L3 |
| `lib/carrot/platform.ak`: lectura de `PlatformConfig` desde Settings (contracts-library) y fórmula de la fee | L2, L3 (vía spec) |
| `lib/carrot/utils.ak`: `signed_by`, `paid_to`, pagos agregados, `before`/`after`, `event_ref`, dirección canónica, conteo de inputs | L2 |
| `lib/carrot/fixtures/base.ak`: builders de txs mock (inputs con datum, ref inputs de evento y Settings, firmantes, validez) | L2 |
| `event_policy` ramas `CreateEvent` y `BurnLot` (`lib/carrot/event_mint.ak`), validador `event`, validador `lot` | L3 |
| Vectores CBOR de `EventDatum`, `LotDatum`, `PlatformSettings`, `EventAction`, `LotAction`, `MintAction` en `spec/vectors/` | L3 |

**Consume:** L2.1 (`cip68.ak`, nombres de tokens) para `Buy`; L2.2 (rama `MintTicket`) para el test de composición de `Buy`.

**No toca:** `tickets`, `ticket_reference`, `escrow`, `cip68`, `ticket_mint` (L2); nada fuera de `on-chain/` salvo `spec/`.

## Steps

Cada step sigue el ciclo **Red → Green → Verificación → PR**, con un PR por step; los que dependen de otro van apilados. Los tests van en el mismo módulo que prueban, como en `cip68.ak` (L2). Comando base: `just test-on-chain` (equivale a `aiken check`) y `just build-on-chain` (genera `blueprint/plutus.json`).

### L1.0: Preparación
- Instalar Aiken **v1.1.24** (fijado en `aiken.toml`) y `just`. Correr `just test-on-chain` con el gift card y ver que pasa.
- Leer el spec completo, sobre todo §5–§8, y el README del plan (D-1…D-19, X-1…X-16).
- Revisar `contracts_library/settings/utils.ak`, `authorization.ak` y `withdraw_zero.ak` (paquete `input-output-hk/contracts-library-aiken` v0.1.0, ya declarado como dependencia).
- Dependencias propuestas para F0.0: ninguna nueva (stdlib + contracts-library ya están).
- **Verificación:** `just test-on-chain` en verde en tu máquina.

### L1.1: Esqueleto del contrato (Fase 0, primer PR del proyecto)
- **Red:**
  - En `lib/carrot/types.ak`, un test `vector_*` por vector que afirma `cbor.serialise(sample) == #"<hex>"`. Los vectores están en `spec/vectors/event.json`, `lot.json`, `platform-settings.json` y `mint-actions.json`, con el formato de L2 (`{ description, vectors: [{ name, type, value, cbor }] }`, `value` con los nombres del §5; ver `spec/README.md`). El hex sale de un encoder de Plutus Data independiente de Aiken, escrito desde las reglas de codificación del §5.
  - Tests de los índices de constructor del §5 (por ejemplo, que `Cancelled` serialice como `d87a80`).
- **Green:**
  - `lib/carrot/types.ak` idéntico al §5 del spec.
  - `validators/event_policy.ak`, `event.ak`, `lot.ak`, `tickets.ak`, `ticket_reference.ak` y `escrow.ak` (con handlers `spend`/`withdraw`/`publish`) con los **parámetros finales del §6**. Cada handler: `fail @"not implemented"`.
  - No borrar todavía `giftcard.ak`, `protocol_settings.ak` ni `helpers.ak` (X-3).
- **Verificación:**
  - `just test-on-chain` en verde.
  - `just build-on-chain`, y después `jq '[.validators[].title]' blueprint/plutus.json` lista los handlers de los 6 scripts más el gift card.
  - `just build` y `just test` en verde (el off-chain sigue encontrando el gift card).
- **PR:** "on-chain: Carrot types, validator skeletons and vectors (L1.1)". Reviewers: L2 y L3. **Mergear el día 1.**

### L1.2: Utilidades comunes y lectura de la plataforma (día 2; L2 lo necesita)
- **Red** (`lib/carrot/utils.ak`, `platform.ak`):
  - `signed_by`: verdadero con la firma presente, falso sin ella, falso con otra firma.
  - `paid_to`: suma varias salidas al mismo PKH sin importar la parte de stake; **no** cuenta salidas cuya credencial de pago es `Script(pkh)` aunque el hash coincida.
  - `payments_ok([(p1, a), (p1, b), (p2, c)])`: agrega por PKH (requiere `a+b` a `p1`); un monto 0 no exige salida.
  - `before(t)` / `after(t)`: rango infinito → falla; bordes t−1, t, t+1 según la semántica del §7.0.
  - `event_ref(E)`: lo encuentra; falla si no hay ref input con `E."EVENT"`; falla si el NFT es de otra policy; falla si el datum no decodifica. Se implementa en L1.3, porque necesita el nombre `EVENT` de `carrot/cip68` (L2.1).
  - `read_config`: lee `PlatformSettings` envuelto en `SettingsDatum`; falla sin el ref input de Settings; falla con un `current` malformado (por ejemplo, el viejo `ProtocolSettings { pause_protocol }`).
  - Property (`aiken/fuzz`): `platform_fee(price) ≥ fee_fixed`, nunca supera `fee_fixed + price` y es monótona en `price`. Vectores de `platform_fee` en `spec/vectors/formulas.json` (`{ name, formula, value, expected }`).
- **Green:**
  - `signed_by` delega en `contracts_library/authorization.is_authorized(VerificationKey(pkh), tx.extra_signatories, tx.withdrawals)`.
  - `read_config` usa `contracts_library/settings/utils.get_settings_datum` y hace `expect PlatformSettings { config } = datum.current`.
  - `before`/`after` sobre `aiken/interval`.
  - `fixtures/base.ak`: `mock_tx()`, `with_signer`, `with_validity(lower, upper)`, `with_settings(cfg)`, `with_event_ref(datum)`, `script_output(hash, value, datum)`, constantes de prueba.
  - Borrar `validators/giftcard.ak`, `lib/protocol_settings.ak` y `lib/helpers.ak` (**solo después de que L3.1 esté en main**).
- **Verificación:** `just test-on-chain` en verde; `just build && just test` en verde sin el gift card.
- **PR:** "on-chain: utils, platform config and test fixtures (L1.2)".

### L1.3: Policy del evento · `CreateEvent` (§7.1)
- **Red** (`lib/carrot/event_mint.ak`; los tests construyen la tx con `fixtures/event.ak`):
  - Happy path: K=10 y max=25 (rangos 3,3,3,3,3,2,2,2,2,2); K=1; max=3 y K=3; staff vacío; staff de 10 con Σ = 10 000.
  - Negativos, uno por regla: seed no gastado; minteo extra (otro nombre, `EVENT` 2, `LOT` ≠ K); `EVENT` en una dirección distinta a la canónica (incluida la de `event_script` **con** stake credential); salida del evento con un `LOT` adentro; `d.event_policy ≠ E`; `status ≠ OnSale`; moneda ≠ ADA; precio 1 999 999 (y que 2 000 000 pase); `max_tickets = 0`; `lot_count = 0`; `lot_count > max_tickets`; `lot_count = 21`; `vouchers_per_ticket < 0`; `resale_fee > 10 000`; surcharge negativo; 11 miembros de staff; PKH de staff duplicado; PKH del organizador o de un miembro de 27 o 29 bytes (y que uno de 28 pase); miembro con `active = False`; `bp` negativo; Σ bp = 10 001; `event_date > distribution_date`; tx no anterior a `event_date`; falta la firma del organizador; lote con `sold ≠ 0`; lote con `event_policy` ajeno; lote con 2 `LOT`; rangos con hueco, con solapamiento, fuera de orden, `first > last`, o un último `last` distinto de `max_tickets`.
  - Property (`aiken/fuzz`): para `max ∈ [1, 10 000]` y `K ∈ [1, min(max, 20)]`, los rangos de `lot_ranges(max, K)` (implementación de referencia del §8 en `event_mint.ak`) pasan la validación; una mutación aleatoria (±1 en un borde) falla. Vectores de `lot_ranges` en `spec/vectors/formulas.json`.
- **Green:** `validate_create_event(seed, event_script, lot_script, own_policy, tx)` y la rama en el dispatcher de `validators/event_policy.ak`. Los lotes se recorren en el orden de las salidas. La rama `BurnLot` (`validate_burn_lot`) entra en este mismo PR: es corta y deja el dispatcher completo para L1; sus tests de L1.6 también van acá.
- **Verificación:** `just test-on-chain`; anotar las ExUnits de `CreateEvent` con K=20 y 10 de staff (X-5) en el PR.
- **PR:** "on-chain: event policy CreateEvent and BurnLot (L1.3)".

### L1.4: Validador `event` (`MarkAbsent`, `Cancel`, `Distribute`; `UpdateVouchers` como stretch) (§7.2)
- **Red:**
  - Continuidad común (para cada redeemer): el `EVENT` no sale; no cambia la dirección (tampoco el stake); no baja el lovelace; no se agregan tokens; se preserva `reference_script`; cambia un campo no permitido (organizer, price, dates, otro miembro del staff, orden del staff); hay dos salidas con `EVENT`; se gasta un input sin `EVENT` (UTxO basura → siempre falla).
  - `MarkAbsent`: happy; PKH inexistente; ya ausente; después de `distribution_date`; `status` ≠ OnSale; sin la firma del organizador; marca a otro miembro.
  - `Cancel`: happy; después de `event_date` (D-6); con estado `Cancelled` o `Distributing`; sin firma.
  - `Distribute`: happy sin firma; antes de `distribution_date`; exactamente en `distribution_date` (borde, según §7.0); dos veces (el estado ya es `Distributing`); evento cancelado.
  - `UpdateVouchers`: happy; `amount < 0`; cambia otro campo.
- **Green:** `lib/carrot/event.ak` + `validators/event.ak`. Helper `continuing_output(outputs, own, policy, name)` en `utils.ak` (L2 lo reutiliza); el datum de la continuación se compara como `Data` contra el esperado, sin decodificarlo.
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: event validator (L1.4)".

### L1.5: Validador `lot` · `Buy` (§7.3). Requiere L2.1
- **Red:**
  - Happy path: con v=2 vouchers y con v=0 (sin entrada `VOUCHER`); primera venta (`n = first`) y última (`sold = size−1`).
  - Negativos, uno por regla: `paused`; `buyer` de 27 o 29 bytes (y que uno de 28 pase); falta el ref de Settings; evento `Cancelled` o `Distributing`; ref de evento sin NFT o de otra policy; `lot.event_policy ≠ ev.event_policy`; **dos inputs de lote** en la tx (X-9); lote agotado; número `≠ first + sold`; la continuación cambia `first`/`last`, sube `sold` en 2, saca el `LOT`, cambia la dirección o baja el lovelace; minteo con 2 entradas o con vouchers ≠ v; entrada en una dirección no canónica; entrada con tokens extra o sin vouchers; datum de entrada con `owner ≠ buyer`, `max_price` mal redondeado, `listed = Some`, `resale_close ≠ event_date`, `withdraw_from ≠ distribution_date`; falta la salida del 100, está en otra dirección o su datum no es un `Cip68Datum`; escrow faltante, con monto menor al precio, con tokens, con stake credential, con reference script, o con `number`/`buyer`/`event_policy` incorrectos; fee de plataforma menor a `platform_fee` (y que una fee exacta pase); un input en `tickets_script` o en `escrow_script` en la misma tx (doble satisfacción de la fee, decisión del issue #1).
  - Composición (cuando L2.2 esté en main): la misma tx pasa `lot.Buy` **y** `event_policy.MintTicket`.
- **Green:** `lib/carrot/lot.ak` (`expected_ticket_datum(ev, n, buyer)`, `max_price`, checks de salidas) + `validators/lot.ak`. Importa los nombres de `lib/carrot/cip68.ak` (L2).
- **Verificación:** `just test-on-chain`; ExUnits de `Buy` en el PR.
- **PR:** "on-chain: lot Buy (L1.5)".

### L1.6: `CloseLot` + `BurnLot` (§7.1, §7.3)
- **Red:**
  - Happy por cada condición: agotado; `after(event_date)`; evento cancelado. Cerrar 3 lotes en una tx (D-11).
  - Negativos: ninguna condición se cumple; sin la firma del organizador; `LOT` no quemado; quema de 1 `LOT` con 2 lotes gastados; salida que recrea un lote con su `LOT`; `BurnLot` con una cantidad positiva o con un nombre ≠ `LOT`.
- **Green:** rama `CloseLot` en `lot.ak` (la rama `BurnLot` ya entró en L1.3).
- **Verificación:** `just test-on-chain`.
- **PR:** "on-chain: lot CloseLot (L1.6)".

### L1.7: Endurecimiento
- Tests de los invariantes 1, 2, 3, 5, 6 y 9 del spec. Por ejemplo, para el 6: ninguna acción de L1 que devuelve valor (`CloseLot`) falla sin el ref de Settings.
- Revisión con el skill `review-contract` (si está instalado). Checklist: doble satisfacción, valores sin acotar, `expect` sobre datos del atacante, datums inline, reference scripts.
- Medir ExUnits y tamaño de los scripts compilados (`blueprint/plutus.json` → `compiledCode` / 2 bytes) y registrarlo en el PR. Si `lot` + `event_policy` + datums se acercan a 16 KB, avisar a L3 (X-4).
- Sincronizar `spec/carrot.md` con todo lo aprendido, en el mismo PR.
- **Verificación:** `just test` en verde; el PR incluye una tabla de ExUnits y tamaños.

### L1.8: Integración (M1 y M3)
- Correr los E2E de L3 en devnet contra los validadores reales: `just -f devnet/Justfile dev` y `just -f off-chain/Justfile test` (o la suite que indique L3).
- Cada fallo arranca con un test de regresión en Aiken que lo reproduce (Red), después se corrige.
- **Verificación:** M1 y M3 del README cumplidos.

## Edge cases (L1)

| # | Caso | Tratamiento / test |
|---|---|---|
| EC-L1-01 | El `current` de Settings no tiene la forma `Constr(0,[_])` (requisito de `settings_typed`) | Wrapper `PlatformSettings`; test con el datum viejo `pause_protocol` → falla |
| EC-L1-02 | Falta el ref input de Settings o hay otro UTxO con un NFT parecido | `get_settings_datum` usa `has_nft_strict` sobre la policy y el nombre de los parámetros |
| EC-L1-03 | La fee cambia (un `apply`) entre armar y enviar la tx | El validador usa la config actual; la tx vieja falla y L3 reintenta |
| EC-L1-04 | Rango de validez infinito o tx justo en `event_date`/`distribution_date` | Helpers que fallan con bordes infinitos; tests t−1, t, t+1 |
| EC-L1-05 | Lotes fuera de orden, con huecos o solapados, o un último rango ≠ max | Validación secuencial en el orden de las salidas; property test |
| EC-L1-06 | K > max, K = 0, K > 20 (tamaño de tx) | Reglas explícitas; `MAX_LOTS = 20` |
| EC-L1-07 | `max_tickets` muy grande | Los nombres siguen ≤ 32 bytes (≤ 28 dígitos); los rangos son ints |
| EC-L1-08 | Staff duplicado, organizador dentro del staff, 0 %, Σ = 100 % | Duplicados → falla; organizador en el staff y 0 % → permitidos (D-18); Σ = 10 000 → el organizador cobra solo el redondeo |
| EC-L1-09 | Precio exactamente 2 ADA / 1 lovelace menos | Test de borde |
| EC-L1-10 | Evento creado con fecha pasada o con `event_date > distribution_date` | `before(event_date)` y orden de fechas |
| EC-L1-11 | Tokens extra en las salidas del evento o de los lotes | Valor de `E` exacto por salida |
| EC-L1-12 | Seed reutilizado | Imposible on-chain; L3 elige un seed nuevo por intento |
| EC-L1-13 | `MarkAbsent` reordena o altera otro miembro | Lista nueva = lista vieja con un solo `active` cambiado |
| EC-L1-14 | Cancelación después del evento, o cancelar o repartir dos veces | D-6 y máquina de estados `OnSale → {Cancelled, Distributing}` sin vuelta |
| EC-L1-15 | Robo del `EVENT` o del `LOT` en una continuación, o cambio de la parte de stake | Continuidad: misma dirección completa, mismo valor no-ADA |
| EC-L1-16 | `MarkAbsent`/`Cancel` invalidan las compras en vuelo (usan el ref viejo) | Por diseño (nota de concurrencia del doc); lo resuelve L3 con reintento |
| EC-L1-17 | Doble satisfacción en `Buy` (2 lotes comparten la salida de fee o de escrow) | Exactamente un input de lote por tx |
| EC-L1-18 | Fee de plataforma menor al min-UTxO | `≥` en el validador; L3 completa (X-6) |
| EC-L1-19 | Escrow con stake credential del comprador (se queda con el staking del precio) | Dirección canónica sin stake |
| EC-L1-20 | `vouchers_per_ticket = 0` | No hay entrada `VOUCHER` en el minteo (un Value no representa cantidad 0) |
| EC-L1-21 | UTxOs basura en las direcciones de `event` o `lot` | Exigir el token que autentica → nunca se pueden gastar; L3 los ignora |
| EC-L1-22 | El min-ADA del UTxO del evento queda bloqueado para siempre | Limitación conocida (D-19) |
| EC-L1-23 | `Buy` después del evento pero antes de `Distribute` | Permitido (D-14); el organizador cierra los lotes |

## Definition of Done
- [ ] Todas las reglas de §7.1 (`CreateEvent`, `BurnLot`), §7.2 y §7.3 tienen un test positivo y uno negativo.
- [ ] Los vectores de L1 (datos y fórmulas del §8: `lot_ranges`, `max_price`, `platform_fee`) están en `spec/vectors/` y se afirman en Aiken.
- [ ] ExUnits y tamaños documentados; ninguna tx de L1 supera el 70 % del presupuesto.
- [ ] El spec coincide con el código; `just test` en verde en `main`.
- [ ] M1 y M3 verificados en devnet junto con L3.
