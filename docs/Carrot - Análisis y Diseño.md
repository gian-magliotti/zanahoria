## **Forma de trabajo**

En un primer commit definir:

* /docs para contexto  
* El repo usa como convenciones de commits el estilo docs: mensaje, fix: mensaje, feat: mensaje, etc.
* El repo usa como convenciones de branch el estilo docs/nombre, fix/mensaje, feat/nombre, etc.
* El nombre de la aplicación es Carrot.
* La aplicación se realiza completamente en inglés.
* Claude.md con reglas de desarrollo. Sacarlas de la página oficial del hackathon.
* Instalar en el primer commit todas las librerías a usar. En las reglas definir: cambiar la versión o instalar librerías requiere permiso explícito.
* Rules y skills que ayuden a cumplir el Claude.md
* Interfaces y división de trabajo para que los 4 miembros del equipo puedan desarrollar de forma independiente sin pisarse.
* Test driven development:  
  * Antes de implementar una funcionalidad se crean tests que fallan hasta que se implemente. Los tests no deben modificarse para que pasen.  
  * Al corregir errores se crean primero tests de regresión que fallan, y luego se corrige el error.  
* Tecnología a usar:  
  * NextJS para front.
  * Si aplica:  
    * Nest para backend.  
    * Zod para validar campos definidos en shared.
    * Pipeline en todas las API para validar sí o sí los campos.

## **Glosario**

* **organizador**: usuario/s de la aplicación que administra un evento.  
* **colaboradores**: usuario/s que pertenecen al staff del evento y tienen derecho a una ganancia por su colaboración.  
* **participantes**: usuario/s que asisten al evento con una entrada.  
* **portal de administradores**: página web para crear y organizar eventos.  
* **portal de participantes**: página web para comprar entradas, revenderlas y ver información de eventos.  
* **escrow**: contrato que retiene lo recaudado hasta el reparto.  
* **contrato de entradas**: contrato donde quedan bloqueadas las entradas (token 222 \+ vouchers), con el dueño registrado en el datum, hasta que se liberan.  
* **token de usuario (222)**: el NFT de la entrada según CIP-68.  
* **NFT de referencia (100)**: el token que guarda la metadata visible de la entrada (nombre, imagen) según CIP-68.

## **Funcionalidades actuales**

El código debe implementar estas funcionalidades para cumplir su propósito.

* El administrador debe poder crear la plataforma con cierta metadata (% fee, fee fija, etc.).  
  * `pausado` solo frena nuevas compras y nuevas publicaciones de reventa. Nunca permite a la plataforma mover entradas ni fondos.  
* En el MVP todos los pagos son en ADA. El campo `moneda` queda en los datums para sumar otras monedas a futuro.  
* Los usuarios deben poder loguearse en la web:  
  * Con su wallet personal, usando Lace u otra extensión.  
  * Con login social mediante una librería que genera una wallet asociada.  
* El organizador debe poder crear un evento con cierta metadata (nombre, cantidad máxima de entradas, precio de la entrada, cantidad de vouchers por entrada, fee de reventa, fecha de reparto, vouchers).  
  * El evento queda registrado on-chain, identificado por un NFT único.  
  * El precio de la entrada tiene que ser de al menos 2 ADA, para que cada pago cubra el min-ADA del escrow. Los eventos gratis quedan fuera del MVP.  
  * Al crear el evento se crean también K lotes de venta (K \= 10 por defecto, menos si `max_entradas` es chico; configurable). Cada lote es un UTxO con un rango de números de entrada y su propio contador, autenticado con un token `LOTE` minteado con la policy del evento. Los rangos de los K lotes cubren de 1 a `max_entradas` sin superponerse.  
  * El organizador pone el min-ADA de los lotes (\~1,5 ADA cada uno) y lo recupera al cerrarlos.  
* El organizador debe poder definir el staff del evento al crearlo, con el porcentaje que le corresponde a cada colaborador. La suma de porcentajes no puede superar el 100% y se valida al crear el evento.  
  * Lo que no se asigna al staff le corresponde al organizador.  
  * La wallet de cada colaborador funciona como su credencial: con ella valida entradas en la puerta y canjea vouchers en la barra.  
