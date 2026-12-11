# L3: Off-chain · SDK del protocolo (MeshJS)

**Rama:** `feat/l3-offchain-sdk` · **Componentes:** `off-chain/` (MeshJS, TypeScript) y `shared/src/domain` · **Spec:** [`spec/carrot.md`](../../spec/carrot.md) (entero) · **Plan general:** [README](README.md)

## Alcance

| Produce | Para |
|---|---|
| `shared/src/domain`: tipos TS de dominio, schemas Zod con las reglas del spec, constantes, la interfaz `CarrotClient` | L4 |
| `createMockCarrotClient()` (en memoria, mismas reglas de negocio) | L4 hasta M4 |
| `off-chain/src/carrot/**`: codecs, registro de scripts, deploy, plataforma (Settings), builders de **todas** las txs del §9, queries, QR | L4, terceros (compra "por fuera del portal") |
| CLI (`just -f off-chain/Justfile <cmd>`) para deploy y operación | todos (demo y debugging) |
| E2E en devnet del ciclo completo | L1, L2 (validan sus contratos) |

**Consume:** `blueprint/plutus.json` (L1, L2), `spec/vectors/*.json` (L1, L2), `.env` (devnet).

**No toca:** `on-chain/`, `backend/`, `web/`, `shared/src/api`.

**Reutiliza:** `off-chain/src/settings.ts` (Settings con `@contracts-library/meshjs`, `chainTime`, `decodeSettings`), `off-chain/src/node.ts` (provider compartido con la wallet y resolución de red), el patrón de "parts" de Mesh 2 (`TxBuilder.build(parts, { payer })`) de `off-chain/src/contract.ts`, y `scripts/bundle-blueprint.mjs`.

### Interfaz `CarrotClient` (borrador para L3.1; los nombres son contrato con L4)

```ts
interface CarrotClient {
  // queries
  getPlatformConfig(): Promise<PlatformConfig>;
  listEvents(): Promise<EventView[]>;
  getEvent(eventPolicy: string): Promise<EventView | null>;        // incluye lots y soldCount = Σ lots
  getStaffView(eventPolicy: string, pkh: string): Promise<StaffView | null>;
  getTicketsByOwner(pkh: string): Promise<TicketView[]>;
  getTicket(eventPolicy: string, number: number): Promise<TicketView | null>;
  getListedTickets(eventPolicy: string): Promise<TicketView[]>;
  quoteBuy(eventPolicy: string): Promise<BuyQuote>;                // precio + "costo de gestión" (un solo monto)
  quoteResale(eventPolicy: string, number: number): Promise<ResaleQuote>;
  // transacciones: devuelven la tx SIN firmar + un resumen legible
  createEvent(input: CreateEventInput): Promise<TxPlan & { eventPolicy: string }>;
  buyTicket(eventPolicy: string, buyer: Party): Promise<TxPlan & { number: number }>;
  markAbsent(eventPolicy: string, staffPkh: string): Promise<TxPlan>;
  cancelEvent(eventPolicy: string): Promise<TxPlan>;
  distribute(eventPolicy: string): Promise<TxPlan>;
  releaseNextBatch(eventPolicy: string): Promise<TxPlan | null>;   // null = escrow vacío
  closeLots(eventPolicy: string): Promise<TxPlan>;
  listTicket(eventPolicy: string, number: number, price: bigint): Promise<TxPlan>;
  unlistTicket(eventPolicy: string, number: number): Promise<TxPlan>;
  buyResale(eventPolicy: string, number: number, buyer: Party): Promise<TxPlan>;
  buildRedeem(eventPolicy: string, number: number, amount: number, staffPkh: string): Promise<TxPlan>; // 2 firmantes
  withdrawTicket(eventPolicy: string, number: number): Promise<TxPlan>;
  burnTicket(eventPolicy: string, number: number): Promise<TxPlan>;
  claimRefund(eventPolicy: string, number: number): Promise<TxPlan>; // refund + withdraw (+ burn opcional)
  submit(signedTxHex: string): Promise<string>;
  // QR
  createTicketQr(signer: DataSigner, eventPolicy: string, number: number): Promise<string>;
  verifyTicketQr(payload: string, opts: { now: number; maxAgeMs: number; skewMs: number }): Promise<QrCheck>;
}
```

## Steps

Ciclo por step: **Red → Green → Verificación → PR**. Comandos: `just test-off-chain` (vitest), `just -f devnet/Justfile dev` (devnet persistente que escribe `.env`), `just test-integration`.

