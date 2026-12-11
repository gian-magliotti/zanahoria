# Carrot: plan de implementación

Plan para construir Carrot en **4 líneas de trabajo paralelas**: dos on-chain y dos off-chain. Las líneas se integran a través de contratos explícitos y no importan código de las otras.

- **Fuente de intención:** [`docs/Carrot - Análisis y Diseño.md`](../Carrot%20-%20An%C3%A1lisis%20y%20Dise%C3%B1o.md) y la identidad visual [`docs/identidad.jpeg`](../identidad.jpeg).
- **Contrato de interfaces (congelado en la Fase 0):** [`spec/carrot.md`](../../spec/carrot.md). Define tipos, scripts, parámetros, nombres de tokens, reglas de cada validador, fórmulas compartidas, transacciones e invariantes. Si el plan y el spec no coinciden, vale el spec.
- **Planes por línea:** [L1](L1-onchain-eventos-ventas.md) · [L2](L2-onchain-entradas-escrow.md) · [L3](L3-offchain-sdk.md) · [L4](L4-app-portales.md).

---

## 1. Arquitectura y seams de integración

```
                ┌──────────────────────── ON-CHAIN (Aiken, on-chain/) ────────────────────────┐
                │  L1: event_policy[CreateEvent,BurnLot] · event · lot · platform · utils      │
                │  L2: event_policy[MintTicket,RedeemVoucher,BurnTicket] · tickets ·           │
                │      ticket_reference · escrow (withdraw-zero) · cip68                       │
                │  contracts-library-aiken: settings/utils · authorization · withdraw_zero     │
                └──────────────┬──────────────────────────────────────────────┬───────────────┘
                     blueprint/plutus.json (CIP-57)                 spec/vectors/*.json (CBOR)
                               │                                              │
                ┌──────────────▼──────────── OFF-CHAIN ───────────────────────▼───────────────┐
                │  L3: off-chain/ (MeshJS SDK: codecs, scripts, txs, queries, QR)              │
                │      shared/src/domain (tipos + Zod + interfaz CarrotClient + mock)          │
                │      @contracts-library/meshjs: Settings (launch/propose/apply), authorization│
                │  L4: backend/ (Nest + Postgres) · web/ (Next.js) · shared/src/api (DTOs Zod) │
                └─────────────────────────────────────────────────────────────────────────────┘
                     .env (INDEXER_URL… del devnet; vacío → Koios público)
```

| Seam | Productor | Consumidor | Cómo se verifica |
|---|---|---|---|
| `spec/carrot.md` | todo el equipo (Fase 0) | todos | Review obligatorio de las líneas afectadas en cualquier PR que lo toque |
| `blueprint/plutus.json` (títulos, parámetros, schemas) | L1 + L2 (`aiken build`) | L3 | Test de contrato del blueprint en L3 (títulos y parámetros esperados; se saltea si no hay blueprint) |
| `spec/vectors/*.json` (valor de ejemplo → CBOR hex) | L1 + L2 (tests Aiken) | L3 | Aiken y vitest afirman los **mismos** bytes |
| `shared/src/domain` (tipos TS, Zod, `CarrotClient`, mock) | L3 | L4 | `tsc` + tests de tipos; L4 desarrolla contra el mock hasta M4 |
| `shared/src/api` (DTOs HTTP en Zod) | L4 (backend) | L4 (web) | El mismo schema valida en el pipe de Nest y en el cliente |
| `.env` (`INDEXER_URL`, …) | devnet (`just -f devnet/Justfile dev`) | L3, L4 | Golden rule 3 de `AGENTS.md`: si está vacío, se usa el proveedor público |

Reglas de `AGENTS.md` que siguen valiendo: el blueprint es el único contrato on → off; `plutus.json` puede faltar y los consumidores se degradan sin romper; cada componente tiene su `Justfile` con `build`/`test`/`clean`; no hay `dev` agregado.

## 2. Las 4 líneas