* El organizador debe poder actualizar el estado del staff (marcar a un colaborador como ausente).  
  * Solo puede hacerlo antes de la fecha de reparto.  
  * El staff ausente no reclama dinero. Su parte se suma al resto del dinero del evento y se reparte entre staff y organizador según corresponda.  
* El staff debe poder ver la información del evento (fecha, si está activo, cuánto cobra, cuántas entradas se vendieron). El total vendido se calcula sumando los contadores de los lotes.  
* El participante debe poder comprar la entrada al evento.  
  * Desde el portal:  
    1. Inicia sesión con login social (UTXOS), que le genera una wallet, y con ella firma la transacción de compra. Carga dinero a esa wallet con la librería TransferFI.  
    2. O inicia sesión con una wallet de extensión (Lace u otra compatible con CIP-30) y con ella firma la transacción de compra.  
  * Por fuera del portal, el participante arma la misma transacción por su cuenta y la firma con su wallet personal: desde otra dApp o script con una wallet CIP-30 en el navegador, o fuera del navegador con un SDK (MeshJS) o cardano-cli.  
  * La compra gasta uno de los lotes, no el UTxO del evento, así entran hasta K compras por bloque. El frontend elige al azar un lote con entradas disponibles; si dos compradores chocan en el mismo lote, uno reintenta en otro.  
  * En todos los casos la transacción pasa por los mismos validadores, que verifican:  
    1. que el lote gastado tenga su token `LOTE`;  
    2. el monto correcto: precio de la entrada (va al escrow) \+ costo de gestión;  
    3. que no se supere la cantidad máxima de entradas: el contador del lote no puede pasar su rango;  
    4. que la entrada quede registrada a nombre del comprador, con número `desde + vendidas` del lote.  
  * El costo de gestión se muestra al comprador como un único monto, que junta la comisión de la plataforma (% \+ monto fijo, se paga en el momento de la compra) y el depósito de emisión (el min-ADA de los UTxOs del token 222 y del NFT de referencia 100).  
  * Las entradas usan el estándar CIP-68. En cada compra se mintean el token de usuario (222), su NFT de referencia (100) y los N vouchers.  
    1. El NFT de referencia va a un script que solo permite gastarlo para quemarlo junto con su 222\. Mientras tanto, la metadata visible de la entrada es inmutable.  
    2. El token 222 y los vouchers quedan juntos en un UTxO del contrato de entradas, con el comprador como `dueño` en el datum.  
    3. El nombre de cada token sale del `numero` de la entrada.  
* El participante debe poder ver la información del evento.  
* El participante debe poder ver sus entradas y su información, incluso después de haberlas usado (un historial que permite guardarlas como recuerdo).  
  * Como las entradas están en el contrato, las wallets (Lace) no las muestran. El portal busca vía Koios los UTxOs del contrato de entradas filtrando por `dueño`.  
  * El historial se arma con la tabla off-chain `tickets`, porque una entrada retirada o revendida deja de estar en el contrato con ese dueño.  
* El participante debe poder canjear vouchers en el evento.  
  * Cada entrada incluye N vouchers (por ejemplo, "TRAGO") que se queman al canjearse.  
  * Los vouchers viajan bloqueados junto con la entrada, así que pasan al nuevo dueño en una reventa.  
  * El canje gasta el UTxO de la entrada, quema los vouchers canjeados y requiere la firma del dueño y la de un colaborador activo.  
* El participante debe poder revender la entrada por el portal o por su cuenta interactuando directamente con la blockchain.  
  * El dueño publica la entrada con un precio y puede despublicarla.  
  * El comprador paga el precio al dueño anterior y el fee de reventa al organizador y a la plataforma, y pasa a ser el nuevo dueño.  
  * La reventa solo puede hacerse a través del contrato y se paga en ADA.  
  * La comisión de reventa y la regalía al organizador las cobra la plataforma.  
  * El precio lo define el revendedor entre 0 y el tope. El tope lo fija el organizador al crear el evento como un recargo máximo sobre el precio original. El fee al organizador y la comisión de la plataforma se calculan sobre el precio original de la entrada, así que no dependen del precio de reventa. Un precio de 0 sirve para transferir la entrada a otra persona pagando solo los fees.  
