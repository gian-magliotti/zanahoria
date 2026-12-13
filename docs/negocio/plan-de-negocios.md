# 

# **Carrot**

## Venta de entradas para eventos en Cardano: pago en escrow, reventa con tope y pago automático al staff

# 

*Convenciones del documento.* Las afirmaciones sobre el producto se respaldan en archivos del repositorio, citados por su ruta (por ejemplo, `spec/carrot.md`). Toda cifra de mercado o de competidores lleva su fuente, listada al final en la sección **Fuentes**. Lo que no surge de una fuente se marca expresamente como **supuesto**. Los valores en ADA son los de la red de prueba (*preprod*); Carrot todavía no opera en *mainnet* y no tiene ingresos.

# **1\. Segmentos de Clientes (Customer Segments)**

## **a. Nicho de mercado**

Carrot es una plataforma de venta de entradas para eventos en la que las reglas de cada entrada (precio máximo de reventa, regalía del organizador, fecha de liberación del dinero, reparto entre staff y organizador, reembolso ante cancelación) quedan fijadas en contratos de la blockchain Cardano en lugar de depender de un intermediario (`README.md`, `spec/carrot.md` §1 y §7). Se trata de un mercado de dos lados con un tercer usuario operativo:

* **Lado de la oferta: organizadores de eventos independientes.** El segmento inicial está formado por productores de fiestas, clubes nocturnos, festivales chicos y medianos y *venues* cuyo staff (barra, puerta, técnica, RRPP) cobra un **porcentaje de lo recaudado**. Es el caso que el protocolo resuelve de forma nativa: el organizador define al crear el evento la lista de staff con el porcentaje de cada miembro, y el contrato reparte el escrow después de la fecha de distribución (`spec/carrot.md` §2 y §8, `release_shares`). El organizador es quien **elige** la plataforma.
* **Lado de la demanda: fans o participantes.** Son quienes compran la entrada, la revenden si no pueden asistir y canjean los vouchers incluidos (por ejemplo, tragos) en el evento. En el modelo de Carrot el comprador es quien **paga** la comisión de la plataforma, que se suma al precio de la entrada (`docs/Carrot - Análisis y Diseño.md`, "costo de gestión"). En una primera etapa el público objetivo son fans **cripto-nativos**, que ya poseen una billetera de Cardano; la incorporación de fans sin billetera mediante pago con tarjeta (*on-ramp*) se plantea como un paso posterior.
* **Usuario operativo: el staff.** No paga ni elige la plataforma, pero su adopción es condición de funcionamiento: escanea entradas en la puerta, co-firma el canje de vouchers en la barra y cobra su porcentaje directamente desde el contrato (`spec/carrot.md` §2).

**Mercado geográfico.** El equipo es argentino, por lo que el mercado inicial es **Argentina y, por extensión, América Latina**. Argentina presenta una base relevante de usuarios cripto: según el índice de adopción de Chainalysis 2025, citado por la prensa especializada, encabeza la región con un 19,8 % de adopción, seguida por Brasil (18,6 %) (Forbes Argentina, 2025). En el *ranking* global que publica Chainalysis, que no es un porcentaje, Brasil está 5.º y Argentina 20.ª. Como **mercado de referencia de datos** se utiliza Estados Unidos, donde existen estudios públicos y oficiales sobre comisiones y tamaño del mercado de entradas (GAO, CRS); para Argentina no se encontró una cifra pública y confiable del tamaño del mercado de *ticketing*, por lo que no se consigna.

**Supuestos de mercado del segmento.** A falta de estadísticas públicas del segmento independiente, el análisis de rentabilidad (`docs/negocio/rentabilidad.md`) trabaja con los siguientes **supuestos**, que deberán contrastarse con los datos de los pilotos:

| Variable | Valor base | Rango | Respaldo |
| ----- | ----- | ----- | ----- |
| Precio medio de la entrada | USD 15 | USD 10 – 22 | Supuesto del equipo. La sensibilidad con entradas de USD 10 y 12 está en `docs/negocio/rentabilidad.md` |
| Capacidad media por evento | 350 personas | 200 – 600 | Supuesto |
| Ocupación | 35 % (etapa 2) / 60 % (etapa 3) | — | Supuesto |
| Eventos por organizador | 1,5 por mes | — | Supuesto |
| Tasa de reventa | 5 % de las entradas | 3 % – 12 % | En recitales de EE.UU. se revende entre el 4 % y el 5 % de las entradas (Leslie y Sorensen, NBER w15476) |
| Cargo de referencia de la competencia | 12 % del precio | 5 % – 18 % | *Service charge* argentino de 10 % a 15 % (La Nación); ticketeras de bajo costo como Eventloop y Tikzet; Eventbrite EE.UU. y GAO (sección 1.c) |

**b. Necesidades actuales**

* **Comisiones altas y poco visibles.** En una muestra de eventos de EE.UU., las ticketeras primarias cobraron cargos totales promedio del **27 %** del precio de la entrada, y las secundarias del **31 %** (GAO-18-347, 2018, citado por CRS R48179, 2025). En septiembre de 2025 la FTC demandó a Live Nation y Ticketmaster alegando que los cargos obligatorios llegan **hasta el 44 %** del costo de la entrada y que se mostraban recién al final de la compra (FTC, 2025; son alegaciones pendientes de resolución judicial). En Argentina, la prensa reporta un *service charge* habitual de **10 % a 15 %** del precio (La Nación, 2018, actualizado en 2024), y en 2025 se presentó en Diputados un proyecto de ley para prohibir que los cargos por servicio se presenten como ítems separados del precio (proyecto 2984-D-2025).
* **El dinero queda en manos del intermediario.** El organizador cobra cuando la ticketera liquida; algunas plataformas transfieren lo recaudado recién después del evento (Perfil, 2025, contenido no editorial). El fan, por su parte, depende de la buena fe de la ticketera o del organizador para recuperar su dinero si el evento se cancela.
* **Reventa sin reglas del organizador.** En los mercados secundarios el precio lo fija el revendedor y la participación del organizador depende de cada plataforma. Esto alimenta la especulación: en 2025, la Orden Ejecutiva 14254 de EE.UU. instruyó a la FTC a actuar contra prácticas desleales en el mercado secundario y contra el uso de *bots* (Federal Register, 2025).
* **Pago al staff manual y basado en confianza.** Cuando el staff cobra un porcentaje de la recaudación, el cálculo y el pago dependen de que el organizador rinda cuentas y pague en tiempo y forma; no hay una forma verificable para el staff de conocer cuánto se vendió. **Supuesto:** esta necesidad surge del diseño del producto (`docs/Carrot - Análisis y Diseño.md`) y de la experiencia del equipo; no se encontró un estudio que la cuantifique y debe validarse con entrevistas a organizadores en la etapa de pilotos.

**c. Análisis de mercado**

**Matriz FODA:**

### **Fortalezas**

* Comisión baja y conocida de antemano: 4 % del precio en la venta primaria y 3 % del precio original en la reventa, los valores que surgen del análisis de rentabilidad y que se usan tanto en *preprod* como en *mainnet* (`README.md`, `off-chain/src/cli.ts`, `docs/negocio/rentabilidad.md`). Con esa comisión, el costo que controla el protocolo para el fan (comisión, comisión de red y la mitad de los depósitos reembolsables) queda en un promedio de 6,2 % del precio, cerca de la mitad del cargo de referencia de la competencia (12 %). Vale para el fan que ya tiene ADA; con tarjeta la ventaja desaparece (ver Amenazas).
* Reglas garantizadas por contrato y verificables por cualquiera: tope de reventa, regalía del organizador, escrow, reembolso ante cancelación y reparto al staff (`spec/carrot.md` §7 y §10).
* La plataforma nunca puede mover entradas ni fondos de los usuarios, y pausar las ventas no congela valor de nadie (`spec/carrot.md` §10, invariantes 5 y 6). Esto reduce el riesgo de contraparte frente a una ticketera tradicional.
* Costo marginal on-chain nulo para la plataforma: el comprador paga la comisión de red (`README.md`, *Business model*).
* Producto funcional y probado: seis validadores Aiken, 939 tests en la rama principal, SDK con tests de punta a punta y portales desplegados contra *preprod*, donde el ciclo completo (venta, reventa, canje, reparto y reembolsos) se ejecutó de punta a punta (`docs/pitch/carrot-pitch.html`, `docs/deploy/preprod.md`).
* Resuelve de forma nativa el pago porcentual al staff, un caso que las ticketeras generalistas no contemplan.

### **Oportunidades**

* Presión regulatoria por precios transparentes: la regla de la FTC sobre cargos desleales o engañosos, vigente desde el 12 de mayo de 2025, exige mostrar el precio total de las entradas desde el inicio (FTC); en Argentina existe un proyecto en el mismo sentido (2984-D-2025).
* Alta adopción cripto en Argentina y en la región (Forbes Argentina, 2025).
* Malestar público con las comisiones y la reventa, visible en la demanda de la FTC de 2025 y en la orden ejecutiva 14254.
* Extensiones ya previstas en el modelo de datos: eventos gratuitos, otras monedas (incluidas *stablecoins*), pagos fijos o por venta al staff, tipos de entrada y pagos anticipados con reserva (`spec/carrot.md` §11).
* Ecosistema Cardano con herramientas estándar (cardano-init, contracts-library de IOG) que reducen el costo de desarrollo y mantenimiento.