| Línea | Rama | Issue | Alcance | Directorios propios |
|---|---|---|---|---|
| **L1 · On-chain: plataforma, eventos, lotes y venta primaria** | `feat/l1-onchain-events-sales` | ver GitHub | Tipos y esqueleto del blueprint, lectura de la config de plataforma (Settings), utilidades, `event_policy` (`CreateEvent`, `BurnLot`), `event`, `lot` (`Buy`, `CloseLot`) | `on-chain/lib/carrot/{types,platform,utils,event_mint,event,lot}.ak`, `on-chain/lib/carrot/fixtures/{base,event}.ak`, `on-chain/validators/{event,lot}.ak`, dispatcher de `event_policy.ak` |
| **L2 · On-chain: entradas CIP-68, vouchers, reventa y escrow** | `feat/l2-onchain-tickets-escrow` | ver GitHub | Nombres CIP-68, ramas `MintTicket`/`RedeemVoucher`/`BurnTicket`, `ticket_reference`, `tickets` (`List`, `Unlist`, `BuyResale`, `Redeem`, `Withdraw`), `escrow` (`Release` withdraw-zero, `Refund`) | `on-chain/lib/carrot/{cip68,ticket_mint,tickets,escrow}.ak`, `on-chain/lib/carrot/fixtures/tickets.ak`, `on-chain/validators/{tickets,ticket_reference,escrow}.ak` |
| **L3 · Off-chain: SDK del protocolo (MeshJS)** | `feat/l3-offchain-sdk` | ver GitHub | `shared/src/domain`, codecs, registro de scripts, deploy y plataforma, todas las transacciones, queries (Koios/Yaci), batches de `Release`, QR firmado (CIP-8), E2E en devnet | `off-chain/**`, `shared/src/domain/**`, `devnet/integration.test.mjs` (extensión) |
| **L4 · Off-chain: app (Nest + Next.js + Postgres)** | `feat/l4-app-portals` | ver GitHub | Auth con wallet (extensión CIP-30 y login social UTXOS), eventos, staff, check-ins, indexador de `tickets`, relay de co-firma, portales de participantes, organizador/admin y staff, on-ramp, identidad visual | `backend/**`, `web/**`, `shared/src/api/**`, `.github/workflows/**` |

Archivos compartidos y quién los toca:

- `on-chain/validators/event_policy.ak`: L1 escribe el dispatcher y las ramas `CreateEvent`/`BurnLot`; L2 solo agrega la llamada a sus ramas. Toda la lógica vive en `lib/carrot/event_mint.ak` (L1) y `lib/carrot/ticket_mint.ak` (L2).
- `on-chain/lib/carrot/types.ak`: lo escribe L1 en L1.1, copiando el §5 del spec. Después solo se cambia con un PR que también cambie el spec y lleve review de L2 y L3.
- `spec/vectors/`: L1 genera los vectores de datums de evento, lote y plataforma; L2, los de entradas, escrow y nombres. L3 los consume.
- `Justfile` raíz: L4 agrega `shared`, `backend` y `web` al orden de build (on-chain → shared → off-chain → backend → web).

## 3. Forma de trabajo

1. **TDD, como pide el documento.** Primero se escriben tests que fallan (Red), después se implementa (Green). Un test escrito en Red **no se modifica para que pase**. Cada bug arranca con un test de regresión que falla.
2. **Un PR por step** (o por par de steps chicos) contra `main`, desde la rama de la línea; después de mergear, se rebasea la rama sobre `main`. Antes de mergear: `just build && just test` en verde.
3. **Cambios al contrato** (`spec/carrot.md`, `types.ak`, `shared/src/domain`, `spec/vectors`) en PRs separados, con review de todas las líneas afectadas.
4. **Dependencias:** cambiar versiones o instalar librerías requiere permiso explícito del equipo. Cada línea lista en su step 0 las que propone; se instalan juntas en la Fase 0. `@meshsdk/core` y `@contracts-library/meshjs` se actualizan juntos, y `contracts-library-aiken` con `@contracts-library/meshjs`.
5. **Idioma:** código, identificadores, UI y spec en inglés (lo exige el documento). Planes e issues en español.
6. **Antes de tocar un validador o una transacción**, leer la sección del spec y actualizarla en el mismo PR (regla de `AGENTS.md`). Si el código y el spec no coinciden, se marca en el PR; no se elige uno en silencio.
7. **Skills recomendados** (`cardano-dev-skills`): `write-validator` y `review-contract` (L1, L2), `build-transaction` y `debug-transaction` (L3), `connect-wallet` (L4), `setup-devnet` y `query-chain` (L3, L4).