* El participante debe poder ingresar al evento con un QR.  
  * El QR contiene la entrada y un timestamp, firmados con la wallet del dueño, y expira en pocos segundos.  
  * El colaborador en la puerta verifica la firma, que el QR no haya expirado y que quien firmó sea el `dueño` registrado en el datum de la entrada.  
  * La app del staff registra las entradas ya escaneadas para evitar que la misma entrada se use dos veces.  
* Para repartir los fondos del evento:  
  * Lo recaudado por cada venta queda en el escrow, en un UTxO por compra, no en la wallet del organizador.  
  * Llegada la fecha de reparto, cualquiera puede ejecutar el reparto, así el organizador no puede retener los fondos.  
  * El reparto tiene dos pasos, porque una sola transacción no puede consumir cientos de UTxOs del escrow:  
    1. `Repartir`: el evento pasa a `Repartiendo` y la lista de staff queda congelada. Este paso no mueve dinero.  
    2. `Liberar`: se ejecuta por lotes de 20 a 40 UTxOs del escrow por transacción. Cada lote lee el evento como reference input y reparte lo que junta: cada colaborador activo recibe su porcentaje y el organizador recibe el resto. Cualquiera puede ejecutarlo, y se repite hasta vaciar el escrow.  
  * Cada salida tiene que superar el min-ADA (alrededor de 1 ADA). El que arma los lotes elige un tamaño de lote para que la parte más chica lo supere.  
  * Los lovelace que sobran por redondeo van al organizador.  
* Al finalizar el evento:  
  * Se dividen los fondos.  
  * El dueño puede retirar su entrada (acción `Retirar`): el token 222, los vouchers no usados y el min-ADA pasan a su wallet en vez de quemarse.  
  * `Retirar` se habilita recién después de `fecha_reparto`, con el evento terminado. Así nadie puede sacar la entrada del contrato durante el evento ni venderla por fuera.  
  * Si el evento se cancela, `Retirar` se habilita en ese momento (el validador lee el evento como reference input), junto con el reembolso del escrow.  
  * Quien tiene la entrada en su wallet puede quemar el par 222 \+ 100 (`QuemarEntrada`) y recuperar el min-ADA de los dos UTxOs. Así no queda ADA bloqueado para siempre.  
  * El organizador cierra los lotes (`CerrarLote`): se quema el token `LOTE` y recupera su min-ADA. Puede hacerlo cuando el lote se agotó, después de `fecha_evento` o con el evento cancelado.  
* Nota de concurrencia: `MarcarAusente` y `Cancelar` gastan el UTxO del evento, que las compras usan como reference input. Las compras en curso con la referencia vieja fallan y el frontend las reintenta automáticamente.

## **Funcionalidades futuras**

El código no necesita implementar esto, pero tiene que plantearse de forma extensible para incorporarlo a futuro:

* Staff RRPP/vendedores que cobren comisión por entrada vendida.  
* Pagar días antes del fin del evento, contemplando retención de dinero para reembolsos, contracargos y cancelaciones.  
* Agregar inversiones que puedan comprar tokens del evento y cobren un % de las ganancias.  
* Distintos tipos de entrada: VIP, etc.  
* Cobro en stablecoin para eliminar la volatilidad del ADA para organizadores y staff. El comprador paga directo con la stablecoin, o se convierte el ADA al comprar mediante un DEX. Los datums ya están parametrizados por `moneda`.  
* Staff con monto fijo además de porcentaje.  
* Eventos gratis.

## **Tecnologías**

* API provider para conectar con Cardano: Koios.  
* SDK de desarrollo: MeshJS.  
* Contratos: contracts-library (Aiken).  
* Estándar de tokens de entrada: CIP-68 (token de usuario 222 \+ NFT de referencia 100).