### **Debilidades**

* Contratos **no auditados** y dependencia de contracts-library en versión *pre-release* (v0.1.0), cuyo comportamiento y *hashes* pueden cambiar (`README.md`, *Security*).
* Pagos solo en ADA en el MVP: el organizador y el staff quedan expuestos a la volatilidad del precio del ADA entre la venta y el reparto.
* El fan necesita una billetera de Cardano; el pago con tarjeta no está operativo todavía (ver sección 3).
* **Comisión mínima de hecho:** cuando la comisión queda por debajo del mínimo de ADA de una salida de Cardano (*min-UTxO*, unos 0,97 ADA), el SDK completa la diferencia, la paga el comprador y la recibe la plataforma (`off-chain/src/carrot/quote.ts`, `off-chain/src/carrot/tx/buyTicket.ts`). En una entrada de 2 ADA eso equivale a una comisión del 48,5 % (`docs/negocio/rentabilidad.md`). A los precios actuales del ADA afecta solo a entradas de menos de unos USD 3, pero castiga justo a las entradas baratas; por eso se recomienda no sumar una parte fija (`fee_fixed = 0`).
* Precio mínimo de entrada de 2 ADA y depósitos de *min-ADA* reembolsables que el comprador adelanta por los UTxO de la entrada (`spec/carrot.md` §7.1 y §8), lo que agrega fricción en entradas de muy bajo precio y excluye por ahora los eventos gratuitos.
* El organizador adelanta unos 27 ADA por evento en costos de red y depósitos; cerca de 20 ADA quedan bloqueados para siempre en el contrato del evento (`spec/carrot.md`, D-19).
* La pausa de emergencia usa el mismo período de espera que los cambios de comisión, así que no es inmediata (D-17).
* Marca nueva, sin historial ni base de organizadores.
* Equipo de cuatro personas, enteramente técnico, sin perfil comercial dedicado.

### **Amenazas**

* Efectos de red y contratos de exclusividad de las ticketeras establecidas con *venues* y productoras.
* Incertidumbre regulatoria sobre activos virtuales en Argentina: la Ley 27.739 y la Resolución General CNV 1058/2025 (con el capítulo PSAV sustituido por la RG 1172/2026) establecen el registro obligatorio de Proveedores de Servicios de Activos Virtuales (PSAV); debe determinarse con asesoría legal si un servicio no custodial como Carrot queda alcanzado.
* Percepción negativa del "NFT" y del ecosistema cripto en el público general, tras el ciclo especulativo de 2021–2022.
* Volatilidad del ADA y posibles cambios en los parámetros de la red Cardano (comisiones de red, *min-ADA*). Si los organizadores fijan sus precios en ADA, el ingreso de la plataforma en dólares sigue al ADA: con una caída del 50 %, el beneficio a 36 meses cae de USD 151.058 a USD 7.020 y el recupero se atrasa del mes 10 al 33 (`docs/negocio/rentabilidad.md`, con un ADA de referencia de USD 0,1242 al 13/12/2026). Por eso se recomienda mostrar y fijar los precios en moneda local, convertirlos a ADA al crear el evento y, a mediano plazo, habilitar otras monedas o *stablecoins*, extensión que ya prevé el modelo de datos (`spec/carrot.md` §11).
* **Costo del pago con tarjeta:** el *on-ramp* integrado (Mercuryo, vía UTXOS) cobra hasta 5,5 % con un mínimo de EUR 1 (Mercuryo). Para quien paga con tarjeta, el costo total de una entrada de USD 15 llega a 12,2 %, sin contar los depósitos reembolsables, frente a un cargo de referencia de la competencia del 12 % (`docs/negocio/rentabilidad.md`): **el fan sin billetera no paga menos**.
* **Volumen y precio de las entradas:** si la competencia cobra 5 % o menos, como las ticketeras de tarifa fija baja, el proyecto no recupera la inversión en 36 meses; con una entrada media de USD 10, el beneficio a 36 meses baja a USD 38.546 (`docs/negocio/rentabilidad.md`).
* Riesgo técnico de seguridad: una vulnerabilidad en contratos no auditados afectaría directamente fondos de usuarios.
* Competidores web3 con más recursos y tracción, y nuevos proyectos de *ticketing* sobre Cardano financiados por Project Catalyst.

**Análisis de la competencia:**

La competencia debe analizarse en cuatro niveles: ticketeras primarias tradicionales (internacionales y argentinas), mercados de reventa, plataformas de *ticketing* web3 y un referente comparable. Carrot compite principalmente por la elección del **organizador independiente**, y lo hace con dos argumentos: la comisión y quién fija las reglas de la entrada.

| Actor | Tipo | Qué ofrece | Lectura para Carrot |
| ----- | ----- | ----- | ----- |
| Ticketmaster / Live Nation | Ticketera primaria dominante (EE.UU. y global) | Venta primaria integrada con promoción de espectáculos y gestión de *venues*, más reventa propia. La FTC alega cargos obligatorios de hasta el 44 % del precio, que totalizaron US$ 16.400 millones entre 2019 y 2024 (FTC, 2025). | No es competidor directo en el segmento de eventos independientes, pero define la percepción de comisiones altas y opacas que Carrot busca capitalizar. |
| Eventbrite | Ticketera de autoservicio para eventos independientes | Plataforma abierta a cualquier organizador. En EE.UU. cobra 3,7 % + US$ 1,79 por entrada como cargo de servicio, más 2,9 % por orden en concepto de procesamiento de pago; por defecto lo paga el comprador (Eventbrite, página de precios). Su página argentina publica los mismos números sin aclarar la moneda; la ayuda menciona 5,99 % o 6,99 % para paquetes heredados (Eventbrite, *Ticketing Fees*). | Competidor directo más cercano en el modelo (autoservicio, el comprador paga). Para una entrada de US$ 20 en EE.UU., sus cargos superan el 15 %; Carrot cobra 2,5 % en el despliegue de prueba (4 % recomendado para *mainnet*) más la comisión de red. En Argentina la brecha puede ser menor, por lo que la diferenciación descansa más en las reglas que en el precio. No ofrece escrow, tope de reventa ni reparto al staff. |
| Ticketek, AllAccess, Plateanet, Livepass y ticketeras propias de *venues* | Ticketeras primarias argentinas | Venta de entradas para recitales, teatro y grandes eventos, con *service charge* habitual de 10 % a 15 % del precio (La Nación). Ticketek pertenece al grupo T4F, que también produce espectáculos (La Nación). | Fuertes en grandes espectáculos y con acuerdos con productoras. El segmento de fiestas y eventos chicos queda menos atendido. No publican tarifas para organizadores, por lo que la comparación es cualitativa. |
| Passline | Ticketera de autoservicio (Argentina, Chile, Uruguay) | Venta de entradas para fiestas, boliches y eventos medianos. No publica su comisión para organizadores (Ticket Fairy, comparativa). | Competidor directo en el segmento de fiestas y clubes. Su tarifa no es verificable públicamente; la diferenciación de Carrot es el escrow, el tope de reventa y el pago automático al staff. |
| Tikzet, Eventloop y ticketeras locales de bajo costo | Ticketeras de autoservicio (Argentina, Uruguay) | Tikzet publica ARS 256 por entrada en paquetes de 300. Eventloop ofrece una opción por QR de ARS 190 a 300 por entrada, con Mercado Pago aparte, y otra en la que el comprador suma 15 %: de ahí salen su 5 % y Mercado Pago, y el resto es del productor. Tikzet se promociona con cobro inmediato vía billeteras virtuales (Mercado Pago, Ualá Bis) y con la posibilidad de que el organizador configure su propio cargo por servicio (Perfil, 2025, contenido no editorial). | **Pueden ser más baratas que Carrot**, según el plazo de cobro: QR más Mercado Pago suman 2,6–9,2 % en una entrada de USD 15, contra 4,4 % de Carrot con ADA y 12,2 % con tarjeta. Compiten por precio y por velocidad de cobro en pesos, con medios de pago que el público ya usa. Son la principal amenaza en el segmento inicial mientras Carrot no tenga pago con tarjeta. |
| StubHub / viagogo | Mercados de reventa (secundario) | Reventa entre particulares con comisiones porcentuales al comprador y al vendedor; StubHub calcula la comisión del comprador como porcentaje del precio publicado (StubHub, 2026). En la muestra de GAO, el secundario promedió 31 % de cargos totales. | Sustituto de la reventa de Carrot. En Carrot la reventa solo ocurre por el contrato, bajo el tope del organizador y con regalía para él; el organizador recupera control y parte del valor del mercado secundario. |
| OPEN Ticketing Ecosystem (ex GET Protocol) | Infraestructura web3 de *ticketing* | Infraestructura on-chain que usan ticketeras integradoras, con un token propio (OPN) como "combustible". Según su comunicado de 2024, emitió más de 5 millones de entradas on-chain (Decrypt, comunicado patrocinado, 2024). Su esquema de comisiones cambió a lo largo del tiempo y no se encontró una tarifa vigente verificable. | Competidor web3 con tracción, pero orientado a ticketeras (B2B) y no al organizador final. Carrot no requiere un token propio y cobra en la misma transacción de la venta. |
| YellowHeart, Tixbase y otros *NFT ticketing* | Plataformas web3 de entradas NFT | Entradas como NFT con beneficios para el fan. No se pudo verificar que YellowHeart siga operativa en 2026; Tixbase se reposicionó como plataforma general de eventos (itechguides, 2026). | Muestran que el modelo "NFT por el NFT" no alcanzó adopción masiva. Carrot se posiciona por las reglas económicas (escrow, tope, reparto), no por el coleccionable. |
| Proyectos de *ticketing* sobre Cardano (CardanoBeam, dTick, propuestas de Project Catalyst) | Competidores emergentes en el mismo ecosistema | CardanoBeam declara operar desde fines de 2022 con más de 200 usuarios y más de 10 organizadores (Project Catalyst, propuesta Fund 14); los demás son prototipos o propuestas de financiamiento. | Competencia de nicho, todavía temprana. Ninguno de los relevados declara reparto porcentual al staff ni tope de reventa con regalía exigidos on-chain. |
| OPEN Ticketing como referente | Referente vertical comparable, no competidor directo | Más de 5 millones de entradas emitidas on-chain y una proyección de 20 millones anuales al lanzar su ecosistema en 2024 (Decrypt, comunicado patrocinado). | Aunque opera en otra cadena y con otro modelo, valida una tesis importante: la emisión de entradas on-chain a escala es técnicamente viable y hay ticketeras dispuestas a adoptarla. Las cifras provienen de la propia empresa y no están verificadas en forma independiente. |

