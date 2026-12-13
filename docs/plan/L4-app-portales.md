# L4: Off-chain · app (backend Nest + web Next.js + Postgres)

**Rama:** `feat/l4-app-portals` · **Componentes:** `backend/`, `web/`, `shared/src/api`, CI · **Fuentes:** documento de diseño (funcionalidades, tablas off-chain), [`spec/carrot.md`](../../spec/carrot.md) (para entender qué valida la cadena), identidad visual [`docs/identidad.jpeg`](../identidad.jpeg) · **Plan general:** [README](README.md)

## Alcance

| Produce | Para |
|---|---|
| `backend/`: API Nest con **pipe Zod global** (todos los endpoints validan), Postgres con las tablas del documento, auth con wallet, eventos y staff, indexador de `tickets`, check-ins, relay de co-firma de canjes | web |
| `web/`: portal de participantes, portal del organizador y de admin de plataforma, app de staff (escáner QR, canje) | usuarios finales |
| `shared/src/api`: DTOs y schemas Zod de request/response compartidos por backend y web | backend, web |
| CI (GitHub Actions): `just build && just test` en cada PR | todos |

**Consume:** `shared/src/domain` y `CarrotClient` (L3): el mock hasta M4 y después `createCarrotClient`.

**No toca:** `on-chain/`, `off-chain/`, `shared/src/domain` (los cambios se piden a L3).

**Principio:** la cadena es la verdad. La DB guarda solo datos de display, índices e historial, y estado operativo (nonces, check-ins, relay). Nada de lo que valida un contrato se decide solo en la DB.

## Identidad visual (de `docs/identidad.jpeg`)

- **Paleta:** Vermilion Carrot `#E84A27`, Ultramarine Blue `#1A369C`, Mustard Yellow `#E3A814`, Charcoal Black `#1A1A1A`, Off-white Canvas `#F6F3EB`. Definir los colores como tokens CSS (`--carrot-vermilion`, …) con variante oscura.
- **Estilo:** Bauhaus / constructivista plano, con geometría de círculos, triángulos y diagonales, bordes negros gruesos y retícula visible.
- **Tipografía:** una geométrica bold para títulos y números (familia "Bauhaus") y una mono para datos on-chain (hashes, contratos, montos). Elegir de Google Fonts en F0.0.
- **Símbolos del board:** ticket minteado, split al staff, validador (ojo) y credencial encriptada (candado) como íconos de cada flujo.
- **Marca:** la UI dice **Carrot** (D-15) y la app está en inglés.

## Steps

Ciclo por step: **Red → Green → Verificación → PR**. Comandos: `just -f backend/Justfile test`, `just -f web/Justfile test`, `just test`.

### L4.0: Preparación y decisiones
- Leer el documento de diseño (portales, tablas, login, QR, on-ramp) y el README del plan (D-15, D-16, X-11, X-12, X-14 a X-16).
- Decidir con el equipo en F0.0 (y documentarlo en el PR de L4.1):
  - ORM: Drizzle + `drizzle-zod` (recomendado) o Prisma.
  - Postgres local con Docker.
  - Sesión con JWT en cookie httpOnly.
  - Escáner: `@zxing/browser` o `html5-qrcode`.
  - Generador de QR: `qrcode`.
  - Data fetching: `@tanstack/react-query`.
  - Estilos: Tailwind o CSS modules.
- Dependencias propuestas para F0.0:
  - backend: `@nestjs/*`, `zod`, `nestjs-zod` (o un pipe propio), `pg`, `drizzle-orm`, `drizzle-kit`, `jose`, `@meshsdk/core` (verificación de firmas).
  - web: `next`, `react`, `@meshsdk/react`, `@utxos/sdk` (login social), `@tanstack/react-query`, `qrcode`, `@zxing/browser`, `@playwright/test`.
- **Spikes de un día** (resultado escrito en el issue):
  1. `@utxos/sdk`: ¿genera wallet en preview?, ¿soporta `signData`?, modelo de custodia (X-16).
  2. On-ramp "TransferFI": ¿cuál es exactamente el proveedor?, ¿hay sandbox o testnet?, ¿cómo confirma (webhook o polling)?

### L4.1: Scaffold (Fase 0, día 1)
- **Red:**
  - e2e del backend: `POST /health/echo` con un body inválido → 400 con detalle Zod; con uno válido → 200.
  - **Test de cobertura de validación:** recorre las rutas registradas en Nest y falla si alguna no declara un schema Zod (requisito del documento: "pipeline en todas las API").
  - Web: un test de render de la home y `next build` en verde.