## 4. Fase 0: desbloqueo (día 1)

Objetivo: al terminar el día 1, cada línea puede avanzar sin esperar a las otras.

| # | Quién | Entregable | Desbloquea a |
|---|---|---|---|
| F0.0 | todos | Leer el spec, confirmar las decisiones D-n, acordar e instalar dependencias en un único PR (listas en el step 0 de cada línea), traer las reglas del hackathon a `CLAUDE.md`/`AGENTS.md` | todos |
| F0.1 | L1 (L1.1) | `types.ak` igual al §5 del spec, más los 6 validadores con parámetros finales y handlers que fallan (`fail @"not implemented"`), así el blueprint ya tiene títulos y schemas definitivos. Vectores CBOR de los datums de L1 | L2, L3 |
| F0.2 | L2 (L2.1) | `cip68.ak` (nombres 222/100/VOUCHER y vectores) | L1 (Buy), L3 |
| F0.3 | L3 (L3.1) | `shared/` (tipos, Zod, `CarrotClient`, mock) y retiro del gift card off-chain | L4; L1 puede borrar `giftcard.ak` |
| F0.4 | L4 (L4.1) | Scaffold de `backend/` y `web/` con Justfiles, pipe Zod global, CI que corre `just build && just test` | todos (CI) |

**Orden de merge del día 1:** F0.1 → F0.2 → F0.3 → F0.4. Después, L1 borra `giftcard.ak`, `protocol_settings.ak` y `helpers.ak` en L1.2 (ver X-3).

### Dependencias entre líneas y cómo evitar bloqueos

| Necesita | De | Para | Mientras tanto |
|---|---|---|---|
| L2 (todo) | L1.1 `types.ak` | compilar | Día 1 |
| L2.4 `List`, L2.5 `BuyResale` | L1.2 `platform.read_config` y `utils` | leer Settings | L1.2 es chico y se mergea el día 2. Hasta entonces, stub local no commiteado |
| L1.5 `Buy` | L2.1 nombres CIP-68 | validar el minteo | Día 1 |
| L1.5 `Buy` (tests) | L2.2 rama `MintTicket` | test de composición policy + lote | Los tests de `lot` validan solo su lado; el test de composición se suma cuando L2.2 entra |
| L3 txs | validadores reales de L1/L2 | E2E en devnet | L3 escribe builders y tests unitarios contra el spec y los vectores; los E2E se activan a medida que llegan los validadores (hitos M1–M3) |
| L4 web/backend | L3 `CarrotClient` real | operar on-chain | L4 usa el mock de L3.1 hasta M4 |

## 5. Hitos de integración

| Hito | Contenido | Criterio de verificación |
|---|---|---|
| **M0 · Contrato** | Fase 0 mergeada | `just build && just test` verde en `main`; el blueprint tiene los 6 validadores del §6; los vectores coinciden en Aiken y en vitest |
| **M1 · Venta primaria** | L1.3–L1.5, L2.1–L2.3, L3.1–L3.8 | En devnet: lanzar la plataforma, crear un evento con K lotes y comprar entradas hasta agotar; la compra 1+max falla con `SoldOutError`; con `paused`, la compra falla |
| **M2 · Ciclo de la entrada** | L2.4–L2.7, L3.10–L3.11, L3.13 | En devnet: publicar, despublicar, comprar en reventa (con fees), canjear con co-firma del staff, retirar después de la fecha y quemar el par 222+100. QR firmado y verificado |
| **M3 · Fondos** | L1.4, L1.6, L2.8–L2.9, L3.9, L3.12 | En devnet: marcar ausente, repartir, liberar más de 40 UTxOs en 2 batches con montos que coinciden con §8; cancelar y que cada dueño (incluso después de una reventa) reclame su reembolso; cerrar los lotes |
| **M4 · App sobre el SDK real** | L4 con `createCarrotClient` | Playwright happy path en devnet: login → compra → QR → check-in → canje → reparto |
| **M5 · Preview** | Deploy en preview (Koios) | Demo completa en preview; `just test` en verde en CI |