## **Datums (on-chain)**

Tipos básicos:

* PKH \= hash de clave pública (identifica una wallet)  
* PolicyId \= hash de un script de minteo (identifica una familia de tokens)  
* Lovelace \= entero (1 ADA \= 1.000.000 lovelace)  
* Tiempo \= entero, POSIX en milisegundos  
* Bp \= entero, puntos básicos (10000 \= 100%)

```
// ── Plataforma: dentro del Settings global de contracts-library ──
ConfigPlataforma {
  pkh_plataforma: PKH
  comision_pct: Bp
  comision_fija: Lovelace     // siempre en ADA
  comision_reventa: Bp
  pausado: Bool               // solo frena Comprar y Publicar; nunca mueve entradas ni fondos
}

Moneda { policy: PolicyId, nombre: AssetName }   // vacío = ADA. MVP: solo ADA
Pago = Porcentaje(Bp)                             // solo porcentaje; el tipo queda abierto para sumar otras formas de pago
MiembroStaff { pkh: PKH, pago: Pago, activo: Bool }
EstadoEvento = EnVenta | Cancelado | Repartiendo   // Repartiendo: staff congelado, se puede Liberar por lotes

DatumEvento {
  organizador: PKH
  evento_nft: PolicyId
  moneda: Moneda
  precio_entrada: Entero      // >= 2 ADA, se valida en CrearEvento
  recargo_max_reventa: Bp     // tope de reventa
  fee_reventa: Bp             // % al organizador
  max_entradas: Entero
  cantidad_lotes: Entero      // K; 10 por defecto, menos si max_entradas es chico
  vouchers_por_entrada: Entero
  staff: Lista<MiembroStaff>  // máximo 10; suma de % <= 10000, se valida en CrearEvento
  fecha_evento: Tiempo
  fecha_reparto: Tiempo
  estado: EstadoEvento
}
// El total vendido no se guarda acá: se calcula sumando DatumLote.vendidas.

AccionEvento =
  | MarcarAusente(pkh_staff: PKH)
  | ActualizarVouchers(cantidad: Entero)   // opcional
  | Cancelar
  | Repartir                  // después de fecha_reparto: pasa a Repartiendo; no mueve dinero

// ── Lotes de venta: K UTxOs, cada uno con 1 token LOTE (policy del evento) ──
DatumLote {
  evento: PolicyId
  desde: Entero               // primer número de entrada del lote
  hasta: Entero               // último número de entrada del lote
  vendidas: Entero            // vendidas dentro del lote
}

AccionLote =
  | Comprar(comprador: PKH)   // exige token LOTE en el UTxO gastado; lee el evento como reference input
                              // (EnVenta, precio, no pausado); vendidas + 1 sin pasar el rango;
                              // la entrada se mintea con numero = desde + vendidas;
                              // pago: precio al escrow + comisión a la plataforma + depósito en los UTxOs 222 y 100
  | CerrarLote                // firma del organizador; lote agotado, después de fecha_evento o evento Cancelado;
                              // quema el token LOTE y devuelve el min-ADA al organizador

DatumEscrow {
  evento: PolicyId
  comprador: PKH              // para reembolsar
  monto: Entero
}

AccionEscrow =
  | Liberar                   // por lotes de 20–40 UTxOs, con el evento en Repartiendo (reference input);
                              // cada colaborador activo cobra su %, el organizador el resto y el redondeo;
                              // lo puede ejecutar cualquiera
  | Reembolsar                // solo con el evento Cancelado (reference input)

// UTxO de la entrada en el contrato de entradas:
//   value = token 222 + vouchers no canjeados + min-ADA
DatumEntrada {
  evento: PolicyId            // a qué evento pertenece
  numero: Entero              // también define el nombre de los tokens 222 y 100
  dueño: PKH
  organizador: PKH
  moneda: Moneda
  precio_original: Entero     // precio de la compra primaria; base de los fees de reventa
  precio_max: Entero          // precio × (1 + recargo_max)
  fee_reventa: Bp
  cierre_reventa: Tiempo      // = fecha_evento
  fecha_retiro: Tiempo        // = fecha_reparto; desde ahí se puede Retirar
  publicada: Opcional<Entero> // en unidades de moneda, no Lovelace
}

AccionEntrada =
  | Publicar(precio)
  | Despublicar
  | ComprarReventa(comprador)  // paga publicada al dueño + fee_reventa % y comision_reventa %
                              // sobre precio_original (no sobre el precio de reventa)
  | Canjear(cantidad)         // firma del dueño + staff activo; quema vouchers del UTxO
  | Retirar                   // firma del dueño; después de fecha_retiro o con el evento Cancelado
                              // (reference input); el 222, los vouchers y el min-ADA van a la wallet del dueño

// UTxO del NFT de referencia (100) en el script de referencia:
//   datum = metadata CIP-68 (nombre, imagen, etc.)
AccionReferencia =
  | Quemar                    // solo si la misma tx quema el 100 y su 222 (mismo numero)

AccionMinteoEvento =
  | CrearEvento               // one-shot con UTxO semilla: 1 EVENT + K LOTE;
                              // crea el UTxO del evento y los K lotes con rangos que cubren 1..max_entradas
  | QuemarLote                // quema LOTE, solo junto con AccionLote.CerrarLote

AccionMinteo =
  | MintearEntrada            // CIP-68: 1 token 222 + 1 NFT de referencia 100 + N VOUCHER, solo con AccionLote.Comprar.
                              // El 100 va al script de referencia; el 222 y los vouchers, al contrato de entradas.
  | CanjearVoucher            // quema VOUCHER, solo junto con AccionEntrada.Canjear
  | QuemarEntrada             // quema el par 222 + 100 (y vouchers sobrantes), firma de quien tiene el 222;
                              // devuelve el min-ADA de los dos UTxOs
```