- **Green:**
  - `backend/` (Nest con `ZodValidationPipe` global) y `web/` (Next.js App Router con los tokens de la identidad y un layout base).
  - `shared/src/api` con los primeros DTOs.
  - Un `Justfile` por componente con `build`/`test`/`clean` y `dev` (opcional, no agregado).
  - `Justfile` raíz con el orden on-chain → shared → off-chain → backend → web.
  - `.github/workflows/ci.yml` con `just build && just test`.
- **Verificación:** `just build && just test` en verde localmente y en CI.
- **PR:** "app: backend/web scaffold + CI".

### L4.2: Esquema de DB y migraciones
- **Red** (tests contra una Postgres de test):
  - Las migraciones suben y bajan.
  - Constraints:
    - `users.wallet_pkh` y `wallet_address` únicos.
    - `email` único solo cuando está verificado (`email_verified`); los no verificados se pueden repetir (EC-L4-20).
    - `check_ins` con PK (`event_policy`, `ticket_number`): un segundo insert falla.
    - `tickets.status` es un enum (`locked`, `listed`, `resold`, `retired`, `burned`).
    - `auth_nonces.expires_at` es obligatorio.
- **Green:**
  - Las 6 tablas del documento (`users`, `auth_nonces`, `events`, `staff_profiles`, `check_ins`, `tickets`).
  - **Más** `redemption_requests` (id, event_policy, ticket_number, owner_pkh, staff_pkh, unsigned_tx, owner_witness, status, expires_at) para el relay de canjes (D-16: confirmar si faltaba otra tabla 6).
  - `indexer_cursor` para el indexador.
  - Índices por `owner_pkh` y `event_policy`.
- **Verificación:** `just -f backend/Justfile test`.
- **PR:** "backend: schema + migrations".

### L4.3: Auth con wallet (extensión y social)
- **Red** (e2e):
  - `POST /auth/nonce {address}` → nonce de 5 minutos.
  - `POST /auth/verify` con una firma válida (fixture firmada con `MeshWallet`) → cookie de sesión y upsert del user.
  - Casos que fallan:
    - Nonce reusado → 401.
    - Nonce vencido → 401.
    - Firma de otra dirección → 401.
    - El PKH de la key no coincide con la dirección → 401.
    - Dos verify concurrentes del mismo nonce: exactamente uno gana (`UPDATE … WHERE used = false RETURNING`).
    - Login social con un email que ya usó otra wallet → 200: el email se guarda sin verificar, no bloquea al dueño real y no se puede buscar (EC-L4-20).
  - `GET /me` con y sin sesión.
- **Green:**
  - `AuthModule`. El mensaje firmado incluye dominio, nonce y expiración.
  - La firma se verifica con `checkSignature` de Mesh (o con el verificador de L3.13).
  - Se deriva `wallet_pkh` de la dirección.
  - `login_type` puede ser `social` o `extension`.
- **Verificación:** `just -f backend/Justfile test`.
- **PR:** "backend: wallet auth".

### L4.4: Eventos y perfiles de staff
- **Red** (e2e con el mock de `CarrotClient`):
  - `POST /events` (después de la tx de creación): falla si el evento no existe on-chain, si el organizador on-chain ≠ el PKH de la sesión, o si ya existe.
  - `GET /events` y `GET /events/:policy` combinan display (DB) y estado on-chain (lotes, vendidas, estado, fechas).
  - `PUT /events/:policy/staff/:pkh`: lo puede usar solo el organizador; el PKH debe estar en el staff on-chain.
  - `GET /events/:policy/staff/me` → `StaffView` (fecha, si está activo, cuánto cobra, cuántas entradas se vendieron).
- **Green:** `EventsModule` y `StaffModule`. `CarrotClient` se inyecta por DI (mock en tests y hasta M4, real después).
- **Verificación:** `just -f backend/Justfile test`.
- **PR:** "backend: events + staff profiles".

### L4.5: Indexador de `tickets` e historial
- **Red:**
  - Con fixtures de txs (mint, list, resale, redeem, withdraw, burn), el indexador produce las filas esperadas y el `status` correcto según el redeemer.
  - Es idempotente (reprocesar no duplica).
  - Persiste el cursor (sobrevive reinicios).
  - Solo procesa bloques con k confirmaciones (rollbacks, X-12).
  - `GET /me/tickets` devuelve las entradas vigentes (desde la cadena vía `getTicketsByOwner`) más el historial (tabla), incluidas las retiradas, revendidas y quemadas.