## 6. Reutilización de contracts-library

| Pieza | Dónde | Uso en Carrot |
|---|---|---|
| **Settings** (`settings_typed`, precompilado en `@contracts-library/meshjs`) | on: `contracts_library/settings/utils.get_settings_datum`; off: `launchParts`, `proposeParts`, `applyParts`, `settingsTypedScript`, `SETTINGS_TOKEN_NAME` | Es la "plataforma": `PlatformConfig` (fees, `paused`) en `SettingsDatum.current` envuelto en `PlatformSettings`. Cambios con delay (`apply_delay`). Se generaliza el `off-chain/src/settings.ts` actual, que hoy maneja `pause_protocol` |
| **Authorization** | on: `contracts_library/authorization.is_authorized`; off: `authorizationParts` | Toda verificación de firma (organizador, dueño, staff) pasa por `is_authorized(VerificationKey(pkh), …)`. A futuro, organizadores multisig o DAO sin cambiar validadores (cambiando `pkh` por `Credential`) |
| **Withdraw-zero** | on: `contracts_library/withdraw_zero.accept_registration` + `is_authorized(Script(h), …)`; off: `authorizationParts` con `ScriptAuthorizer` | `escrow.Release`: cada UTxO solo comprueba que corra el withdraw del escrow, y el reparto se valida **una vez** por batch de 20–40 inputs. Sin esto, el costo es O(n²) y se pasa del presupuesto (X-5) |
| `settings/utils.expect_continuation` | on | Evaluado para las continuaciones de evento y lote. Requiere un `out_ix` en el redeemer y el documento no lo tiene, así que se usa un helper propio con la misma semántica |
| Upgradeability (`forward`), vesting, smart wallet, DAO | — | Fuera del MVP. Candidatos: upgradeability para migrar validadores, vesting para "pagar días antes con retención", smart wallet para el login social |

## Decisiones de diseño y ambigüedades del documento

Confirmadas para la Fase 0. **D-1 y D-2 cambian tipos on-chain y ya fueron aceptadas.**