### L3.0: Preparación
- Node ≥ 22, `just`, Yaci DevKit (`npm i -g @bloxbean/yaci-devkit`) y Docker si hace falta.
- Correr el flujo actual del gift card en devnet (`settings-init`, `create`, `redeem`) para entender Mesh 2 y la Settings de contracts-library.
- Leer el spec entero, en especial §6, §8 y §9.
- Dependencias propuestas para F0.0: `zod` (shared), `fast-check` (property tests, opcional). Las demás ya están: `@meshsdk/core@2.0.1` (trae `@meshsdk/provider` con `KoiosProvider`), `@contracts-library/meshjs@0.2.0`, `vitest`.
- **Verificación:** `just test-off-chain` y `just test-integration` en verde en tu máquina.

### L3.1: `shared/` + mock + retiro del gift card off-chain (Fase 0, día 1)
- **Red:**
  - `shared/src/domain/*.test.ts`: los schemas Zod aceptan los ejemplos del spec y rechazan cada regla de `CreateEvent` (precio < 2 ADA, más de 10 de staff, Σ % > 100, PKH duplicado, K fuera de rango, fechas invertidas, vouchers < 0).
  - Test de tipos: el mock implementa `CarrotClient`.
  - Tests del mock: compra hasta agotar → `SoldOutError`; reventa por encima del tope → error; canje con la entrada publicada → error.
- **Green:**
  - `shared/` con `package.json`, `tsconfig` y `Justfile` (`build`/`test`/`clean`).
  - `shared/src/domain/{types,schemas,constants,client,errors}.ts`. `bigint` para montos (X-14).
  - `off-chain` exporta `createMockCarrotClient()` y depende de `shared` vía `file:../shared`.
  - Eliminar el gift card off-chain (`contract.ts`, los comandos `create`/`redeem` del CLI y sus tests) conservando `settings.ts`, `node.ts` y `bundle-blueprint.mjs`. El módulo de scripts tolera que falten validadores (X-2, X-3).
- **Verificación:** `just build && just test` en verde **con** y **sin** `blueprint/plutus.json`.
- **PR:** "shared: domain types, zod schemas, CarrotClient + mock; remove giftcard off-chain". Reviewer: L4. Avisar a L1 que ya puede borrar `giftcard.ak`.

### L3.2: Codecs (datums y redeemers)
- **Red** (`off-chain/src/carrot/codec.test.ts`):
  - Para cada vector de `spec/vectors/*.json`: `encodeX(value)` → el mismo CBOR hex.
  - `decodeX(cbor)` → el mismo valor.
  - Los decoders estrictos rechazan: índice de constructor erróneo, campos de más o de menos, bytes de largo incorrecto (PKH ≠ 28), negativos donde no corresponde.
  - Property de ida y vuelta (fast-check si se aprobó).
- **Green:** `codec.ts` con `mConStr*` de Mesh para `EventDatum`, `LotDatum`, `TicketDatum`, `EscrowDatum`, `PlatformSettings`, `Cip68Datum`, `Currency` y todos los redeemers.
- **Verificación:** `just test-off-chain`. Si algún vector difiere, abrir un issue a L1/L2: **no** se "arregla" el vector.
- **PR:** "off-chain: codecs + vector tests".

### L3.3: Registro de scripts y deployment
- **Red:**
  - Test de contrato del blueprint (se saltea con aviso si no hay blueprint): existen los títulos del §6 con sus parámetros en orden.
  - `resolveScripts(blueprint, deployment)` aplica los parámetros en el orden del §6 y es determinista (mismo input → mismos hashes).
  - Direcciones canónicas sin stake con el `networkId` correcto.
  - `eventPolicyFor(seed)` cambia con el seed.
  - `BlueprintMissingError` cuando falta el blueprint.
- **Green:**
  - `scripts.ts`: `applyParamsToScript`, `resolveScriptHash`, `serializePlutusScript`.
  - `deployment.ts`: lee y escribe `carrot.deployment.json` (red, `SettingsDeployment`, UTxOs de reference scripts, flag de stake del escrow registrado). Generaliza `saveDeployment` de `node.ts`.
- **Verificación:** `just test-off-chain` con y sin blueprint.
- **PR:** "off-chain: script registry + deployment file".