**Ticketeras primarias tradicionales (Ticketmaster, Eventbrite, ticketeras argentinas):** su principal ventaja frente a Carrot es la marca, la base de usuarios y el pago con tarjeta o billeteras locales. La debilidad que Carrot explota es estructural: el intermediario custodia el dinero, fija las reglas de la reventa y cobra comisiones que, en el promedio relevado por GAO, superan el 25 % del precio. Carrot ofrece al fan con billetera un costo de cerca de la mitad del cargo habitual argentino, y reglas que el propio organizador fija y que nadie, ni siquiera la plataforma, puede alterar.

**Mercados de reventa (StubHub, viagogo):** capturan el valor de la reventa sin que el organizador participe y sin tope de precio. En Carrot la reventa es parte del mismo contrato que emitió la entrada: el revendedor fija un precio entre cero y el tope, y el organizador y la plataforma cobran sus comisiones calculadas sobre el precio original (`spec/carrot.md` §8, `resale_fees`). Para el organizador, esto convierte un mercado que hoy le es ajeno en una fuente de ingresos.

**Plataformas web3 (OPEN Ticketing, YellowHeart, proyectos sobre Cardano):** validan la tecnología pero, en su mayoría, se enfocaron en el NFT como coleccionable o en vender infraestructura a ticketeras. El diferencial de Carrot está en la **lógica económica del evento**: escrow hasta la fecha de distribución, reembolso automático ante cancelación y reparto porcentual al staff, todo verificable on-chain.

**Referente comparable (OPEN Ticketing):** cumple un rol análogo al de un referente vertical: no compite por el mismo cliente, pero demuestra que existe demanda de entradas on-chain a escala y que un modelo de comisión por entrada sobre infraestructura blockchain puede sostener una operación.

# **2\. Propuesta de Valor (Value Propositions)**

## **a. Beneficio Principal**

Carrot permite a cualquier organizador vender entradas cuyas reglas (tope de reventa, regalías, reembolsos y pagos al staff) están garantizadas por un contrato de Cardano, por una comisión de plataforma baja y conocida de antemano (`docs/pitch/carrot-pitch.html`, *Company purpose*).

Lo que se comercializa es **confianza sin intermediario**. El organizador, el staff y el fan no necesitan confiar entre sí ni en la plataforma: el dinero de cada venta queda en un escrow hasta la fecha de distribución elegida por el organizador; después de esa fecha cualquiera puede ejecutar el reparto, y si el evento se cancela cada tenedor recupera el precio de su entrada (`README.md`, *What Carrot does*). La plataforma solo puede ajustar sus comisiones y pausar nuevas ventas; nunca puede mover entradas ni fondos (`spec/carrot.md` §10).

## **b. Problemas que resuelve**

La plataforma aborda las fricciones actuales mediante:

* **Comisión transparente:** un porcentaje del precio en la venta primaria y otro del precio original en la reventa (4 % y 3 %, según `docs/negocio/rentabilidad.md`, en *preprod* y en *mainnet*), más la comisión de red de Cardano. El costo de gestión se muestra al comprador como un único monto antes de firmar (`docs/Carrot - Análisis y Diseño.md`).
* **Fondos protegidos en escrow:** lo recaudado no pasa por la cuenta del organizador ni de la plataforma; sale del escrow solo por reparto o por reembolso (`spec/carrot.md` §10, invariante 4).
* **Reventa bajo las reglas del organizador:** el organizador fija el recargo máximo sobre el precio original y su regalía, y el contrato los exige en cada reventa. La reventa solo puede hacerse a través del contrato; un precio de cero permite transferir la entrada pagando solo las comisiones (`spec/carrot.md` §7.4).
* **Pago automático al staff:** cada miembro activo cobra su porcentaje desde el contrato; el organizador puede marcar ausencias antes del reparto, y la parte del ausente vuelve al organizador (`spec/carrot.md` §7.6, D-3). El staff puede consultar las entradas vendidas, ya que el total surge de los contadores on-chain de los lotes.
* **Reembolso garantizado ante cancelación:** si el organizador cancela antes del evento, cada tenedor reclama el precio de la entrada desde el escrow, aun si la compró en reventa (`spec/carrot.md` §7.6). El reembolso cubre solo el precio: la comisión de la plataforma, cobrada en el momento de la venta, no se reintegra.
* **Operación del evento incluida:** validación de entradas en la puerta con un QR firmado que expira en pocos segundos, y vouchers (tragos, *merchandising*) que se queman al canjearse con la co-firma del staff (`docs/Carrot - Análisis y Diseño.md`).
* **Entrada como recuerdo:** después del evento, el fan puede retirar la entrada (estándar CIP-68) a su billetera y conservarla, o quemarla para recuperar los depósitos de *min-ADA*, menos la comisión de red de esas transacciones (`spec/carrot.md` §10, invariante 10).

## **c. Diferenciación competitiva**

A diferencia de las ticketeras tradicionales, en Carrot las reglas no son condiciones de servicio que el intermediario puede cambiar, sino código verificable que nadie, ni siquiera la plataforma, puede eludir. A diferencia de otras plataformas web3, el foco no está en el NFT como coleccionable sino en la **economía del evento**: quién cobra, cuánto y cuándo. La combinación de escrow, tope de reventa con regalía y reparto porcentual al staff en un mismo protocolo no se encontró en ninguno de los competidores relevados en la sección 1.

# **3\. Canales (Channels)**

Los canales se ordenan según las tres etapas del proyecto: **(1)** aspectos legales y regulatorios; **(2)** lanzamiento en *mainnet* y pilotos con organizadores; **(3)** escalamiento comercial (pago con tarjeta y más organizadores).

## **a. Canales de comunicación**

* **Comunidad Cardano y cripto local (etapas 1 y 2):** presencia en comunidades de Cardano en español, *meetups* y eventos del ecosistema en Argentina, y difusión del código abierto (licencia MIT) y de la especificación pública como prueba de transparencia. Es el canal natural para llegar a los fans cripto-nativos del segmento inicial.
* **Redes sociales orientadas a la escena (etapas 2 y 3):** Instagram y TikTok, donde se promocionan fiestas y eventos independientes, con contenido que explique en lenguaje simple la comisión baja, el reembolso garantizado y el pago al staff. LinkedIn para el contacto con productoras y *venues*.
* **Hackathones y programas del ecosistema (etapa 1):** el proyecto nace en el *alwaystrue hackathon* (`README.md`); estos espacios y las convocatorias del ecosistema (por ejemplo, Project Catalyst) sirven como vidriera ante organizadores, inversores y desarrolladores.
* **Presencia en los propios eventos (etapa 2):** cada evento piloto es un canal: el fan conoce la plataforma al comprar y el staff al cobrar. Material en puerta y barra que explique cómo funciona el canje de vouchers y el reparto.
* **Contenido educativo (etapas 2 y 3):** guías para organizadores sobre cómo configurar staff, tope de reventa y regalías, y comparativas de costo total frente a las ticketeras tradicionales, citando siempre las fuentes de las cifras.

## **b. Canales de venta**

* **Venta directa a organizadores (etapa 2):** contacto uno a uno con productores de fiestas, clubes y festivales chicos, con acompañamiento en la creación del primer evento. Es el canal crítico de la etapa de pilotos, ya que el organizador es quien decide la plataforma.
* **Autoservicio web (etapas 2 y 3):** cualquier organizador puede crear un evento desde el portal de organizadores sin intervención del equipo; cualquier fan puede comprar desde el portal de participantes (`README.md`, *Try it*).
* **Venta sin portal:** el protocolo es abierto; un comprador puede armar la misma transacción desde otra dApp, un script con MeshJS o `cardano-cli`, y pasa por los mismos validadores, por lo que la comisión se cobra igual (`docs/Carrot - Análisis y Diseño.md`). Esto habilita que terceros (otras dApps, *wallets*) actúen como canales de venta.
* **Alianzas con *venues* y colectivos de la escena (etapa 3):** acuerdos con clubes y productoras que agrupen varios eventos, para incorporar organizadores en bloque.
* **Venta directa a marcas y empresas (etapa 3):** propuestas de patrocinio de vouchers y de preventas para marcas de bebidas, billeteras y otras empresas que buscan llegar al público de los eventos.