- **Green:** worker en el backend que hace polling a Koios/Yaci con los decoders de L3 y backoff ante 429.
- **Verificación:** `just -f backend/Justfile test`.
- **PR:** "backend: tickets indexer + history".

### L4.6: Check-ins y relay de canje
- **Red:**
  - `POST /events/:policy/check-ins {qr}`:
    - QR válido de un staff activo → 201.
    - Mismo QR o misma entrada otra vez → 409 "already used".
    - Dos scans concurrentes → exactamente un 201.
    - Staff ausente o ajeno al evento → 403.
    - QR vencido o de otro evento → 400.
    - El firmante del QR no es el dueño actual → 400.
  - Sync offline (`POST …/check-ins/batch`): reporta los conflictos.
  - Relay:
    - El dueño crea `redemption_request` con la tx sin firmar y su witness.
    - El staff la obtiene, firma y envía.
    - Vencida → 410.
    - Si el body de la tx cambió entre firmas → 409.
    - Solo el staff indicado puede tomarla.
- **Green:** `CheckInsModule` (verifica con `verifyTicketQr` de L3) y `RedemptionsModule`.
- **Verificación:** `just -f backend/Justfile test`.
- **PR:** "backend: check-ins + redemption relay".

### L4.7: Web · login y portal de participantes
- **Red** (Playwright con el mock y la wallet simulada):
  - Login con extensión (CIP-30): firma del nonce, sesión creada.
  - Login social (UTXOS): flujo del spike.
  - Wallet en otra red → aviso (X-15).
  - Listado y detalle del evento: precio, costo de gestión (**un solo monto**), vendidas/máximo.
  - Compra:
    - Cotización, firma y confirmación.
    - Si el usuario rechaza la firma → mensaje y se puede reintentar.
    - Contención → reintento automático visible.
    - Agotado o en pausa → estado claro.
  - "Mis entradas": vigentes e historial.
- **Green:** rutas `/`, `/events/[policy]`, `/me/tickets`. `WalletProvider` (con `@meshsdk/react` y UTXOS).
- **Verificación:** `just -f web/Justfile test`.
- **PR:** "web: login + participant portal".

### L4.8: Web · acciones sobre la entrada
- **Red** (Playwright):
  - QR en pantalla que se renueva cada N segundos con cuenta regresiva.
  - Publicar con precio ≤ tope (validación en vivo); despublicar.
  - Comprar en reventa con el desglose de fees.
  - Retirar (solo después de la fecha o si se canceló).
  - Quemar (bloqueado si hay un reembolso pendiente).
  - Reclamar el reembolso.
  - Iniciar un canje: crea la solicitud y muestra el código para el staff.
- **Green:** `/me/tickets/[policy]/[number]`.
- **Verificación:** `just -f web/Justfile test`.
- **PR:** "web: ticket actions + QR".

### L4.9: Web · organizador y admin de plataforma
- **Red** (Playwright):
  - Crear evento con validación Zod en vivo (precio ≥ 2 ADA, Σ % ≤ 100, ≤ 10 de staff, fechas, K por defecto).
  - Al confirmar la tx se registra la metadata en `POST /events`.
  - Gestión del staff: nombres y roles; marcar ausente (deshabilitado después de `distribution_date`).
  - Cancelar (deshabilitado después de `event_date`, con un aviso de las consecuencias).
  - Repartir y liberar batches con barra de progreso hasta vaciar el escrow.
  - Cerrar lotes.
  - Admin: ver la config, proponer y aplicar cambios (mostrando `next_apply`), pausar y reanudar.
- **Green:** `/organizer`, `/organizer/new`, `/organizer/[policy]`, `/admin`.
- **Verificación:** `just -f web/Justfile test`.
- **PR:** "web: organizer + platform admin".

### L4.10: Web · app de staff
- **Red** (Playwright con cámara simulada):
  - Info del evento: fecha, activo/ausente, cuánto cobra, vendidas.
  - Escanear QR → verde, rojo ("already used", expirado, no es el dueño) o amarillo (sin conexión, quedó en cola).
  - Snapshot de dueños al empezar el evento: la reventa cierra en `event_date`, así que los dueños no cambian durante el evento.
  - Canje: tomar la solicitud, ver la cantidad, firmar y enviar; vouchers restantes actualizados.
- **Green:** `/staff/[policy]` (pensado como PWA para celular; la cámara requiere HTTPS).
- **Verificación:** `just -f web/Justfile test`.
- **PR:** "web: staff app".