### L3.4: Plataforma y deploy (Settings + reference scripts + stake del escrow)
- **Red** (integración en devnet):
  - `launchPlatform(config)` crea Settings con `PlatformSettings`; `getPlatformConfig()` la lee.
  - `proposeConfig` + `applyConfig` cambian `fee_bp` y `paused`; aplicar antes del delay falla.
  - `deployReferenceScripts()` deja un UTxO por validador global con su `reference_script`.
  - `registerEscrowStake()` registra la credencial (el `publish` del escrow aprueba).
  - Correr el deploy dos veces es idempotente: lee el deployment y no duplica.
- **Green:**
  - `platform.ts`, generalizando `off-chain/src/settings.ts` de `pause_protocol` a `PlatformConfig` (con `launchParts`, `proposeParts`, `applyParts`, `settingsTypedScript`).
  - `deploy.ts`.
  - Comandos del CLI: `deploy`, `platform-propose`, `platform-apply`, `pause`, `unpause`, `platform`.
- **Verificación:** `just -f devnet/Justfile dev` (en otra terminal) + `just -f off-chain/Justfile deploy` + `just -f off-chain/Justfile platform`, que muestra la config. Tests de integración en verde.
- **PR:** "off-chain: platform settings + deploy".

### L3.5: Fórmulas compartidas y cotizaciones
- **Red:**
  - Vectores del §8: `lotRanges(25, 10)`, `lotRanges(3, 3)`, `lotRanges(1, 1)`, `defaultLotCount`, `maxPrice`, `platformFee`, `resaleFees`, `releaseShares` (con ausentes y con redondeo), nombres de tokens (iguales a los vectores de L2.1).
  - `quoteBuy` = `platformFee` + min-UTxO de las salidas de la entrada y del 100 + padding de la fee hasta el min-UTxO.
- **Green:** `formulas.ts` (sin dependencias de red) y `quote.ts` (min-UTxO con los parámetros de protocolo de Mesh).
- **Verificación:** `just test-off-chain`.
- **PR:** "off-chain: shared formulas and quotes".

### L3.6: Queries y proveedor
- **Red:**
  - Unit con fixtures de UTxOs: `getEvent` arma `EventView` con lotes y `soldCount = Σ sold`.
  - Se ignoran los UTxOs basura (sin token o con datum inválido, X-13).
  - `getTicketsByOwner` filtra por `owner`.
  - `getListedTickets`.
  - Una entrada cuyo datum no coincide con su evento (`resale_close ≠ event_date`, etc.) queda marcada `suspicious` (EC-L2-14).
- **Green:**
  - `queries.ts` sobre `IFetcher`.
  - `provider.ts`: con `INDEXER_URL` en `.env` usa el proveedor Blockfrost-compatible de Yaci (como hoy); si está vacío, `KoiosProvider` público de la red de `CARDANO_NETWORK` (golden rule 3).
  - Backoff ante 429 y paginación.
- **Verificación:** `just test-off-chain`; smoke en devnet (`just -f off-chain/Justfile events`).
- **PR:** "off-chain: queries + provider selection".

### L3.7: `createEvent`
- **Red:**
  - Unit: validación Zod de entrada; elige un seed de sólo ADA que no sea la colateral; arma las salidas de los lotes en el orden de sus rangos.
  - Integración (necesita L1.3): el evento se crea; hay K lotes que decodifican y cubren `1..max`; `soldCount = 0`.
  - Rechazos del nodo con txs adulteradas: rangos con un hueco; precio < 2 ADA (se saltea la validación Zod para el test).
- **Green:** `tx/createEvent.ts`. Decidir si la policy del evento viaja inline o como reference script en el UTxO del evento (X-4: medir).
- **Verificación:** tests de integración en verde; el tamaño de la tx queda registrado.
- **PR:** "off-chain: createEvent".

### L3.8: `buyTicket` (M1)
- **Red:**
  - Unit: elige un lote al azar entre los que tienen cupo; `n = first + sold`; el costo de gestión es igual a la suma de componentes; el comprador debe tener dirección de clave (no de script).
  - Integración (necesita L1.5 y L2.2):
    - Compra feliz.
    - Comprar hasta agotar con max=3, K=3; la cuarta compra da `SoldOutError`.
    - Dos wallets compran en paralelo: una reintenta en otro lote.
    - Con `paused`, `PlatformPaused`.
    - Ref del evento viejo después de un `markAbsent`: rebuild automático.
    - Txs adulteradas (número incorrecto, fee 1 lovelace menor, entrada a otra dirección, dos lotes): el nodo las rechaza.