## **c. Canales de entrega de producto**

* **Portales web:** portales para participantes, organizadores, staff y la plataforma (Next.js con API en NestJS), hoy funcionando contra *preprod* (`README.md`). Inicio de sesión con billetera de extensión compatible con CIP-30 (por ejemplo, Lace) o con login social (Google o email) mediante UTXOS, que genera una billetera asociada.
* **Contratos en Cardano:** la entrega efectiva del servicio (emisión de la entrada CIP-68, escrow, reventa, reparto, reembolso) ocurre on-chain y no depende de que la plataforma esté disponible para que el fan, el staff o el organizador recuperen su valor (`spec/carrot.md` §10).
* **App del staff en el evento:** escaneo del QR firmado en la puerta y co-firma de vouchers en la barra.
* **Pago con tarjeta (etapa 3, futuro):** el código ya prevé, para *mainnet*, abrir el *on-ramp* de UTXOS (Mercuryo) desde las billeteras de login social (`web/components/add-funds.tsx`), pero no está disponible en redes de prueba y no se verificó en producción. Hasta la etapa 3 se considera **no operativo**. Además, con el costo actual de Mercuryo (hasta 5,5 %, mínimo EUR 1) el fan que paga con tarjeta pierde la ventaja de precio (sección 1, FODA). Por eso los canales priorizan a los fans que ya tienen billetera, y la habilitación de la tarjeta en la etapa 3 queda sujeta a negociar una tarifa menor. Transak no es hoy una alternativa más barata: cobra 5,5 % + EUR 1 con tarjetas que no son en euros.

# **4\. Relaciones con Clientes (Customer Relationships)**

La relación difiere según el lado del mercado. Con el **organizador**, que elige la plataforma, la relación es de **asistencia personal** en la etapa de pilotos y de **autoservicio** a medida que se escala. Con el **fan**, la relación es de **autoservicio**: la confianza la aporta el contrato, no un centro de atención. Con el **staff**, la relación se canaliza a través del organizador. Mientras el pago con tarjeta tenga el costo actual del *on-ramp*, la adquisición de fans se concentra en quienes ya tienen billetera de Cardano, que son quienes reciben la ventaja de precio completa.

**Adquisición de clientes:**

* **Pilotos acompañados (etapa 2):** se seleccionan organizadores independientes cuyo staff cobra por porcentaje, y el equipo los acompaña en la configuración del evento, la capacitación del staff y la operación del día del evento. El objetivo es validar la propuesta de valor con casos reales y generar referencias. Los pilotos pagan la misma comisión que el resto: el ajuste en Settings es global, no por organizador, y una promoción obligaría a una suba posterior. El análisis de rentabilidad proyecta pilotos con organizadores cripto-nativos y una ocupación media del 35 % (**supuesto**).
* **Demostración sin billetera:** el modo de cadena simulada (`CARROT_CHAIN=mock`) permite recorrer todos los portales con cuentas de demostración, lo que facilita mostrar el producto a organizadores que todavía no usan cripto (`README.md`).
* **El organizador trae a sus fans:** cada organizador incorporado aporta su propio público, lo que reduce el costo de adquisición del lado de la demanda. El staff, al cobrar desde la plataforma, se convierte en un difusor natural ante otros organizadores con los que trabaja.
* **Transparencia como argumento:** la especificación, el código y las direcciones de los contratos son públicos (`README.md`, *Preprod deployment*), lo que permite a cualquier organizador o fan verificar las reglas antes de usar la plataforma.

## **Retención de clientes:**

La estrategia de retención apunta a que el organizador encuentre en Carrot no solo una ticketera más barata, sino la herramienta con la que administra la economía de su evento (staff, reventa, vouchers).

* **Ingresos de reventa para el organizador:** cada reventa le paga la regalía que él mismo fijó, lo que crea un incentivo a seguir vendiendo por Carrot y a dirigir a sus fans al mercado de reventa propio.
* **Fidelización del staff:** el staff que cobra en forma automática y verificable tiene incentivos para preferir trabajar en eventos que usen Carrot.
* **Historial para el fan:** el portal conserva el historial de entradas, incluso después de usadas, como recuerdo del evento (`docs/Carrot - Análisis y Diseño.md`).
* **Soporte y documentación:** soporte directo a organizadores durante la etapa 2 (canal de mensajería y email) y documentación pública para organizadores y desarrolladores; las propuestas y problemas también se reciben por *issues* del repositorio.
* ***Feedback loop*:** las consultas de los organizadores piloto alimentan la priorización de las extensiones ya previstas en la especificación (`spec/carrot.md` §11), como el cobro en *stablecoin*, los tipos de entrada o los pagos fijos al staff.
* **Estabilidad de las reglas:** los cambios de comisión requieren una propuesta previa que solo se aplica después de un período de espera (`README.md`, *Business model*), por lo que el organizador no queda expuesto a cambios sorpresivos. Ese período se fija en *mainnet*; en la red de prueba es cero.

# **5\. Fuentes de ingreso (Revenue Streams)**

Las fuentes de ingreso representan el dinero que Carrot genera de cada segmento. El principio de monetización es cobrar una **comisión transaccional por cada entrada vendida o revendida**, pagada por el comprador en la misma transacción en que se emite o transfiere la entrada. **Es el ingreso principal de Carrot**, y se complementa con cobros a organizadores y empresas por servicios del portal (ver más abajo). Ambos se proyectan en el análisis de rentabilidad. El comprador también paga la comisión de red de Cardano, por lo que una venta no le genera a la plataforma ningún costo on-chain (`README.md`, *Business model*).

## **Ingreso principal: comisión on-chain por transacción**

* **Venta primaria.** Por cada entrada vendida, la plataforma recibe:

  `comisión_primaria = fee_fixed + precio × fee_bp / 10 000`

  (`spec/carrot.md` §8, `platform_fee`). Carrot usa `fee_bp = 400` (4 % del precio) y `fee_fixed = 0`, en *preprod* y en *mainnet* (`README.md`, *Preprod deployment*; `off-chain/src/cli.ts`). La comisión se suma al precio de la entrada y la paga el comprador; el precio de la entrada va íntegro al escrow. El precio mínimo de una entrada es de 2 ADA (`on-chain/lib/carrot/utils.ak`, `min_ticket_price`).

* **Reventa.** Por cada reventa, la plataforma recibe:

  `comisión_reventa = precio_original × resale_fee_bp / 10 000`

  con `resale_fee_bp = 300` (3 %) (`spec/carrot.md` §8, `resale_fees`). Se calcula sobre el **precio original** de la entrada y no sobre el precio de reventa, por lo que no depende de lo que cobre el revendedor. Aparte, el organizador cobra su **regalía** (`precio_original × resale_fee / 10 000`), cuyo porcentaje fija él al crear el evento; ese ingreso es del organizador, no de la plataforma.

* **Moneda y ajuste.** En el MVP todos los pagos son en ADA. El administrador de la plataforma puede modificar `fee_bp`, `fee_fixed` y `resale_fee_bp` a través de Settings de contracts-library: el cambio se propone y se aplica recién después de un período de espera fijado al lanzar la plataforma (cero en el despliegue de prueba de *preprod*) (`README.md`, *Business model*).

* **Comisión mínima de hecho.** Cuando la comisión calculada queda por debajo del mínimo de ADA de una salida de Cardano (unos 0,97 ADA), el SDK completa la diferencia, que paga el comprador y recibe la plataforma (`off-chain/src/carrot/quote.ts`, `off-chain/src/carrot/tx/buyTicket.ts`). En la práctica, la plataforma recibe `max(comisión, ≈0,97 ADA)` por venta cuando la comisión es positiva: en una entrada de 2 ADA eso equivale al 48,5 % del precio (`docs/negocio/rentabilidad.md`).

* **Valores de comisión.** Los valores surgen del análisis de rentabilidad (`docs/negocio/rentabilidad.md`) y son los mismos en *preprod* y en *mainnet*:

| Parámetro | Valor (*preprod* y *mainnet*) | Motivo (según `docs/negocio/rentabilidad.md`) |
| ----- | ----- | ----- |
| `fee_bp` (venta primaria) | **400 (4 %)** | Es un compromiso: mejora a 3,5 % en la mayoría de los escenarios simulados, y subir a 4,5 % ya no es una mejora clara en las lecturas prudentes. El costo del protocolo para el fan queda en un promedio de 6,2 % del precio, apenas arriba del tope de 6 % que se había fijado el equipo. Si ese tope no se toca, corresponde 375 (3,75 %). Rango defendible: 3,5 % a 4,5 %. |
| `fee_fixed` | **0** | El relleno a *min-UTxO* ya funciona como un mínimo de unos 0,97 ADA por venta; una parte fija solo encarecería las entradas baratas. |
| `resale_fee_bp` (reventa) | **300 (3 % del precio original)** | Palanca de segundo orden en el resultado; mantiene la reventa barata frente a los mercados secundarios. |

  Son los valores del Settings de *preprod* (`docs/deploy/preprod.md`) y los que el comando de despliegue (`off-chain/src/cli.ts`) usa por defecto, así que *mainnet* se lanza con ellos. Cualquier ajuste posterior pasa por el mecanismo de propuesta y aplicación diferida de Settings.