## **Tablas (off-chain)**

```sql
-- 1. users: social-login (UTXOS) and extension (Lace) users
users (
  id uuid primary key,
  email text,                           -- null for extension users; sent by the browser on social login
  email_verified boolean not null default false, -- only verified emails are unique and searchable for staff
  display_name text,
  wallet_address text not null unique,  -- addr_test1... (UTXOS-generated or Lace)
  wallet_pkh text not null unique,      -- the same PKH used in datums
  login_type text not null,             -- 'social' | 'extension'
  created_at timestamptz default now()
);

-- 2. auth_nonces: one-time messages for "sign in with wallet"
auth_nonces (
  nonce text primary key,
  wallet_address text not null,
  expires_at timestamptz not null,      -- e.g. 5 minutes
  used boolean default false
);

-- 3. events: display data (the rules live on-chain)
events (
  event_policy text primary key,        -- policy ID of the event NFT
  name text not null,
  description text,
  location text,
  image_url text,
  organizer_pkh text not null,
  created_tx_hash text,
  created_at timestamptz default now()
);

-- 4. staff_profiles: names for the staff PKHs in the event datum
staff_profiles (
  event_policy text references events,
  staff_pkh text,
  display_name text,                    -- "Juan"
  role text,                            -- "door", "bar", "DJ"
  primary key (event_policy, staff_pkh)
);

-- 5. check_ins: door registry (prevents entering twice)
check_ins (
  event_policy text references events,
  ticket_number int,
  staff_pkh text not null,              -- who scanned it
  checked_in_at timestamptz default now(),
  primary key (event_policy, ticket_number)
);

-- 7. tickets: index of ticket ownership history (the truth is the datum on-chain)
--    Feeds the participant's history, including retired and resold tickets.
tickets (
  event_policy text references events,
  ticket_number int,
  owner_pkh text not null,
  status text not null,                 -- 'locked' | 'listed' | 'resold' | 'retired' | 'burned'
  tx_hash text not null,                -- tx that set this owner/status
  updated_at timestamptz default now(),
  primary key (event_policy, ticket_number, tx_hash)
);
```