### L4.11: On-ramp (TransferFI) para wallets sociales
- **Red:** el botón "Add funds" abre el widget con la dirección de la wallet social; la confirmación (webhook o polling) actualiza el saldo; en testnet usa el sandbox o un mock.
- **Green:** según el spike de L4.0.
- **Verificación:** test e2e con el mock y prueba manual en sandbox.
- **PR:** "web: on-ramp".

### L4.12: Integración con el SDK real y preview (M4, M5)
- Cambiar el mock por `createCarrotClient` (L3.14) por configuración.
- Playwright en devnet: login → compra → QR → check-in → canje → distribute → release → withdraw.
- Después, deploy en preview con Koios.
- **Verificación:** hitos M4 y M5 del README.

## Edge cases (L4)

| # | Caso | Tratamiento / test |
|---|---|---|
| EC-L4-01 | Endpoint sin validación | Pipe global + test que recorre las rutas (L4.1) |
| EC-L4-02 | Replay, vencimiento o uso concurrente de nonces | `UPDATE … WHERE used = false AND expires_at > now() RETURNING` |
| EC-L4-03 | La misma wallet entra por login social y por extensión | `wallet_pkh` único → se vincula al user existente; el email puede ser nulo |
| EC-L4-04 | Metadata registrada antes de confirmar la tx, o filas huérfanas | `POST /events` verifica on-chain; un job limpia los pendientes viejos |
| EC-L4-05 | Perfil de staff para un PKH que no está en el staff on-chain | 422 |
| EC-L4-06 | Doble scan concurrente, staff ausente, QR de otro evento, sin conexión | PK de `check_ins`, chequeo on-chain del staff, cola offline con resolución de conflictos |
| EC-L4-07 | Rollbacks, duplicados y reinicios del indexador | k confirmaciones, upsert idempotente, cursor persistido |
| EC-L4-08 | Estado de historial mal inferido | Clasificar comparando quién tenía la entrada (token 222 y datum) antes y después de la tx, no por heurística de montos |
| EC-L4-09 | El usuario rechaza la firma, wallet bloqueada, red equivocada, sin colateral o sin fondos | Errores tipados de L3 con mensajes y acciones (cargar fondos, crear colateral) |
| EC-L4-10 | Login social (UTXOS) sin `signData` o con latencia al crear la wallet | Resultado del spike; fallback documentado |
| EC-L4-11 | On-ramp sin testnet, KYC, fondos que tardan | Sandbox o mock en preview; estado "pending funds" |
| EC-L4-12 | QR capturado y compartido | La API da al dueño con sesión un código nuevo cada 15 s, que vence a los 30 s; el scan confirma el dueño en la cadena + antireplay en `check_ins` |
| EC-L4-13 | Cámara sin permisos o sin HTTPS | Mensaje y carga manual del código como fallback |
| EC-L4-14 | Zonas horarias en las fechas del evento | POSIX ms UTC en la cadena; el input del organizador lleva TZ explícita; display local |
| EC-L4-15 | `bigint` en JSON | Strings en los DTOs; conversión centralizada en `shared/src/api` |
| EC-L4-16 | Relay de canje: la tx cambia entre firmas, solicitud vencida, doble envío | Hash del body, `expires_at`, idempotencia por `tx_hash` |
| EC-L4-17 | DB y cadena desincronizadas | La UI siempre muestra el estado on-chain para decidir acciones; la DB solo para display |
| EC-L4-18 | La fee de plataforma no se reembolsa al cancelar (EC-L2-23) | Texto explícito en la compra y en la cancelación |
| EC-L4-19 | Entradas "suspicious" (datum inconsistente, EC-L3-20) | No se listan en reventa; aviso en el detalle |
| EC-L4-20 | Alguien entra por login social con el email de otra persona (el email lo manda el navegador; UTXOS no da un token verificable) y el organizador lo agrega al staff buscándolo por email | El email del login social se guarda como no verificado (`email_verified = false`): no es único, no bloquea al dueño real y `POST /users/lookup` lo ignora. Solo un email verificado es buscable. El resto entra por link de invitación, y la UI muestra la wallet encontrada (nombre y PKH abreviado) y pide confirmarla |

## Definition of Done
- [ ] Todos los endpoints validan con Zod (test de cobertura en verde) y tienen tests e2e de sus casos de error.
- [ ] Los 3 portales cubren las funcionalidades del documento con Playwright, primero con el mock y después en devnet.
- [ ] Identidad visual aplicada (tokens, tipografías, íconos del board).
- [ ] CI corre `just build && just test` en cada PR.
- [ ] M4 y M5 verificados.