Para ilustrar el mecanismo, el `README.md` presenta un evento hipotético de 1.000 entradas a 20 ADA con 200 reventas, que generaría 800 ADA de comisiones primarias y 120 ADA de comisiones de reventa, es decir, 920 ADA para la plataforma. Esas cantidades son **supuestos ilustrativos del equipo**, no una proyección.

Como referencia de mercado, la comisión se ubica por debajo de los cargos habituales relevados en la sección 1, aunque no siempre de las ticketeras de bajo costo con tarifa fija por entrada: 3,7 % + US$ 1,79 por entrada más 2,9 % de procesamiento en Eventbrite (EE.UU.), 10 % a 15 % de *service charge* habitual en Argentina y 27 % (primario) y 31 % (secundario) de cargos totales promedio en la muestra de GAO.

## **Ingresos complementarios: arreglos con organizadores y empresas**

Además de la comisión por entrada, Carrot cobra por servicios del portal que no pasan por los contratos y se facturan en moneda local:

* **Eventos destacados.** El organizador paga para que su evento aparezca en una posición preferencial del portal de participantes (portada, búsquedas y listados por ciudad o género). Es el mismo servicio que Eventbrite vende como Eventbrite Ads, donde el organizador elige un presupuesto diario. La proyección supone que 1 de cada 10 eventos paga USD 30 por destacarse, desde el mes 11.
* **Acuerdos con marcas.** Una marca, por ejemplo de bebidas, financia los vouchers de tragos que el protocolo ya incluye en las entradas y canjea en la barra con la co-firma del staff, a cambio de presencia en los eventos y en el portal. Para el organizador es un beneficio sin costo para su público; para la marca, una acción medible, porque cada canje queda registrado. La proyección supone un acuerdo de USD 500 por mes desde el mes 13.
* **Preventas con empresas (no proyectado).** Billeteras, *exchanges* y otras empresas pueden pagar por una preventa exclusiva para sus usuarios, como hacen hoy los bancos con las tarjetas de crédito en los grandes recitales.

Con estos ingresos, el beneficio acumulado a 36 meses pasa de USD 151.058 a USD 165.950 sin sueldos, y el proyecto es rentable también pagando sueldos de USD 1.500 por persona desde el mes 11 (USD 9.950 a 36 meses) (`docs/negocio/rentabilidad.md`).

## **Cómo se financian otras ticketeras**

* **Eventbrite** cobra el cargo por entrada al comprador y, aparte, vende publicidad dentro de su plataforma (Eventbrite Ads) y una suscripción para organizadores (Eventbrite Premium, USD 69 por mes en EE.UU.). Eventbrite Ads creció 38 % interanual en el tercer trimestre de 2025, y la empresa espera que sus ingresos salgan esencialmente de la venta de entradas y de la publicidad (Eventbrite, resultados 2025).
* **Ticketmaster / Live Nation** combina la venta de entradas con un segmento de patrocinio y publicidad que facturó USD 1.329 millones en 2025, impulsado sobre todo por nuevos acuerdos de patrocinio (Live Nation, Form 10-K 2025).
* **Fever** cobra comisión por las entradas de terceros, pero además produce sus propios eventos (como Candlelight) y vende a organizadores y marcas servicios de posicionamiento, marketing y patrocinio (Fever).
* **Ticketeras argentinas** como Livepass o las de los estadios suman preventas exclusivas pagadas por bancos, que ofrecen cuotas sin interés a sus clientes (BBVA Argentina).
* **Las marcas de bebidas** patrocinan fiestas y festivales en Argentina con espacios propios y exclusividad en las barras: Corona con sus Sunset Sessions, Pepsi en Cosquín Rock, Fratelli Branca en Primavera Sound y Absolut en Creamfields.

La conclusión es que ninguna ticketera grande vive solo de la comisión: la combinan con publicidad para organizadores y con acuerdos con marcas. Carrot tiene una ventaja para esto último, porque los vouchers que patrocina una marca ya forman parte del protocolo y cada canje es verificable.

Actualmente la plataforma opera en *preprod* (red de prueba) y **no tiene ingresos**.

## **Ingresos futuros propuestos (no proyectados)**

Las siguientes fuentes son **propuestas** para etapas posteriores. No están implementadas, no se les asignan montos y no forman parte de la proyección financiera:

* **Servicios premium off-chain para organizadores:** herramientas de análisis de ventas, gestión avanzada de staff, personalización de la página del evento o soporte prioritario, cobrados como suscripción o cargo fijo. No afectan las reglas on-chain.
* **Comisión sobre el pago con tarjeta (*on-ramp*):** si el proveedor de *on-ramp* ofrece un esquema de reparto con la plataforma integradora. Depende de las condiciones comerciales del proveedor, que no fueron relevadas.
* **Comisión fija por entrada (`fee_fixed`):** el contrato ya admite una parte fija por entrada además del porcentaje; su uso queda sujeto al análisis de rentabilidad.

# **6\. Recursos Claves (Key Resources)**

**Intelectuales:**

* **Protocolo y contratos inteligentes:** seis validadores en Aiken (Plutus V3) —`event_policy`, `event`, `lot`, `tickets`, `ticket_reference` y `escrow`— con su especificación formal, fórmulas compartidas e invariantes (`spec/carrot.md`). Es el núcleo del producto y de su diferenciación.
* **Suite de pruebas:** 939 tests en Aiken (894 unitarios y 45 de propiedades), vectores de codificación CBOR verificados tanto en los contratos como en el código off-chain, y tests de punta a punta en un *devnet* local (`docs/pitch/carrot-pitch.html`, `spec/vectors/`).
* **SDK off-chain y aplicación:** SDK en MeshJS para construir todas las transacciones del protocolo, API en NestJS con Postgres y portales en Next.js (`README.md`, *Architecture*).
* **Marca e identidad visual:** nombre Carrot e identidad gráfica (`docs/identidad.jpeg`).
* **Código abierto:** el proyecto se publica bajo licencia MIT (`README.md`, *License*). La ventaja competitiva no reside en el secreto del código sino en la ejecución, la marca y la red de organizadores.

**Humanos:**

* El equipo inicial está conformado por los cuatro integrantes que construyeron el MVP, sin gastos de nómina al comienzo, organizados en cuatro líneas de trabajo (`README.md`, *Team*):
  * **L1 · On-chain: plataforma, eventos, lotes y venta primaria** — Franco Emanuel Morales.
  * **L2 · On-chain: entradas CIP-68, vouchers, reventa y escrow** — Iván Adolfo Ahumada.
  * **L3 · SDK off-chain (MeshJS)** — Ezequiel Arce.
  * **L4 · Aplicación: API (NestJS) y web (Next.js)** — Gian Franco Magliotti.
* El equipo carece hoy de un perfil comercial y legal dedicado; esas funciones se cubren con asesoría externa (sección 8) y se reparten entre los integrantes en la etapa de pilotos.

**Tecnológicos:**

* **Red Cardano:** la ejecución de los contratos, la custodia del escrow y la emisión de las entradas ocurren on-chain; el comprador paga la comisión de red.
* **contracts-library de IOG (Settings):** guarda la configuración de comisiones y la pausa de emergencia de la plataforma (`AGENTS.md`).
* **Proveedores de acceso a la cadena:** Koios (nivel público o con clave), con Blockfrost o Demeter como alternativas (`README.md`, *Try it*).
* **Infraestructura de la aplicación:** servidores para la API y la web, y base de datos Postgres para usuarios, nombres e imágenes de eventos e historial de entradas. Hoy existe un despliegue de demostración en Render (`render.yaml`).
* **Login social y billeteras:** UTXOS para el inicio de sesión con Google o email; billeteras CIP-30 como Lace.

**Financieros:**

* Los montos de inversión y costos operativos se detallan en la sección 9 (Estructura de Costos), a partir del análisis de rentabilidad (`docs/negocio/rentabilidad.md`).
* **Fondos para la asesoría legal:** pago único de USD 1.000 en la etapa 1.
* **Inversión máxima requerida:** USD 1.370 en el caso base, sin sueldos, con recupero en el mes 10 (`docs/negocio/rentabilidad.md`).
* **Sueldos:** con USD 1.000 por mes para cada integrante desde el mes 11, la inversión máxima sube a USD 21.341 y se recupera en el mes 30; con USD 1.500, la inversión máxima es de USD 46.687 y a 36 meses quedan USD -4.942, prácticamente en equilibrio. Sumando los ingresos complementarios (sección 5), el beneficio a 36 meses es de USD 61.950 con sueldos de USD 1.000 y de USD 9.950 con USD 1.500.
* **Capital de trabajo en ADA:** para los depósitos de *min-ADA* de la plataforma (UTxO de Settings y scripts de referencia) y las transacciones de despliegue en *mainnet*.

# **7\. Actividades Claves (Key Activities)**