- **Green:** `tx/buyTicket.ts` con reintento acotado (`maxAttempts`) y errores tipados (X-7). La metadata CIP-68 del 100 se arma desde los datos de display (L4) o con un nombre por defecto.
- **Verificación:** tests de integración en verde. **Hito M1** junto con L1 y L2.
- **PR:** "off-chain: buyTicket + quote + retry".

### L3.9: Administración del evento
- **Red** (integración, necesita L1.4 y L1.6):
  - `markAbsent`, `cancelEvent`, `distribute`, `closeLots` (varios en una tx) y `updateVouchers` (stretch) en sus caminos felices.
  - Negativos: `distribute` antes de la fecha; `cancel` después de `event_date`; `closeLots` sin condición.
  - Fechas relativas a `chainTime()` con offsets cortos y espera hasta que la cadena pase el borde (X-8).
- **Green:** `tx/eventAdmin.ts`.
- **Verificación:** integración en verde.
- **PR:** "off-chain: event admin txs".

### L3.10: Reventa (`list`, `unlist`, `buyResale`)
- **Red** (integración, necesita L2.4 y L2.5):
  - Publicar; re-publicar a otro precio; despublicar (también en pausa).
  - Comprar en reventa: el vendedor, el organizador y la plataforma reciben lo esperado (fees sobre el precio **original**, completadas hasta el min-UTxO).
  - Precio 0 (transferencia).
  - Rechazos: por encima del tope; después de `resale_close`.
- **Green:** `tx/resale.ts` y `quoteResale`.
- **Verificación:** integración en verde.
- **PR:** "off-chain: resale txs".

### L3.11: Canje (2 firmantes), retiro, quema y reembolso
- **Red** (integración, necesita L2.6, L2.7 y L2.9):
  - `buildRedeem`: la tx exige dos firmas; el dueño firma parcial, el staff firma parcial, se envía. Con una sola firma, el nodo la rechaza. Si el ref del evento cambia entre firmas, error `StaleReference`.
  - `withdrawTicket` después de la fecha.
  - `burnTicket` recupera el min-ADA de los dos UTxOs.
  - `claimRefund` con el evento cancelado y una entrada revendida: cobra el nuevo dueño.
  - `burnTicket` con el evento cancelado y el escrow sin reclamar → `RefundPending` (EC-L2-16).
- **Green:** `tx/tickets.ts`. Helpers de firma parcial y merge de witnesses. El CBOR sin firmar se devuelve para el relay de L4.
- **Verificación:** integración en verde. **Hito M2** (junto con L3.13).
- **PR:** "off-chain: redeem/withdraw/burn/refund".

### L3.12: `Release` por batches (M3)
- **Red:**
  - Unit `planBatches(utxos, staff, minUtxo, maxInputs)`:
    - Agrupa por evento y descarta basura.
    - El tamaño de batch garantiza que la share más chica sea ≥ min-UTxO, o calcula el padding.
    - Último batch chico.
    - Los montos coinciden con `releaseShares`.
  - Integración (necesita L2.8): 45 compras → `distribute` → `releaseNextBatch` hasta `null`; la suma recibida por cada parte coincide con la fórmula sobre el total; con 2 ausentes, el organizador recibe su parte; sin el stake del escrow registrado, error claro.
- **Green:** `tx/release.ts` con withdraw-zero vía `authorizationParts` de `@contracts-library/meshjs` (`ScriptAuthorizer` con el reference script del escrow y redeemer `Release`). Si la evaluación supera el presupuesto, reduce el batch.
- **Verificación:** integración en verde. **Hito M3** junto con L1 y L2.
- **PR:** "off-chain: escrow release batches".

### L3.13: QR firmado (CIP-8)
- **Red:**
  - QR válido.
  - Expirado (`ts` + `maxAgeMs` < now).
  - Del futuro más allá de `skewMs`.
  - Firmado por alguien que no es el `owner`.
  - Número o evento adulterado.
  - Payload malformado o demasiado grande.
- **Green:**
  - `qr.ts`: payload compacto `{v, e, n, ts}` firmado con `signData` (CIP-30) → `base64url(cbor{payload, signature, key})`.
  - `verifyTicketQr` usa `checkSignature` de Mesh, deriva el PKH de la key y lo compara con `TicketDatum.owner` (consultado o desde un snapshot).
  - Antireplay: lo resuelve L4 con `check_ins`.
- **Verificación:** `just test-off-chain`.
- **PR:** "off-chain: signed ticket QR".