| # | Tema | Documento | Decisión | Motivo |
|---|---|---|---|---|
| **D-1** | Policies | `AccionMinteoEvento` + `AccionMinteo`: dos policies | **Una policy por evento `E`** mintea EVENT, LOT, 222, 100 y VOUCHER (`MintAction`) | Con dos policies, la de entradas depende del hash de la de evento y el lote necesitaría el hash de la de entradas guardado en un datum que no se puede verificar on-chain. Un organizador malicioso podría apuntar a una policy propia y mintear entradas sin pagar. Con una sola, todo se valida contra `E` |
| **D-2** | Reembolso | `Reembolsar` paga a `DatumEscrow.comprador` (comprador primario) | `EscrowDatum.number`; `Refund` exige que la tx gaste un input con el 222 de ese número. **El reembolso sigue a la entrada** | Con el diseño del documento, si la entrada se revende y el evento se cancela, el vendedor cobra la reventa y además el reembolso, y el dueño actual pierde. Consecuencia: cada dueño reclama su reembolso (no hay batch de terceros) y no debe quemar la entrada antes de reclamarlo (el SDK lo impide) |
| D-3 | Staff ausente | L54 "se reparte entre staff y organizador según corresponda" / L95 "el organizador recibe el resto" | Su parte va al **organizador** | L95 y el comentario del datum son explícitos; es más simple y auditable |
| D-4 | Fees de reventa | L82 "al organizador y a la plataforma" / L84 "las cobra la plataforma" | **Pago directo** al organizador y a la plataforma en la misma tx | Trustless; L84 se lee como "las hace cumplir el contrato" |
| D-5 | `pausado` | "solo frena nuevas compras y nuevas publicaciones" | Frena `Buy`, `List` **y `BuyResale`** | Una reventa es una compra nueva. `Unlist`, `Withdraw`, `Redeem`, `Release`, `Refund`, `CloseLot` y `BurnTicket` nunca leen Settings |
| D-6 | `Cancel` | sin límite temporal | Solo **antes de `event_date`** | Evita que se cancele un evento que ya ocurrió y el staff se quede sin cobrar |
| D-7 | `Redeem` | owner + staff activo | Además: entrada no publicada, staff ≠ dueño, **una entrada por tx**, antes de `distribution_date` (del evento, no del datum de la entrada) | Doble satisfacción en el burn agregado de vouchers; autocanje; datums re-depositados |
| D-8 | Escrow | `monto` | La contabilidad usa el **valor del UTxO** | Un datum falso no puede inflar un reparto |
| D-9 | Metadata 100 | "inmutable" | El validador chequea solo la forma `Cip68Datum`; el contenido lo arma quien construye la compra | La autenticidad la dan `E` y el datum en el contrato de entradas. Los portales nunca validan una entrada por su metadata |
| D-10 | Nombres | "sale del número" | `label ++ ascii_decimal(n)` | Legible en exploradores; ≤ 32 bytes |
| D-11 | `CloseLot` | por lote | Varios lotes por tx (`LOT` quemado = lotes gastados) | UX del organizador |
| D-12 | Pagos a PKH | datums con PKH | Los validadores miran solo la credencial de pago; el SDK paga a la dirección registrada del usuario (base address) | Lace no muestra fondos en direcciones enterprise. Riesgo aceptado: quien arma la tx elige la parte de stake |
| D-13 | `Release` | 20–40 UTxOs por tx | Patrón withdraw-zero de contracts-library | Presupuesto de ejecución |
| D-14 | Ventana de venta | `Buy` depende del estado | Solo `status = OnSale`; el organizador corta ventas con `CloseLot` después de `event_date` | Fiel al documento |
| D-15 | Marca | El board dice "ZANAHORIA"; el doc, "Carrot" y app en inglés | UI "Carrot" con la identidad visual del board | Consistencia |
| D-16 | Tablas | Numeradas 1–5 y 7 (falta la 6) | L4 agrega `redemption_requests` (relay de co-firma). **Confirmar si faltaba otra** | — |
| D-17 | Settings | — | `apply_delay` corto (0 en devnet, ≤ 10 min en preview) | La pausa también espera el delay |
| D-18 | Staff 0 % | — | Permitido | Credencial de puerta o barra sin cobro |
| D-19 | UTxO del evento | no hay cierre | Su min-ADA queda bloqueado | Futuro `CloseEvent` |

## 7. Edge cases transversales