Las actividades clave son las acciones más importantes que Carrot debe realizar para que el modelo funcione. Al tratarse de un mercado de dos lados sobre un protocolo on-chain, el modelo está dominado por actividades de **Plataforma/Red** (mantener el protocolo seguro y lograr masa crítica de organizadores y fans), complementadas por la **Solución de Problemas** (acompañar a cada organizador en la configuración de su evento). A continuación se ordenan por etapa.

**Etapa 1: Aspectos legales y regulatorios**

* **Correcciones de seguridad de los contratos:** corregir las brechas ya documentadas en la especificación (por ejemplo, la falta de verificación de longitud del comprador en la reventa, `spec/carrot.md` §7.4) y los hallazgos de las pruebas (`docs/testing/hallazgos-l2.md`).
* **Seguimiento de contracts-library:** fijar la versión de contracts-library y migrar a una versión estable cuando se publique, ya que hoy es *pre-release* y puede cambiar los *hashes* de los scripts (`README.md`, *Security*).
* **Encuadre legal y regulatorio:** determinar si la actividad requiere inscripción como PSAV ante la CNV (Ley 27.739, RG 1058/2025 y RG 1172/2026), definir la forma societaria, la facturación de las comisiones cobradas en ADA y su tratamiento impositivo, y redactar términos y condiciones y política de privacidad.
* **Definición del período de espera de Settings** para *mainnet*, de modo que los cambios de comisión se anuncien con antelación a los organizadores. Como la pausa de emergencia espera el mismo plazo, hay que equilibrar previsibilidad y velocidad de reacción.

**Etapa 2: Lanzamiento en *mainnet* y pilotos con organizadores**

* **Despliegue en *mainnet*:** lanzar Settings, publicar los scripts de referencia y registrar la credencial de *stake* del escrow (`just -f off-chain/Justfile deploy`).
* **Operación y monitoreo de la plataforma:** disponibilidad de la API y la web, indexado de entradas, relay de co-firmas y monitoreo de los eventos on-chain.
* **Gestión de pilotos:** selección de organizadores, acompañamiento en la creación del evento (staff, porcentajes, tope de reventa, regalía, vouchers), capacitación del staff en el escaneo y el canje, y presencia del equipo en los primeros eventos.
* **Medición:** entradas vendidas, tasa de reventa, tiempo hasta el reparto, incidencias en puerta y barra, y satisfacción de organizadores, staff y fans. Los datos que más pesan son el precio medio de la entrada, lo que cobran hoy las ticketeras de esos organizadores y cuántos fans pagan con tarjeta. Estas métricas reemplazarán los supuestos del análisis de rentabilidad.

**Etapa 3: Escalamiento comercial**

* **Habilitación del pago con tarjeta:** negociar la tarifa del *on-ramp* o evaluar alternativas, validarlo en *mainnet* para billeteras de login social y ampliar el público a fans sin billetera.
* **Precios en moneda local:** mostrar y fijar los precios en moneda local y convertirlos a ADA al crear el evento, para acotar el riesgo cambiario mientras no existan pagos en otras monedas.
* **Desarrollo de extensiones priorizadas por demanda:** cobro en *stablecoin* para eliminar la volatilidad del ADA, tipos de entrada, pagos fijos o por venta al staff y eventos gratuitos (`spec/carrot.md` §11). Cada extensión que cambie un validador exige actualizar la especificación y una nueva revisión de seguridad.
* **Captación de organizadores en escala:** alianzas con *venues* y productoras, contenido educativo y difusión de casos de los pilotos. La meta comercial que surge del análisis de rentabilidad es alcanzar el equilibrio de la etapa 3: unas 3.700 entradas vendidas por mes, equivalentes a unos 21 eventos, USD 56.000 de ventas brutas mensuales y alrededor de 14 organizadores activos, sin pagar sueldos. Con sueldos de USD 1.000 por persona, unas 12.300 entradas por mes (`docs/negocio/rentabilidad.md`).
* **Venta de destacados y acuerdos con marcas:** armar la oferta de eventos destacados en el portal y cerrar acuerdos de vouchers patrocinados con marcas, usando los datos de canje de los pilotos.
* **Gestión de comisiones:** revisar periódicamente `fee_bp`, `fee_fixed` y `resale_fee_bp` según el análisis de rentabilidad y la competencia, a través del mecanismo de propuesta y aplicación diferida de Settings.

**Actividades transversales**

* **Mantenimiento del protocolo y de la especificación** como contrato entre las líneas de trabajo, con integración continua que ejecuta todos los tests en cada cambio (`README.md`, *Contributing*).
* **Soporte a organizadores, staff y fans**, y gestión de la comunidad.

# **8\. Sociedades Claves (Key Allies)**

### Dado que Carrot es un protocolo que maneja fondos de terceros sobre infraestructura pública, el establecimiento de alianzas con proveedores de infraestructura, asesores y actores de la escena de eventos es un factor crítico de éxito. Estas sociedades permiten reducir costos de desarrollo, mitigar el riesgo técnico y legal, y compensar la falta inicial de posicionamiento de la marca.

### 

### **Proveedores de infraestructura y tecnología**

* **Input Output (IOG) — contracts-library:** provee el contrato Settings que guarda las comisiones y la pausa de emergencia, y la herramienta cardano-init con la que se generó el proyecto (`README.md`). Es una dependencia crítica: su versión debe mantenerse fijada y actualizarse en forma coordinada en Aiken y npm (`AGENTS.md`).
* **Ecosistema de desarrollo de Cardano:** Aiken (lenguaje de los validadores), MeshJS (SDK de transacciones) y Yaci DevKit (*devnet* local para pruebas).
* **Proveedores de acceso a la cadena:** Koios, con Blockfrost y Demeter como alternativas.
* **UTXOS y proveedores de *on-ramp*:** UTXOS brinda login social con billetera asociada y, en *mainnet*, acceso al *on-ramp* con tarjeta de Mercuryo (`web/components/add-funds.tsx`). Antes de la etapa 3 corresponde negociar la tarifa del *on-ramp* (hoy hasta 5,5 %, mínimo EUR 1) o evaluar proveedores alternativos, ya que de ese costo depende la ventaja de precio para el fan sin billetera.
* **Proveedor de *hosting*:** para la API, la web y la base de datos (hoy, Render para la demostración).

### **Aliados de seguridad y cumplimiento**

* **Consultoría legal y contable externa:** encuadre regulatorio de la actividad (CNV/PSAV), forma societaria, facturación de comisiones en ADA, protección de datos personales y términos y condiciones.

### **Aliados estratégicos y canales indirectos**

* **Organizadores piloto:** productores de fiestas, clubes y festivales independientes que validan el producto en eventos reales. Son aliados clave porque sus casos son la principal herramienta de venta frente a otros organizadores.
* ***Venues* y colectivos de la escena:** clubes y productoras que agrupan varios eventos y pueden incorporar organizadores en bloque.
* **Comunidad y fondos del ecosistema Cardano:** comunidades locales, hackathones y programas como Project Catalyst, como fuente de difusión y de usuarios cripto-nativos.
* **Marcas y empresas patrocinadoras:** marcas de bebidas, billeteras y otras empresas que financian vouchers, preventas o la presencia en el portal, como fuente de ingresos complementarios y de difusión.
* **Billeteras y otras dApps:** como el protocolo es abierto, cualquier billetera o dApp puede integrar la compra y reventa de entradas de Carrot, y la plataforma cobra su comisión igual, ya que la exigen los contratos.

# **9\. Estructura de Costos (Cost Breakdown)**

Se dividió el proyecto en tres etapas. El equipo (cuatro integrantes) **no cobra sueldo** en el caso base: son los dueños y se reparten el beneficio. El efecto de pagar sueldos se muestra al final de la sección. Los valores están en USD. Los ingresos se cobran en ADA y se convierten a USD al tipo de cambio de referencia de USD 0,1242 por ADA (CoinGecko y Kraken, 13 de diciembre de 2026). La proyección usa la comisión de la plataforma, que surge del análisis de rentabilidad: **4 % del precio en la venta primaria, sin parte fija, y 3 % del precio original en la reventa**. Las cifras y los supuestos detrás de ellas están en `docs/negocio/rentabilidad.md`.

### **1° Etapa: Aspectos legales y regulatorios**

* **Duración estimada:** 4 meses (meses 1 a 4)
* **Objetivo:** Constituir la sociedad, obtener una opinión legal sobre el encuadre regulatorio (si Carrot debe inscribirse como PSAV ante la CNV, RG 1058/2025, con el capítulo PSAV sustituido por la RG 1172/2026, dado que no custodia fondos) y ordenar la facturación.
* **Costos fijos mensuales (USD):** $0
* **Costos únicos de la etapa (USD):**
  * Consultoría legal externa (sociedad, PSAV/CNV, términos y condiciones), pago único (mes 1): $1.000
* **Costos variables mensuales (USD):** $0 (no hay ventas: los contratos siguen en la red de prueba)

***Total mensual estimado:** $0* (sin contar costos únicos)

### **2° Etapa: Lanzamiento en mainnet y pilotos**