### L3.14: SDK real para L4 y E2E del ciclo completo (M4)
- **Red:** `off-chain/src/carrot/lifecycle.integration.test.ts`: plataforma → evento → compras → reventa → canje → distribute → release → withdraw → burn, y un segundo evento: cancel → refund → closeLots. Extender `devnet/integration.test.mjs` para que corra este smoke cuando hay devnet.
- **Green:** `createCarrotClient({ provider, wallet, network, deployment })`, que implementa `CarrotClient` con todo lo anterior y pasa los mismos tests de contrato que el mock.
- **Verificación:** `just test-integration` en verde con devnet; L4 cambia el mock por el cliente real.
- **PR:** "off-chain: real CarrotClient + lifecycle E2E".

## Edge cases (L3)

| # | Caso | Tratamiento / test |
|---|---|---|
| EC-L3-01 | Blueprint ausente | `BlueprintMissingError` con una indicación (`just build-on-chain`); los tests de contrato se saltean |
| EC-L3-02 | Vectores que no coinciden | Falla CI; se discute en un PR de contrato; nunca se edita el vector para que pase |
| EC-L3-03 | Parámetros aplicados en otro orden → hashes distintos | Test de determinismo + test de contrato del blueprint |
| EC-L3-04 | Tx > 16 KB | Reference scripts; assert de tamaño < 15 KB en cada builder |
| EC-L3-05 | ExUnits insuficientes en `Release` o `createEvent` | Evaluación previa con Mesh; batch adaptativo |
| EC-L3-06 | Montos < min-UTxO (fees, shares, reventa) | Padding calculado y mostrado en la cotización; salida omitida si el monto es 0 |
| EC-L3-07 | Lote ya gastado, ref del evento gastado, `apply` de Settings en vuelo | Errores tipados + rebuild con otro lote o refs frescas, N intentos |
| EC-L3-08 | Lotes agotados pero indexador atrasado | Se decide con el datum (`sold`), no con el cache; `SoldOutError` cuando todos están llenos |
| EC-L3-09 | UTxO no visible justo después del submit; cache de 10 s de `MeshWallet` | `awaitTx` + polling; provider compartido con la wallet (ver la nota del `off-chain/Justfile`) |
| EC-L3-10 | Validez con el reloj local vs la cadena; devnet con slots de 1 s | `chainTime()`; esperar a que la cadena pase la fecha en los tests |
| EC-L3-11 | Koios: paginación, 429, mainnet vs preview | Backoff exponencial, `limit`/`offset`, URL según `CARDANO_NETWORK` |
| EC-L3-12 | UTxOs basura en direcciones de scripts | Decoders estrictos + exigir el token que autentica |
| EC-L3-13 | Seed de `createEvent` usado como colateral o ya gastado en un reintento | Elegir un seed de sólo ADA que no sea colateral; refrescar UTxOs por intento |
| EC-L3-14 | Wallet sin colateral (wallets sociales) | Detectar y guiar (crear una colateral de 5 ADA) |
| EC-L3-15 | Canje con 2 firmantes: TTL vencido o refs cambiadas entre firmas | TTL corto, verificación del hash del body antes de la segunda firma, `StaleReference` |
| EC-L3-16 | QR: desfase de relojes, replay dentro de la ventana, wallets sin `signData` | `skewMs` configurable; antireplay en L4; error `SignDataUnsupported` |
| EC-L3-17 | Quemar la entrada con un reembolso pendiente | Guard `RefundPending` (EC-L2-16) |
| EC-L3-18 | Precisión de lovelace | `bigint` de punta a punta; strings en JSON |
| EC-L3-19 | Comprador con dirección de script o de otra red | Validación de la dirección y del `networkId` (X-11, X-15) |
| EC-L3-20 | Entradas con datum inconsistente con su evento (re-depósito) | Marcadas `suspicious` y excluidas de `getListedTickets` |
| EC-L3-21 | `settings.json` del gift card en máquinas de devs | La migración del deployment lo ignora o lo convierte; documentado en el PR de L3.4 |

## Definition of Done
- [ ] Cada tx del §9 tiene un builder, un test de integración feliz y al menos un rechazo del nodo con una tx adulterada.
- [ ] Vectores de L1 y L2 afirmados; fórmulas del §8 cubiertas por vectores.
- [ ] `createCarrotClient` y el mock pasan la misma suite de contrato de `CarrotClient`.
- [ ] El CLI permite la demo completa en devnet; `just test` en verde con y sin devnet o blueprint.
- [ ] M1–M4 verificados.