| # | Edge case | Mitigación | Línea |
|---|---|---|---|
| X-1 | Drift de encoding Aiken ↔ TS (orden de campos, índices de constructor, `Option`/`Bool`) | `spec/vectors/` afirmados en ambos lados; un cambio de tipo sin vector nuevo no pasa review | L1, L2, L3 |
| X-2 | `blueprint/plutus.json` ausente | El SDK lanza `BlueprintMissingError` con una indicación; los tests de contrato se saltean; el CLI no crashea | L3 |
| X-3 | Retirar el gift card rompe `off-chain` (`getBundledValidators` lanza si faltan sus títulos) | L3.1 elimina primero el gift card off-chain; recién después L1.2 borra `giftcard.ak` | L1, L3 |
| X-4 | Tamaño máximo de tx (16 384 bytes) | Validadores globales como **reference scripts** (deploy de L3.4). La policy por evento va inline o como reference script en el UTxO del evento (la continuación preserva `reference_script`). Assert de tamaño en cada builder | L3 |
| X-5 | Presupuesto de ejecución (`Release` con 40 inputs y 10 staff, `CreateEvent` con K=20) | Withdraw-zero; medir ExUnits en `aiken check` y en devnet; el tamaño de batch se ajusta solo | L1, L2, L3 |
| X-6 | Pagos menores al min-UTxO (fee fija chica, % de staff chico, fees de reventa) | Los validadores exigen `≥ monto` y no exigen salida si el monto es 0; el SDK completa hasta el min-UTxO y lo muestra en la cotización | todas |
| X-7 | Contención: dos compradores en el mismo lote; `MarkAbsent`/`Cancel`/`UpdateVouchers` gastan el UTxO del evento que las compras usan como referencia; un `apply` de Settings en vuelo | Errores tipados (`LotContention`, `StaleReference`) y reintento automático en otro lote o con referencias nuevas (N intentos) | L3, L4 |
| X-8 | Tiempo: POSIX ms vs slots, límites inclusivos o exclusivos, `before`/`after` con rangos infinitos, reloj local vs cadena | Semántica en §7.0 del spec; tests de borde exactos (t−1, t, t+1); validez calculada con `chainTime()` (ya existe en `off-chain/src/settings.ts`) | todas |
| X-9 | Doble satisfacción (una salida que satisface dos validadores) | Un lote por `Buy`, una entrada por `BuyResale` y por `Redeem`, agregación por PKH en `Release`, `Refund` atado a un número | L1, L2 |
| X-10 | Settings pausado o cerrado (el cierre es irreversible) | Invariante 6 del spec: ninguna acción que devuelve valor lee Settings. Test explícito por acción | L1, L2 |
| X-11 | PKH vs dirección (stake), direcciones enterprise que Lace no muestra | D-12; el SDK resuelve la dirección del usuario desde el backend o la wallet; rechaza compradores con dirección de script | L3, L4 |
| X-12 | Koios: lag de indexación después del submit, paginación, rate limit (429), rollbacks | `awaitTx` + polling; backoff; el indexador confirma con profundidad k; upserts idempotentes | L3, L4 |
| X-13 | UTxOs basura en direcciones de scripts (sin token, con un datum malformado) | Los validadores fallan si no está el token que autentica (quedan bloqueados, no son fondos del protocolo); los decoders estrictos los descartan | todas |
| X-14 | Precisión numérica en TS | `bigint` para lovelace y cantidades; en JSON viajan como string | L3, L4 |
| X-15 | Red equivocada (wallet en mainnet, app en preview) | Chequeo de `networkId` al conectar y antes de firmar | L3, L4 |
| X-16 | Wallets sociales (UTXOS): custodia de claves, soporte de `signData` | Spike en L4.3; si no hay `signData`, el login y el QR usan un flujo alternativo documentado | L3, L4 |

## 8. Estrategia de testing

| Nivel | Herramienta | Qué cubre | Dónde |
|---|---|---|---|
| Unit on-chain | `aiken check` | Una regla del spec = al menos un test positivo y uno negativo; tests de borde de tiempo; continuidad (valor, datum, dirección, reference script) | `on-chain/lib/carrot/**` |
| Property on-chain | `aiken check` (fuzz) | Fórmulas del §8 (suma de shares = total, particiones de lotes, caps), invariantes | L1, L2 |
| Composición on-chain | `aiken check` | Txs completas que hacen correr varios scripts a la vez (Buy = lot + policy; Refund = escrow + tickets + reference + policy) | L1, L2 |
| Vectores | Aiken + vitest | Bytes idénticos | `spec/vectors` |
| Unit off-chain | vitest | Codecs, fórmulas, selección de lotes, tamaño de batches, cotizaciones, QR | `off-chain`, `shared` |
| Integración | vitest + Yaci DevKit | Cada tx: happy path y rechazos del nodo con txs adulteradas (valida los validadores de punta a punta) | `off-chain/src/**/*.integration.test.ts` |
| API | Nest e2e + Postgres de test | Pipes Zod, auth, check-ins concurrentes, indexador | `backend/test` |
| UI | Playwright | Flujos de los 3 portales: con el mock (hasta M4) y en devnet (M4) | `web/e2e` |

`just test` (raíz) debe seguir terminando y componiendo: on-chain → shared → off-chain → backend → web → devnet. Los tests que requieren devnet o DB se saltean con un aviso si no están disponibles, igual que hoy `devnet/integration.test.mjs`.