* **Duración estimada:** 6 meses (meses 5 a 10)
* **Objetivo:** Desplegar Settings, reference scripts y la credencial de stake del escrow en mainnet, operar la API y la web en un plan pago y hacer pilotos con organizadores cripto-nativos para validar demanda y comisión.
* **Costos fijos mensuales (USD):**
  * Hosting Render: 2 web services 1 CPU/2 GB (API y web): $50
  * Render Postgres 0,5 CPU/1 GB: $19
  * Render workspace Professional: $25
  * Proveedor de cadena Koios Pro (500.000 req/día): $30
  * Dominio: $1,25
  * Login social UTXOS (plan gratuito): $0
  * Marketing y comunidad (contenido, meetups): $200
  * Contador: $150
* **Costos únicos de la etapa (USD):**
  * Despliegue en mainnet (≈110 ADA) (mes 5): $14
* **Costos variables mensuales (USD, promedio proyectado de la etapa):**
  * IVA incluido en la comisión (21/121 de lo cobrado): $154
  * Ingresos Brutos (5,5 % del ingreso neto de IVA): $40
  * Conversión de ADA a moneda local (1 %): $9
  * Soporte e infraestructura por evento (USD 2 × 13 eventos/mes): $26

***Total mensual estimado:** $704* (sin contar costos únicos)

La comisión de red de cada venta la paga el comprador, por lo que una venta no le cuesta nada en cadena a la plataforma. El despliegue en mainnet (Settings, reference scripts y registro de la credencial de stake del escrow) cuesta unos 110 ADA, según lo medido en preprod (`docs/deploy/preprod.md`).

### **3° Etapa: Escalamiento comercial (pago con tarjeta y más organizadores)**

* **Duración estimada:** desde el mes 11 (se proyecta hasta el mes 36)
* **Objetivo:** Integrar un on-ramp con tarjeta para fans sin billetera, ampliar la base de organizadores con marketing pago y sostener soporte y cumplimiento.
* **Costos fijos mensuales (USD):**
  * Hosting Render: 2 web services 2 CPU/4 GB: $170
  * Render Postgres 1 CPU/2 GB: $40
  * Render workspace Professional: $25
  * Proveedor de cadena Koios Premium (1,2 M req/día): $75
  * Login social UTXOS (plan pago): $99
  * Dominio, monitoreo y correo transaccional: $21,25
  * Herramienta de soporte (help desk): $50
  * Agencia de marketing y publicidad: $1.000
  * Contador (responsable inscripto): $250
* **Costos variables mensuales (USD, promedio proyectado de la etapa):**
  * IVA incluido en la comisión (21/121 de lo cobrado): $1.738
  * Ingresos Brutos (5,5 % del ingreso neto de IVA): $455
  * Conversión de ADA a moneda local (1 %): $100
  * Soporte e infraestructura por evento (USD 2 × 91 eventos/mes): $181

***Total mensual estimado:** $4.204* (no hay costos únicos)

El *on-ramp* con tarjeta (Mercuryo, integrado a través de UTXOS) lo paga el fan (hasta 5,5 %, mínimo EUR 1) y no es ingreso ni costo de la plataforma; sí reduce la demanda y la adopción, y está incluido en el modelo como fricción.

| Mes | Etapa | Ingreso venta primaria | Ingreso reventa | Ingresos total | Costos fijos | Costos variables | Total costos | Beneficio neto acumulado |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | 1 | 0 | 0 | 0 | 1.000 | 0 | 1.000 | -1.000 |
| 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | -1.000 |
| 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | -1.000 |
| 4 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | -1.000 |
| 5 | 2 | 262 | 8 | 271 | 489 | 70 | 559 | -1.288 |
| 6 | 2 | 514 | 17 | 530 | 475 | 137 | 612 | -1.370 |
| 7 | 2 | 754 | 24 | 779 | 475 | 201 | 676 | -1.267 |
| 8 | 2 | 985 | 32 | 1.017 | 475 | 263 | 738 | -988 |
| 9 | 2 | 1.206 | 39 | 1.246 | 475 | 322 | 797 | -539 |
| 10 | 2 | 1.418 | 46 | 1.464 | 475 | 378 | 853 | 72 |
| 11 | 3 | 2.674 | 81 | 2.754 | 1.730 | 681 | 2.411 | 415 |
| 12 | 3 | 3.067 | 92 | 3.160 | 1.730 | 781 | 2.511 | 1.064 |
| 13 | 3 | 3.474 | 105 | 3.579 | 1.730 | 884 | 2.615 | 2.028 |
| 14 | 3 | 3.896 | 117 | 4.013 | 1.730 | 992 | 2.722 | 3.319 |
| 15 | 3 | 4.333 | 131 | 4.463 | 1.730 | 1.103 | 2.833 | 4.950 |
| 16 | 3 | 4.787 | 144 | 4.931 | 1.730 | 1.219 | 2.949 | 6.932 |
| 17 | 3 | 5.259 | 159 | 5.418 | 1.730 | 1.339 | 3.069 | 9.281 |
| 18 | 3 | 5.751 | 173 | 5.925 | 1.730 | 1.464 | 3.194 | 12.011 |
| 19 | 3 | 6.264 | 189 | 6.453 | 1.730 | 1.595 | 3.325 | 15.139 |
| 20 | 3 | 6.799 | 205 | 7.004 | 1.730 | 1.731 | 3.461 | 18.682 |
| 21 | 3 | 7.358 | 222 | 7.580 | 1.730 | 1.873 | 3.603 | 22.659 |
| 22 | 3 | 7.942 | 239 | 8.182 | 1.730 | 2.022 | 3.752 | 27.089 |
| 23 | 3 | 8.554 | 258 | 8.812 | 1.730 | 2.177 | 3.908 | 31.993 |
| 24 | 3 | 9.194 | 277 | 9.471 | 1.730 | 2.340 | 4.071 | 37.393 |
| 25 | 3 | 9.864 | 297 | 10.162 | 1.730 | 2.511 | 4.241 | 43.313 |
| 26 | 3 | 10.567 | 319 | 10.886 | 1.730 | 2.690 | 4.420 | 49.779 |
| 27 | 3 | 11.304 | 341 | 11.645 | 1.730 | 2.878 | 4.608 | 56.816 |
| 28 | 3 | 12.078 | 364 | 12.442 | 1.730 | 3.074 | 4.805 | 64.453 |
| 29 | 3 | 12.889 | 389 | 13.278 | 1.730 | 3.281 | 5.011 | 72.720 |
| 30 | 3 | 13.741 | 414 | 14.155 | 1.730 | 3.498 | 5.228 | 81.647 |
| 31 | 3 | 14.635 | 441 | 15.076 | 1.730 | 3.726 | 5.456 | 91.267 |
| 32 | 3 | 15.574 | 470 | 16.044 | 1.730 | 3.965 | 5.695 | 101.616 |
| 33 | 3 | 16.561 | 499 | 17.060 | 1.730 | 4.216 | 5.946 | 112.731 |
| 34 | 3 | 17.597 | 531 | 18.127 | 1.730 | 4.479 | 6.210 | 124.648 |
| 35 | 3 | 18.685 | 563 | 19.249 | 1.730 | 4.757 | 6.487 | 137.410 |
| 36 | 3 | 19.828 | 598 | 20.426 | 1.730 | 5.047 | 6.778 | 151.058 |

*Valores expresados en USD, antes del impuesto a las ganancias. Los costos fijos incluyen los costos únicos: consultoría legal externa (mes 1, $1.000); despliegue en mainnet (mes 5, $14).*

Para cubrir los costos fijos de la etapa 3 (USD 1.730 por mes) solo con comisiones, y tomando un precio medio de entrada vendida de USD 15,05 (121 ADA), la plataforma recibe en promedio USD 0,620 por entrada vendida (comisión primaria más la parte de reventa) y retiene USD 0,467 después de IVA, Ingresos Brutos, conversión y soporte. Se necesitan entonces unas **3.705 entradas vendidas por mes**, equivalentes a **21 eventos** de 178 entradas vendidas cada uno (capacidad media de 350 con la ocupación proyectada) y a unos **USD 55.772 de ventas brutas (GMV) por mes**, es decir, alrededor de 14 organizadores activos que hacen 1,5 eventos por mes. En la etapa 2, con costos fijos de USD 475, alcanzan 1.048 entradas por mes (9 eventos de pilotos).

En la proyección, el primer mes con beneficio mensual positivo es el **mes 7**, con 8 organizadores activos, 11 eventos y 1.274 entradas vendidas: ingresos por USD 779 frente a costos por USD 676.

A nivel acumulado, la **inversión máxima requerida es de USD 1.370 en el mes 6** y se recupera completamente en el **mes 10**, desde el cual el beneficio neto acumulado ya no vuelve a ser negativo.

**Sensibilidad con sueldos.** Si desde el mes 11 se pagan sueldos a los 4 integrantes:

| Sueldo por persona | Beneficio acumulado a 36 meses | Inversión máxima | Mes de recupero |
| :---: | :---: | :---: | :---: |
| Sin sueldo | 151.058 | 1.370 | 10 |
| USD 1.000 | 47.058 | 21.341 | 30 |
| USD 1.500 | -4.942 | 46.687 | No se alcanza en 36 meses |

**Ingresos complementarios.** Además de la comisión por entrada, la plataforma cobra por destacar eventos en el portal y por acuerdos con marcas. La proyección supone que 10 % de los eventos paga USD 30 por aparecer destacado desde el mes 11, y un acuerdo con una marca de USD 500 por mes desde el mes 13. Sobre estos ingresos se aplican IVA e Ingresos Brutos.

| Sueldo por persona | Solo comisiones: beneficio a 36 meses | Con ingresos complementarios: beneficio a 36 meses | Mes de recupero con ingresos complementarios |
| :---: | :---: | :---: | :---: |
| Sin sueldo | 151.058 | 165.950 | 10 |
| USD 1.000 | 47.058 | 61.950 | 28 |
| USD 1.500 | -4.942 | 9.950 | 35 |

El análisis completo, con los supuestos, el punto de equilibrio completo, los escenarios (Monte Carlo y grilla de comisiones), la sensibilidad al precio del ADA y la justificación de la comisión, se encuentra en `docs/negocio/rentabilidad.md`.

## Fuentes

**Del repositorio**

* `README.md` — descripción, modelo de negocio, despliegue en *preprod*, equipo y seguridad.
* `spec/carrot.md` — actores (§2), reglas de los validadores (§7), fórmulas (§8), invariantes (§10) y extensiones (§11).
* `docs/Carrot - Análisis y Diseño.md` — funcionalidades, costo de gestión, staff, reventa y funcionalidades futuras.
* `docs/pitch/carrot-pitch.html` — propósito, mercado, competencia, estado del proyecto y fuentes del pitch.
* `docs/plan/README.md` — líneas de trabajo y arquitectura.
* `off-chain/src/cli.ts` — valores por defecto de las comisiones al desplegar.
* `on-chain/lib/carrot/utils.ak` — precio mínimo de entrada (`min_ticket_price`).
* `web/components/add-funds.tsx` — integración del *on-ramp* (solo *mainnet*, no verificada).
* `off-chain/src/carrot/quote.ts` y `off-chain/src/carrot/tx/buyTicket.ts` — relleno de la comisión hasta *min-UTxO*.
* `docs/negocio/rentabilidad.md` — análisis de rentabilidad, comisión, supuestos de mercado y estructura de costos (sección 9). Las fuentes de los costos de la sección 9 están listadas en ese documento.

**Externas**

* U.S. GAO, "Event Ticket Sales: Market Characteristics and Consumer Protection Issues", GAO-18-347, abril de 2018: https://www.gao.gov/products/GAO-18-347
* Congressional Research Service, "Tickets for Live Entertainment Events", R48179, actualizado el 22 de abril de 2025: https://www.everycrsreport.com/files/2025-04-22_R48179_cd0e6982c75e41850c007457526ff96c2371fa63.html
* U.S. FTC, "The Rule on Unfair or Deceptive Fees: Frequently Asked Questions" (vigente desde el 12 de mayo de 2025): https://www.ftc.gov/business-guidance/resources/rule-unfair-or-deceptive-fees-frequently-asked-questions
* U.S. FTC, "FTC Sues Live Nation and Ticketmaster for Engaging in Illegal Ticket Resale Tactics…", 18 de septiembre de 2025: https://www.ftc.gov/node/299426
* Executive Order 14254, "Combating Unfair Practices in the Live Entertainment Market", 31 de marzo de 2025: https://www.federalregister.gov/documents/2025/04/03/2025-05906
* Eventbrite, página de precios para organizadores (consultada en diciembre de 2026): https://www.eventbrite.com/organizer/pricing/
* La Nación, "Polémica en el show: mitos y verdades del service charge", 19 de diciembre de 2018, actualizado el 10 de enero de 2024: https://lanacion.com.ar/economia/negocios/polemica-en-el-show-mitos-y-verdades-del-service-charge-nid2203716
* Honorable Cámara de Diputados de la Nación, proyecto de ley 2984-D-2025: https://www4.hcdn.gob.ar/dependencias/dsecretaria/Periodo2025/PDF2025/TP2025/2984-D-2025.pdf
* Perfil, "Vender entradas online en Argentina", 27 de junio de 2025 (espacio no editorial): https://noticias.perfil.com/noticias/espacio-no-editorial/vender-entradas-online-argentina.phtml
* Ticket Fairy, comparativa "Livepass vs Passline": https://www.ticketfairy.com/compare/ticketing/livepass-vs-passline
* StubHub Newsroom, "Understanding ticket fees: why they exist and what they cover", 4 de junio de 2026: https://newsroom.stubhub.com/2026/06/04/understanding-ticket-fees-why-they-exist-and-what-they-cover/
* Decrypt (comunicado patrocinado de Chainwire), "New RWA use case unlocked as OPEN launches onchain ticketing ecosystem", 26 de marzo de 2024: https://decrypt.co/223495/new-rwa-usecase-unlocked-as-open-launches-onchain-ticketing-ecosystem
* itechguides, "5 NFT ticketing platforms to watch and what they actually do": https://www.itechguides.com/5-nft-ticketing-platforms-to-watch-and-what-they-actually-do
* Project Catalyst, propuesta Fund 14 "CardanoBeam: rebooting DePIN event management": https://projectcatalyst.io/funds/14/cardano-use-cases-concepts/cardanobeam-rebooting-depin-event-management
* HackQuest, proyecto dTick: https://hackquest.io/projects/dTick
* Forbes Argentina, "Argentina, líder regional en adopción de criptomonedas" (datos del índice de Chainalysis 2025): https://www.forbesargentina.com/money/argentina-lider-regional-adopcion-criptomonedas-porque-avanza-revolucion-digital-america-latina-n78387
* CNV, Resolución General 1058/2025 (Proveedores de Servicios de Activos Virtuales): https://www.argentina.gob.ar/normativa/nacional/norma-410635/texto
* Presidencia de la Nación, "Regulación de los Proveedores de Servicios de Activos Virtuales (PSAV)": https://www.argentina.gob.ar/noticias/regulacion-de-los-proveedores-de-servicios-de-activos-virtuales-psav
* Eventbrite, "Eventbrite's Ticketing Fees" (paquetes heredados, Argentina 5,99 % / 6,99 %): https://support.eventbrite.com/hc/en-us/articles/34868013324818-Eventbrite-s-Ticketing-Fees
* Leslie, P. y Sorensen, A., "Resale and Rent-Seeking: An Application to Ticket Markets", Review of Economic Studies, 2014, NBER w15476: https://www.nber.org/papers/w15476
* Mercuryo, "What fees do you charge": https://help.mercuryo.io/hc/en-gb/articles/14495507432989-What-fees-do-you-charge
* Transak, "How does Transak calculate prices and fees": https://support.transak.com/en/articles/7845942-how-does-transak-calculate-prices-and-fees
* Eventbrite Argentina, precios: https://www.eventbrite.com.ar/organizer/pricing/
* Tikzet, precios: https://www.tikzet.com/pricing
* Eventloop, precios: https://eventloop.ar/precios
* Chainalysis, índice global de adopción 2025: https://www.chainalysis.com/blog/2025-global-crypto-adoption-index/
* CNV, Resolución General 1172/2026: https://www.boletinoficial.gob.ar/detalleAviso/primera/348986/20261015
* Precio de referencia del ADA (USD 0,1242 al 13/12/2026): CoinGecko API (`simple/price?ids=cardano`) y Kraken API (`Ticker?pair=ADAUSD`), según `docs/negocio/rentabilidad.md`.
* Eventbrite, resultados del tercer trimestre de 2025: https://www.sec.gov/Archives/edgar/data/1475115/000147511525000114/ebq32025earningspressrelea.htm
* Eventbrite, carta a los accionistas del cuarto trimestre de 2024 (ingresos esperados de entradas y publicidad): https://www.sec.gov/Archives/edgar/data/1475115/000147511525000025/q4shareholderletterfinal.htm
* Eventbrite, precios y planes (Eventbrite Ads y Eventbrite Premium): https://www.eventbrite.co.uk/help/en-gb/articles/193833/ y https://www.eventbrite.dk/help/da/articles/193833/
* Live Nation Entertainment, Form 10-K 2025 (segmento Sponsorship & Advertising): https://www.sec.gov/Archives/edgar/data/1335258/000133525826000009/lyv-20251231.htm
* Fever, servicios para organizadores y marcas: https://business.feverup.com
* BBVA Argentina, preventa exclusiva para Ed Sheeran en Livepass: https://www.bbva.com/es/ar/economia-y-finanzas/ed-sheeran-en-huracan-como-acceder-a-la-preventa-exclusiva-de-entradas-con-bbva/
* Insider Latam, Corona Sunset Sessions: https://insiderlatam.com/?p=110995
* Infonegocios, Pepsi en Cosquín Rock: https://infonegocios.info/nota-principal/pepsi-copa-la-parada-en-cordoba-belgrano-talleres-dogos-xv-mionca-oktoberfest-y-hasta-cosquin-rock-para-hacer-branca-con-pepsi-black
* Infobae, Primavera Sound Buenos Aires (Fratelli Branca): https://www.infobae.com/inhouse/2022/11/23/primavera-sound-buenos-aires-como-fue-la-experiencia-inmersiva-del-festival/
* Caras, Creamfields 2024 (Absolut): https://caras.perfil.com/noticias/empresas-y-protagonistas/creamfields-2024-asi-fue-el-vip-exclusivo-con-celebridades.phtml
