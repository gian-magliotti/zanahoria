# Carrot: análisis de rentabilidad, comisiones óptimas y estructura de costos

*Documento del equipo de negocio, 13 de diciembre de 2026. Las cifras de resultados salen de una simulación propia del equipo (proyección mensual, grilla de comisiones, punto de equilibrio, escenarios y Monte Carlo con semilla fija), con los supuestos de la sección 3 y el método de la sección 4. Lo que no surge de una fuente se marca como **supuesto**; los costos fijos son **datos del equipo**. 100 bp = 1 %.*

## 1. Resumen

* **Comisión de la plataforma: 4 % en la venta (`fee_bp` = 400), sin parte fija (`fee_fixed` = 0) y 3 % en la reventa (`resale_fee_bp` = 300).** Son los valores que usa Carrot en *preprod* y con los que se lanza *mainnet*. El rango defendible en la venta es de 3,5 % a 4,5 %.
* **No es la comisión que más gana en el modelo** (esa es 5,75 %): es un compromiso. Mejora a 3,5 % en la mayoría de los sorteos, y subir a 4,5 % ya no es una mejora clara en las lecturas prudentes. El costo del protocolo para el fan queda en 6,2 % del precio, apenas arriba del tope de 6 % que se había fijado el equipo. Si ese tope no se toca, la comisión es 3,75 %.
* **Escenario base, sin sueldos:** primer mes sin pérdida, el 7; inversión máxima de USD 1.370 (mes 6); recupero en el mes 10; USD 37.393 acumulados a 24 meses y USD 151.058 a 36 meses.
* **Punto de equilibrio en la etapa 3:** 3.705 entradas por mes, unos 21 eventos y 14 organizadores activos. Con sueldos de USD 1.000 para los cuatro integrantes, 12.270 entradas; con USD 1.500, 16.552.
* **Con sueldos desde el mes 11:** con USD 1.000 por persona el beneficio a 36 meses es de USD 47.058 y el recupero llega en el mes 30. Con USD 1.500 queda prácticamente en equilibrio (USD -4.942). El sueldo que el proyecto puede pagar quedando justo en cero a 36 meses es de USD 1.452 por persona.
* **El volumen y el precio pesan más que la comisión.** Con una entrada media de USD 10 el beneficio a 36 meses baja a USD 38.546. El único parámetro que por sí solo impide recuperar la inversión es una competencia que cobre 5 % o menos.
* **Con tarjeta se pierde la ventaja de precio:** en una entrada de USD 15 el fan paga 12,2 % de cargos no reembolsables, contra 12 % de la competencia. Con ADA en la billetera paga 4,4 %.
* **Ingresos complementarios:** además de la comisión, la plataforma cobra por destacar eventos en el portal y por acuerdos con marcas. Con estos ingresos el beneficio a 36 meses sube a USD 165.950 sin sueldos, a USD 61.950 con sueldos de USD 1.000 y a USD 9.950 con sueldos de USD 1.500.
* **Probabilidad de recuperar la inversión en 36 meses, sin sueldos (solo comisiones):** 96 % en el Monte Carlo independiente, 76–90 % con lecturas más prudentes, 77 % con precios locales y 49 % con todo junto. Con sueldos de USD 1.000, entre 27 % y 72 %. Son probabilidades dentro del modelo.

## 2. Cómo gana dinero Carrot (lo que dice el código)

* **Venta primaria:** `platform_fee(price) = fee_fixed + price × fee_bp / 10 000`, en lovelace y con división entera (`spec/carrot.md` §8). El contrato exige que a la plataforma se le pague al menos ese monto (§7.3, `Buy`).
* **Reventa:** la plataforma cobra `original_price × resale_fee_bp / 10 000`, sobre el precio **original**. El organizador cobra aparte su regalía, que también paga el fan (§7.4 y §8).
* **Mínimo de hecho:** una salida de Cardano no puede tener menos ADA que el mínimo de la red. Si la comisión queda por debajo, el SDK la completa hasta unos **0,97 ADA**; lo paga el comprador y lo recibe la plataforma (`off-chain/src/carrot/quote.ts`, `tx/buyTicket.ts`, `tx/resale.ts`).
* **Costo en cadena para la plataforma:** cero por venta. La comisión de red la paga el comprador: 0,447 ADA por compra y 0,41 ADA por reventa, medidos en preprod (`docs/deploy/preprod.md`). Además deja 2,836 ADA de depósitos, que recupera al quemar la entrada después del evento, menos la comisión de red de esas transacciones (unos 0,56 ADA).
* **Costo en cadena para el organizador:** crear, distribuir, liberar y cerrar cuesta unos 27 ADA por evento (estimado con transacciones de preprod). Cerca de 20 ADA son el depósito del evento, que queda bloqueado para siempre (`spec/carrot.md`, D-19). Si Carrot lo pagara, el beneficio a 36 meses bajaría unos USD 8.160 y el recupero se atrasaría un mes.
* **Cancelaciones:** se devuelve solo el precio de la entrada; la comisión no. Por eso no se modelan.
* **Comisión global:** `Settings` es único, así que no hay comisión por organizador. Cambiarla requiere *propose* + *apply*, con el período de espera que se fije en mainnet. **La pausa de emergencia usa el mismo mecanismo y también espera** (D-17): hay que elegir un plazo que dé previsibilidad sin dejar la pausa inútil.
* **Ingresos complementarios (fuera de la cadena):** además de la comisión, la plataforma cobra a organizadores y empresas por servicios del portal: **eventos destacados** (posición preferencial en la página de eventos, pagada por el organizador) y **acuerdos con marcas** (por ejemplo, una marca de bebidas que financia los vouchers de tragos incluidos en las entradas, que el protocolo ya emite y canjea). Estos cobros no pasan por los contratos y se facturan en moneda local.

Costo para el fan de una entrada de USD 15:

| Concepto | 2,5 % / 1 %, con ADA en la billetera | 4 % / 3 %, con ADA en la billetera | 4 % / 3 %, pagando con tarjeta (on-ramp) |
|---|---:|---:|---:|
| Comisión de plataforma | USD 0,37 (2,5 %) | USD 0,60 (4,0 %) | USD 0,60 (4,0 %) |
| Fee de red | USD 0,06 (0,4 %) | USD 0,06 (0,4 %) | USD 0,06 (0,4 %) |
| Depósitos de min-ADA (reembolsables al quemar) | USD 0,35 (2,3 %) | USD 0,35 (2,3 %) | USD 0,35 (2,3 %) |
| On-ramp (Mercuryo: 5,5 %, mín. EUR 1) | USD 0,00 (0,0 %) | USD 0,00 (0,0 %) | USD 1,17 (7,8 %) |
| **Total no reembolsable** | **USD 0,43 (2,9 %)** | **USD 0,66 (4,4 %)** | **USD 1,83 (12,2 %)** |

Referencia: cargo de la competencia base 12 % (USD 1,80).

## 3. Supuestos

Cada parámetro tiene su fuente o la razón por la que se supone. Los principales:

| Variable | Base | Pesimista – optimista | Fuente / justificación |
|---|---:|---|---|
| ADA/USD | 0,1242 | 0,0621 – 0,1863 (±50 %) | CoinGecko API y Kraken (ADAUSD), 13/12/2026 |
| Cargo total de la competencia (primaria) | 12 % | 5 % – 18 % | Argentina: *service charge* de 10–15 % (La Nación). Pesimista: ticketeras de bajo costo con tarifa fija por entrada (Tikzet ARS 256; Eventloop con QR, ARS 190–300) más Mercado Pago, 2,6–9,2 % en una entrada de USD 15 según el plazo de cobro. Eventbrite EE.UU. 3,7 % + USD 1,79 + 2,9 % (≈18,5 % en una entrada de USD 15). Promedio GAO EE.UU. 27 % (GAO-18-347) |
| Cargo de la competencia (reventa) | 15 % | 10 % – 25 % | Supuesto conservador frente al 31 % de GAO para el mercado secundario |
| Precio medio de entrada | USD 15 (≈121 ADA) | 10 – 22 | **Supuesto del equipo.** Como referencia, una entrada de club relevada en Atrápalo (2026) costaba ARS 10.000–20.000, unos USD 6–12 al oficial de ARS 1.655 (dolarapi.com, 11/12/2026); la sección 5.4 muestra el resultado con USD 10 y 12. Distribución lognormal con σ = 0,6 |
| Capacidad media por evento | 350 | 200 – 600 | **Supuesto** (club 150–500, festival chico 1.000–3.000). No hay estadística pública argentina |
| Ocupación sin fricciones (etapa 2 / etapa 3) | 35 % / 60 % | 20–50 % / 40–75 % | **Supuesto.** En la etapa 2 solo compran fans con billetera; en la etapa 3 hay on-ramp |
| Eventos por organizador por mes | 1,5 | 1 – 2,5 | **Supuesto** |
| Tasa de reventa | 5 % | 3 % – 12 % | Recitales en EE.UU.: entre 4 y 5 % de las entradas se revende, con picos de 17 % (Leslie y Sorensen, NBER w15476; es una cota inferior) |
| Recargo de reventa | +10 % | 0 – +20 % | **Supuesto**, siempre bajo el tope del organizador |
| Regalía del organizador | 5 % | — | **Supuesto** (mismo valor que en `quote.test.ts`) |
| Organizadores potenciales por mes, etapa 2 | 3 | 1,5 – 5 | **Supuesto.** Llegan por contacto directo del equipo y la comunidad Cardano, sin pauta paga |
| Organizadores potenciales por mes, inicio de la etapa 3 | 6 | 4 – 12 | **Supuesto.** De cada 8 organizadores potenciales se estima que unos 5 llegan sin pauta paga (contacto directo, comunidad y recomendaciones del staff y de otros organizadores) y unos 3 con una agencia de USD 3.000. Con la agencia en USD 1.000 se conserva la parte orgánica y la paga baja a un tercio: 5 + 1 = 6 |
| Crecimiento mensual de la adquisición (etapa 3) | 6 % | 2 % – 10 % | **Supuesto** |
| Techo de organizadores activos | 1.500 | 800 – 3.000 | **Supuesto** (Argentina y la región) |
| Baja mensual de organizadores (*churn*) | 4 % | 7 % – 2,5 % | **Supuesto** |
| Fans que pagan con tarjeta en la etapa 3 | 50 % | 80 % – 30 % | **Supuesto** |
| Costo del on-ramp | 5,5 %, mínimo EUR 1 | 3,5 %, mínimo USD 1 | Mercuryo, *What fees do you charge*. Transak cobra 5,5 % + EUR 1 con tarjetas que no son en euros, así que hoy no es más barato: el valor optimista supone negociar la tarifa |
| Elasticidad del fan al costo total | 1,5 | 2,5 – 0,8 | **Supuesto sin dato empírico** |
| Elasticidad de la reventa | 2 | 4 – 1 | **Supuesto sin dato empírico** |
| Pendiente de la curva de adopción (k) | 40 | 20 – 80 | **Supuesto sin dato empírico** |
| Ahorro neto con el que se cambia la mitad de los organizadores (g₀) | 3 puntos | 5 – 2 | **Supuesto** (fricción de adoptar cripto) |
| Valor del escrow, el tope de reventa y el reparto al staff | 2 puntos | 0 – 4 | **Supuesto** |
| Peso percibido de los depósitos de min-ADA | 50 % | 100 % – 20 % | **Supuesto** (se recuperan recién al quemar la entrada) |
| IVA incluido en la comisión / Ingresos Brutos / conversión | 21 % / 5,5 % / 1 % | — | IVA general; Ingresos Brutos CABA para intermediación (Ley 6927, art. 18). **A validar con un contador.** Juntos equivalen al 22,9 % de lo cobrado |
| Costos fijos por etapa | ver sección 9 | — | **Datos del equipo.** Infraestructura según Render (render.com/pricing) y Koios (koios.rest/tiers.html); UTXOS no publica precios |
| Sueldos (solo en la sensibilidad) | USD 1.000 y 1.500 por persona desde el mes 11 | — | **Supuesto.** Un semisenior local ronda USD 1.500 (developargentina.com). El caso base no paga sueldos: el beneficio es de los socios |
| Eventos destacados | 10 % de los eventos paga USD 30, desde el mes 11 | — | **Supuesto.** En Eventbrite Ads el organizador elige un presupuesto diario desde unos USD 5, y muchas campañas cuestan menos de USD 200 en total (Eventbrite) |
| Acuerdos con marcas | USD 500 por mes desde el mes 13 | — | **Supuesto.** Las marcas de bebidas patrocinan fiestas y festivales en Argentina (Corona, Pepsi, Fratelli Branca, Absolut) |

## 4. Metodología

**Horizonte y etapas.** El modelo es mensual y cubre 36 meses: la etapa 1 va de los meses 1 a 4 (aspectos legales y regulatorios, sin ventas), la etapa 2 de los meses 5 a 10 (mainnet y pilotos con fans cripto-nativos) y la etapa 3 desde el mes 11 (on-ramp y marketing pago). Los costos son en USD. Los precios de las entradas se fijan en USD y se cobran en ADA al tipo de cambio del momento; el caso alternativo, con precios fijados en ADA, se trata en la sección 5.5.

**Precios.** La distribución de precios es lognormal con media de USD 15 y σ = 0,6, discretizada en 12 cuantiles equiprobables, con el piso de 2 ADA del protocolo. Para cada precio *p* se calculan la comisión que recibe la plataforma (con el relleno a min-UTxO), la fee de red, los depósitos ponderados y el on-ramp, que se aplica en la etapa 3 a la fracción de fans que paga con tarjeta. Con todo eso se obtiene el costo extra efectivo para el fan, *f_eff = extra / p*.

**Adopción de organizadores.** La adopción sigue una curva logística sobre la brecha de costo frente a la competencia:
`A = 1 / (1 + exp(−k · (brecha − g₀)))`, con `brecha = (c + v − f_eff) + tasa_reventa · (c_reventa − f_eff_reventa)`.
La forma logística se eligió porque el organizador decide de manera discreta (se cambia o no) y porque refleja dos hechos esperables: con poco ahorro no conviene cambiarse por la fricción de adoptar cripto, y por encima de cierto ahorro la adopción se satura. Los organizadores nuevos de cada mes son los potenciales × *A* × (1 − activos / techo), y los activos se reducen cada mes por el *churn*.

**Demanda del fan.** Se usa una elasticidad constante respecto del costo total: `entradas = capacidad × ocupación × ((p + extra) / p)^(−ε)`, con un máximo igual a la capacidad. La reventa se modela igual, con su propia elasticidad.

**Resultado del mes.** El ingreso es la comisión primaria más la de reventa, convertidas a USD. A ese ingreso se le restan los costos fijos de la etapa, los costos únicos, los costos variables (22,9 % del ingreso más USD 2 por evento) y, en la sensibilidad, los sueldos. El resultado es antes del impuesto a las ganancias.

**Optimización.** Se recorren dos grillas:
* Una grilla determinística para el escenario base, con 5.166 combinaciones: `fee_bp` de 0 a 1.000 de a 25, `fee_fixed` ∈ {0; 0,5; 1; 2; 3; 5} ADA y `resale_fee_bp` de 0 a 500 de a 25.
* Una grilla más chica de 738 combinaciones (`fee_bp` de a 25, `fee_fixed` ∈ {0, 1, 3} y `resale_fee_bp` de a 100) para los escenarios extremos, las sensibilidades y el Monte Carlo.

Se informan por separado tres objetivos:
* el máximo beneficio acumulado a 24 y a 36 meses;
* el mínimo mes de equilibrio y de recupero;
* la robustez: el máximo del percentil 25 del beneficio a 36 meses en escenarios Monte Carlo. En cada escenario los parámetros de mercado se sortean con distribuciones triangulares entre el valor pesimista y el optimista, con moda en el base.

Con estas mismas fórmulas se calculan además el punto de equilibrio completo, escenarios con nombre, un Monte Carlo más grande (500 y 2.000 sorteos) y variantes con parámetros correlacionados.

**Tope de propuesta de valor (decisión del equipo, no un resultado).** La parte del costo que controla el protocolo (comisión con relleno, fee de red y depósitos ponderados, sin contar el on-ramp) debe ser, en promedio sobre la distribución de precios, a lo sumo la mitad del cargo de la competencia base: 6 %. Los resultados se informan con y sin este tope.

**Definiciones.**
* *Mes de equilibrio:* primer mes con ingresos mayores que los costos recurrentes.
* *Inversión máxima:* el mínimo del beneficio acumulado.
* *Mes de recupero:* primer mes desde el cual el beneficio acumulado ya no vuelve a ser negativo.

## 5. Resultados

Acá van las tablas que sostienen las conclusiones. La notación `400/0/300` significa `fee_bp` / `fee_fixed` / `resale_fee_bp`.

### 5.1 Qué comisión conviene

Escenario base:

| Comisión | Mes equilibrio | Mes recupero | Inversión máxima | Benef. 36 m | Prob. recupero con 4 × USD 1.000 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 250/0/100 | 8 | 16 | 1.716 | 98.289 | 57 % |
| 350/0/300 | 7 | 12 | 1.429 | 138.087 | 66 % |
| 400/0/300 | 7 | 10 | 1.370 | 151.058 | 68 % |
| 450/0/300 | 7 | 10 | 1.317 | 160.411 | 68 % |

Sin sueldos, la probabilidad de recupero es de 96–97 % con cualquiera de estas comisiones, así que no sirve para elegir; por eso la última columna la muestra con sueldos de USD 1.000 (Monte Carlo de 500 sorteos).

Monte Carlo de 500 sorteos, con los mismos sorteos para todas las comisiones y reventa al 3 %. *Arrepentimiento* es lo que se deja de ganar, en promedio, frente a la mejor comisión de cada sorteo:

| fee_bp | Costo protocolo fan | P25 | Mediana | Media | Prob. recupero | Arrep. medio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 250 | 4,7 % | 63.092 | 122.209 | 148.500 | 97 % | 101.500 |
| 300 | 5,2 % | 73.185 | 140.489 | 173.192 | 97 % | 76.807 |
| 350 | 5,7 % | 80.031 | 157.072 | 193.559 | 97 % | 56.441 |
| 375 | 5,9 % | 83.573 | 163.427 | 202.095 | 97 % | 47.905 |
| 400 (propuesta) | 6,2 % | 84.175 | 169.476 | 209.534 | 96 % | 40.465 |
| 450 | 6,7 % | 83.126 | 178.123 | 221.157 | 96 % | 28.843 |
| 500 | 7,2 % | 80.170 | 185.284 | 228.558 | 95 % | 21.442 |
| 550 | 7,7 % | 75.075 | 188.343 | 231.939 | 94 % | 18.061 |
| 600 | 8,2 % | 68.086 | 182.412 | 231.562 | 93 % | 18.438 |

Hay tres respuestas distintas, según la pregunta:

1. **La que más gana en el modelo: 5,75 %.** No se recomienda. El modelo no incluye que la competencia reaccione ni que más organizadores se vayan por una comisión alta, y las dos cosas empujan hacia abajo.
2. **La que respeta el tope de 6 % para el fan: 3,75 %.** El tope es una decisión del equipo. Con 5 % admitiría 2,83 %; con 7 %, 4,83 %.
3. **Un punto intermedio: 4 %.** El percentil 25 (un resultado malo, pero no extremo) es máximo entre 3,5 % y 4,5 %, según la variante del Monte Carlo. Pasar de 3,5 % a 4 % gana en el 65–88 % de los sorteos, según la variante del Monte Carlo. Pasar de 4 % a 4,5 % gana en el 46–78 %: ya no es claro.

Se elige la tercera.

### 5.2 Punto de equilibrio

> **Entradas por mes para no perder = costos fijos del mes ÷ margen por entrada**

Lo que deja cada entrada vendida en la etapa 3 (USD):

| Concepto | 250/0/100 | 350/0/300 | 400/0/300 | 450/0/300 |
| --- | ---: | ---: | ---: | ---: |
| Precio medio de la entrada vendida | 15,06 | 15,06 | 15,05 | 15,05 |
| Comisión primaria | +0,3773 | +0,5270 | +0,6021 | +0,6773 |
| Comisión de reventa (repartida entre todas las entradas) | +0,0069 | +0,0182 | +0,0182 | +0,0182 |
| **Ingreso** | 0,3842 | 0,5451 | 0,6203 | 0,6955 |
| IVA incluido (21/121) | −0,0667 | −0,0946 | −0,1077 | −0,1207 |
| Ingresos Brutos (5,5 % del neto de IVA) | −0,0175 | −0,0248 | −0,0282 | −0,0316 |
| Conversión de ADA (1,0 %) | −0,0038 | −0,0055 | −0,0062 | −0,0070 |
| Soporte (USD 2 por evento) | −0,0110 | −0,0112 | −0,0112 | −0,0113 |
| **Margen de contribución** | 0,2852 | 0,4091 | 0,4670 | 0,5249 |
| Margen / ingreso | 74,2 % | 75,1 % | 75,3 % | 75,5 % |
| Margen / precio de la entrada | 1,89 % | 2,72 % | 3,10 % | 3,49 % |
| Entradas vendidas por evento | 182 | 179 | 178 | 177 |

**Equilibrio mensual, etapa 3.** Ejemplo con 4 %: 1.730 ÷ 0,467 = 3.705 entradas.

| Caso | Comisión | Costos fijos (USD/mes) | Entradas/mes | Eventos/mes | Organizadores activos | GMV (USD/mes) |
|---|---|---:|---:|---:|---:|---:|
| Sin sueldos | 250/0/100 | 1.730 | 6.067 | 33,4 | 22,3 | 91.386 |
| Sin sueldos | 350/0/300 | 1.730 | 4.229 | 23,6 | 15,7 | 63.674 |
| Sin sueldos | 400/0/300 | 1.730 | 3.705 | 20,8 | 13,9 | 55.772 |
| 4 × USD 1.000 | 400/0/300 | 5.730 | 12.270 | 68,9 | 45,9 | 184.706 |
| 4 × USD 1.500 | 400/0/300 | 7.730 | 16.552 | 92,9 | 62,0 | 249.173 |
| 4 × USD 2.000 | 400/0/300 | 9.730 | 20.835 | 117,0 | 78,0 | 313.641 |

En la etapa 2 (costos fijos de USD 475) el equilibrio con 4 % es de 1.048 entradas y unos 9 eventos por mes. La proyección lo alcanza en el mes 7.

**Equilibrio del proyecto completo.** Además del mes a mes hay que recuperar la parte legal y los meses sin ventas. El total a recuperar en 36 meses es de USD 48.852 sin sueldos. Un margen de seguridad negativo significa que las ventas proyectadas no alcanzan:

| Caso | Comisión | Entradas necesarias a 36 m | Eventos necesarios | GMV necesario (USD) | Entradas proyectadas a 36 m | Margen de seguridad | Mes de recupero |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sin sueldos | 400/0/300 | 104.664 | 595 | 1.575.058 | 428.303 | 76 % | 10 |
| 4 × USD 1.000 | 400/0/300 | 327.481 | 1.861 | 4.928.190 | 428.303 | 24 % | 30 |
| 4 × USD 1.500 | 400/0/300 | 438.890 | 2.494 | 6.604.755 | 428.303 | -2 % | >36 |
| 4 × USD 2.000 | 400/0/300 | 550.299 | 3.127 | 8.281.321 | 428.303 | -28 % | >36 |

**Comisión mínima** para no perder a 36 meses, en el escenario base: prácticamente cualquiera sin sueldos, 2,56 % con 4 × USD 1.000 y 4,25 % con 4 × USD 1.500. Con USD 2.000 no alcanza ninguna. Con 4 %, el sueldo que se puede pagar quedando justo en cero es de USD 1.452 por persona; pagar USD 1.500 exige captar 1,03 veces los organizadores proyectados, y pagar USD 2.000, 1,30 veces.

### 5.3 Escenarios

Con la comisión elegida (400/0/300). Beneficio e inversión en USD; ">36" = no se alcanza.

| Escenario | Benef. 24 m | Benef. 36 m | Mes recupero | Inversión máxima |
| --- | ---: | ---: | ---: | ---: |
| Base | 37.393 | 151.058 | 10 | 1.370 |
| Adopción lenta (mitad de organizadores) | 4.882 | 52.619 | 21 | 3.755 |
| Adquisición sin crecimiento mensual | 26.787 | 76.405 | 10 | 1.370 |
| Guerra de precios (competencia 8 %) | 7.143 | 50.360 | 19 | 1.861 |
| Competencia tipo Eventbrite Argentina (5,99 %) | -6.267 | 9.702 | 32 | 6.866 |
| Competencia con costo fijo muy bajo (5 %) | -11.564 | -5.445 | >36 | 11.726 |
| Precio local (entrada de USD 10) | 2.641 | 38.546 | 22 | 3.234 |
| Solo fans con wallet (sin on-ramp) | 76.139 | 295.554 | 10 | 1.370 |
| Todos pagan con tarjeta | 12.073 | 55.276 | 10 | 1.370 |
| On-ramp negociado (2,5 %, sin mínimo) | 67.890 | 265.328 | 10 | 1.370 |
| Eventos chicos y baratos (USD 7, 150 personas) | -22.505 | -34.457 | >36 | 34.457 |
| ADA −50 % con precios en ADA | -7.167 | 7.020 | 33 | 7.506 |
| Nicho cripto: solo wallet, ocupación 35 %, adopción lenta | 2.999 | 53.409 | 23 | 5.092 |
| Con sueldos (4 × USD 1.000) | -18.607 | 47.058 | 30 | 21.341 |
| Con sueldos (4 × USD 1.500) | -46.607 | -4.942 | >36 | 46.687 |
| Con sueldos (4 × USD 2.000) | -74.607 | -56.942 | >36 | 79.547 |
| Adopción lenta + sueldos 1.000 | -51.118 | -51.381 | >36 | 57.781 |
| Buen arranque (×1,5 organizadores) + sueldos 2.000 | -42.548 | 38.577 | 33 | 43.518 |

Sin sueldos, los únicos escenarios que no recuperan la inversión en 36 meses son una competencia que cobre 5 % y los eventos chicos y baratos. Comparando 2,5 %, 3,5 % y 4 % en todos los escenarios, el 4 % gana o empata con el 3,5 % en casi todos, y solo pierde, por poco, cuando la competencia cobra 6 % o menos.

### 5.4 Qué mueve más el resultado

Un parámetro por vez, del peor al mejor valor de su rango, con 400/0/300. Entre paréntesis, el mes de recupero:

| Parámetro | Peor → mejor | 400/0/300, peor | 400/0/300, mejor |
| --- | --- | ---: | ---: |
| **precio_medio_usd** | 10 → 22 | 38.546 (22) | 326.987 (8) |
| fee_competidor_primaria | 0,05 → 0,18 | -5.445 (>36) | 257.919 (10) |
| **capacidad_media_evento** | 200 → 600 | 63.297 (20) | 297.328 (8) |
| **adquisicion_etapa3_inicial** | 4 → 12 | 96.118 (10) | 309.694 (10) |
| **eventos_por_organizador_mes** | 1 → 2,50 | 84.422 (17) | 284.332 (8) |
| **crecimiento_adquisicion_mensual** | 0,02 → 0,10 | 95.333 (10) | 243.899 (10) |
| **ocupacion_etapa3** | 0,40 → 0,75 | 84.163 (10) | 201.230 (10) |
| share_onramp_etapa3 | 0,80 → 0,30 | 86.652 (10) | 206.581 (10) |
| tasa_reventa | 0,03 → 0,12 | 147.106 (11) | 164.984 (10) |

Solo uno de ellos **por sí solo** impide recuperar la inversión en 36 meses: el cargo de la competencia, cuando baja a 5 %. La reventa casi no pesa.

**Si la entrada es más barata** (etapa 3, sin sueldos, 400/0/300):

| Precio medio | Margen por entrada (USD) | Entradas/mes | GMV/mes (USD) | Organizadores | Mes equilibrio | Mes recupero | Benef. 36 m (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| USD 5 | 0,159 | 10.878 | 57.215 | 49 | >36 | >36 | -34.785 |
| USD 10 | 0,311 | 5.557 | 56.532 | 22 | 9 | 22 | 38.546 |
| USD 12 | 0,374 | 4.629 | 56.154 | 18 | 8 | 16 | 80.890 |
| USD 15 | 0,467 | 3.705 | 55.772 | 14 | 7 | 10 | 151.058 |
| USD 22 | 0,684 | 2.530 | 55.311 | 9 | 6 | 8 | 326.987 |
| USD 30 | 0,931 | 1.858 | 55.063 | 7 | 6 | 7 | 529.516 |

Con USD 10 el costo del protocolo para el fan sube a 7,3 %.

### 5.5 Tipo de cambio ADA/USD

| Fijación de precio | ADA/USD | Benef. 36 m | Mes equilibrio | Mes recupero | Inversión máxima |
|---|---:|---:|---:|---:|---:|
| USD | 0,0621 | 177.424 | 7 | 10 | 1.325 |
| USD | 0,1242 | 151.058 | 7 | 10 | 1.370 |
| USD | 0,1863 | 126.526 | 7 | 12 | 1.427 |
| ADA | 0,0621 | 7.020 | 10 | 33 | 7.506 |
| ADA | 0,1242 | 151.058 | 7 | 10 | 1.370 |
| ADA | 0,1863 | 308.886 | 6 | 8 | 1.190 |

Con la comisión elegida (400/0/300). Si los precios se fijan en USD o pesos, un ADA más barato mejora el resultado, porque bajan en dólares la comisión de red y los depósitos. Si se fijan en ADA y el ADA cae 50 %, el beneficio a 36 meses cae a USD 7.020. **Recomendación:** mostrar y fijar los precios en moneda local, convertir a ADA al crear el evento y pasar la tesorería a moneda local todos los meses.

### 5.6 Entradas baratas

| Precio (ADA) | Precio (USD) | Plataforma recibe (250 bp + 0,0 ADA) | Plataforma recibe (400 bp + 0,0 ADA) | Plataforma recibe (400 bp + 1,0 ADA) | Costo total fan, recomendación |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 0,25 | 0,97 (48,5 %) | 0,97 (48,5 %) | 1,08 (54,0 %) | 141,7 % |
| 3 | 0,37 | 0,97 (32,3 %) | 0,97 (32,3 %) | 1,12 (37,3 %) | 94,5 % |
| 5 | 0,62 | 0,97 (19,4 %) | 0,97 (19,4 %) | 1,20 (24,0 %) | 56,7 % |
| 10 | 1,24 | 0,97 (9,7 %) | 0,97 (9,7 %) | 1,40 (14,0 %) | 28,3 % |
| 20 | 2,48 | 0,97 (4,8 %) | 0,97 (4,8 %) | 1,80 (9,0 %) | 14,2 % |
| 50 | 6,21 | 1,25 (2,5 %) | 2,00 (4,0 %) | 3,00 (6,0 %) | 7,7 % |
| 121 | 15,03 | 3,02 (2,5 %) | 4,84 (4,0 %) | 5,84 (4,8 %) | 5,5 % |
| 200 | 24,84 | 5,00 (2,5 %) | 8,00 (4,0 %) | 9,00 (4,5 %) | 4,9 % |

Con 4 %, toda entrada de menos de unos 24 ADA (USD 3) paga el mínimo de 0,97 ADA. Una parte fija encarecería todavía más justo esas entradas: **por eso `fee_fixed` = 0.**

### 5.7 Sueldos (400/0/300)

| Caso | Benef. 24 m | Benef. 36 m | Mes recupero | Inversión máxima |
| --- | ---: | ---: | ---: | ---: |
| Base (sin sueldos) | 37.393 | 151.058 | 10 | 1.370 |
| Sueldos: 4 × USD 1.000 desde el mes 11 | -18.607 | 47.058 | 30 | 21.341 |
| Sueldos: 4 × USD 1.500 desde el mes 11 | -46.607 | -4.942 | >36 | 46.687 |

### 5.8 Qué tan confiable es la probabilidad de recupero

Con 400/0/300 y 2.000 sorteos (error de ± 2 puntos):

| Monte Carlo | Sin sueldos | 4 × USD 1.000 | 4 × USD 1.500 | 4 × USD 2.000 |
|---|---:|---:|---:|---:|
| Independiente | 96 % | 72 % | 57 % | 45 % |
| Correlacionado | 84 % | 61 % | 54 % | 47 % |
| Lectura prudente | 90 % | 61 % | 48 % | 37 % |
| Lectura prudente, correlacionado | 76 % | 55 % | 49 % | 45 % |
| Precio local | 77 % | 27 % | 15 % | 8 % |
| Todo junto: correlacionado, prudente y precio local | 49 % | 30 % | 25 % | 22 % |

* *Correlacionado:* lo malo tiende a venir junto (correlación 0,3, **supuesto**). Ensancha las dos puntas: hay más casos muy malos y más casos muy buenos. Por eso con sueldos la probabilidad puede subir, y eso es más riesgo, no una buena noticia.
* *Lectura prudente:* cada organizador vende entradas de todos los precios y decide una sola vez. En el base, el beneficio a 36 meses con 4 % baja de USD 151.058 a USD 130.484.
* *Precio local:* entrada media entre USD 6 y 15, con USD 10 como lo más probable.

### 5.9 Ingresos complementarios

Con los eventos destacados y los acuerdos con marcas (sección 3), y aplicando IVA e Ingresos Brutos sobre esos ingresos:

| Sueldo por persona | Solo comisiones: benef. 36 m | Con ingresos complementarios: benef. 36 m | Mes de recupero con ingresos complementarios |
| --- | ---: | ---: | ---: |
| Sin sueldo | 151.058 | 165.950 | 10 |
| USD 1.000 | 47.058 | 61.950 | 28 |
| USD 1.500 | -4.942 | 9.950 | 35 |

Con estos ingresos, el proyecto es rentable a 36 meses también pagando sueldos de USD 1.500 por persona. Las demás tablas de esta sección muestran solo las comisiones.

## 6. Comisión elegida

| Parámetro | Valor | Rango | Por qué |
|---|---:|---:|---|
| `fee_bp` | **400 (4 %)** | 350 – 450 | Mejora a 2,5 % y a 3,5 % en la mayoría de los sorteos, y subir más ya no es una mejora clara. Para el fan con ADA el protocolo cuesta 6,2 % en promedio (4,5 % sin depósitos reembolsables), cerca de la mitad del 12 % de referencia |
| `fee_fixed` | **0** | 0 | Ya existe un mínimo de hecho de 0,97 ADA; una parte fija castiga las entradas baratas |
| `resale_fee_bp` | **300 (3 %)** | 200 – 500 | Pesa poco en el resultado. Con una regalía del 5 %, el fan paga 8 % del precio original más la comisión de red, y la reventa oficial sigue siendo barata frente al 31 % del mercado secundario (GAO) |

Frente a 2,5 % / 0 / 1 %, en el escenario base el equilibrio pasa del mes 8 al 7, el recupero del 16 al 10 y el beneficio a 36 meses de USD 98.289 a USD 151.058. Con sueldos de USD 1.000, la probabilidad de recupero pasa del 57 % al 68 %.

**Cómo aplicarla.** `Settings` es global, así que una comisión promocional para los pilotos alcanzaría a todos. Por eso Carrot usa 400 / 0 / 300 desde *preprod* y lanza *mainnet* con esos mismos valores, sin prometer una suba posterior: es la configuración del Settings de *preprod* (`docs/deploy/preprod.md`) y la que `off-chain/src/cli.ts` usa por defecto al desplegar.

**Cuándo revisarla.** Al terminar los pilotos (mes 10), con datos reales. Si la competencia que usan los organizadores cobra 6 % o menos, o si la entrada media da menos de USD 10, no alcanza con ajustar la comisión: hay que cambiar el segmento o el volumen antes de pagar la etapa 3.

**Qué conviene hacer además de ajustar la comisión:**
1. Buscar eventos con entradas de USD 15 o más y salas grandes.
2. Priorizar fans que ya tienen ADA, y bajar el costo de la tarjeta antes de abrirla al público general.
3. Medir en los pilotos cuánto cobran de verdad las ticketeras de esos organizadores y cuántos organizadores llegan por mes sin pauta paga.

## 7. Limitaciones

* **Precio, capacidad, ocupación, captación, crecimiento, elasticidades y curva de adopción son supuestos** sin dato empírico para este segmento. El modelo sirve para comparar comisiones y ver qué importa, no para pronosticar ventas.
* **La captación no depende del gasto en marketing en el modelo.** La división entre organizadores orgánicos y pagos (5 + 1) es una estimación que deben validar los pilotos.
* **La captación crece 6 % por mes con el marketing fijo.** Con 3 % el beneficio a 36 meses es de USD 106.730; sin crecimiento, de USD 76.405. El último año aporta el 67 % de toda la contribución.
* **Los pilotos suponen unas 2.400 entradas mensuales en el mes 10 a fans con billetera Cardano.** Es un supuesto, a validar en los pilotos.
* El techo de 1.500 organizadores es regional: CABA tenía 70 locales bailables registrados a fines de 2023 (AGCBA).
* La adopción y el precio se promedian por separado. Según cómo se lean, el beneficio base con 4 % va de USD 130.484 a USD 209.650 (lecturas prudente y por organizador de la mezcla de precios).
* No se modelan la reacción de la competencia, el efecto de la comisión en la baja de organizadores, la estacionalidad ni la volatilidad del ADA mes a mes.
* Los resultados son antes del impuesto a las ganancias, no computan crédito fiscal de IVA y no descuentan el valor del dinero en el tiempo. El encuadre impositivo y la eventual inscripción como PSAV deben validarse con un contador y un abogado. Si correspondiera inscribirse, la RG 1172/2026 exige un patrimonio mínimo de USD 35.000 a 150.000 (la mitad en las categorías 1 a 4 con volumen menor a USD 2,5 M), que no está incluido.
* No se incluyen auditoría externa de contratos, desarrollo futuro ni la integración del on-ramp.
* Las tarifas de Render, Koios, UTXOS y Mercuryo pueden cambiar, y el mínimo de 0,97 ADA depende de parámetros de la red.

---

*La sección siguiente es autocontenida y es la sección 9 del plan de negocios.*

## Sección 9 — Estructura de Costos

Se dividió el proyecto en tres etapas. El equipo (cuatro integrantes) **no cobra sueldo** en el caso base: son los dueños y se reparten el beneficio. El efecto de pagar sueldos se muestra al final de la sección. Los valores están en USD. Los ingresos se cobran en ADA y se convierten a USD al tipo de cambio de referencia de USD 0,1242 por ADA (CoinGecko y Kraken, 13 de diciembre de 2026). La proyección usa la comisión de la plataforma, que surge del análisis de rentabilidad: **4 % del precio en la venta primaria, sin parte fija, y 3 % del precio original en la reventa**. Las cifras y los supuestos detrás de ellas están en `docs/negocio/rentabilidad.md`.

### 1° Etapa: Aspectos legales y regulatorios

* **Duración estimada:** 4 meses (meses 1 a 4)
* **Objetivo:** Constituir la sociedad, obtener una opinión legal sobre el encuadre regulatorio (si Carrot debe inscribirse como PSAV ante la CNV, RG 1058/2025, con el capítulo PSAV sustituido por la RG 1172/2026, dado que no custodia fondos) y ordenar la facturación.
* **Costos fijos mensuales (USD):** $0
* **Costos únicos de la etapa (USD):**
  * Consultoría legal externa (sociedad, PSAV/CNV, términos y condiciones), pago único (mes 1): $1.000
* **Costos variables mensuales (USD):** $0 (no hay ventas: los contratos siguen en la red de prueba)

***Total mensual estimado:** $0* (sin contar costos únicos)

### 2° Etapa: Lanzamiento en mainnet y pilotos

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

### 3° Etapa: Escalamiento comercial (pago con tarjeta y más organizadores)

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

A nivel acumulado, la **inversión máxima requerida es de USD 1.370 en el mes 6** y se recupera completamente en el **mes 10**, desde el cual el beneficio neto acumulado ya no vuelve a ser negativo. Con 2,5 % en la venta primaria y 1 % en la reventa, el equilibrio mensual llega en el mes 8, la inversión máxima es de USD 1.716 y el recupero llega en el mes 16.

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

---

## Fuentes

* CoinGecko API, `simple/price?ids=cardano` (0,12422 USD), y Kraken API, `Ticker?pair=ADAUSD` (0,1242), consultadas el 13/12/2026. Contexto: [FXStreet, 2/12/2026](https://www.fxstreet.com/cryptocurrencies/news/cardano-price-forecast-ada-steels-for-a-rough-december-after-a-55-yearly-rout-202612020629).
* Dólar oficial ARS 1.655 (venta): [dolarapi.com](https://dolarapi.com/v1/dolares/oficial), 11/12/2026.
* U.S. GAO, *Event Ticket Sales*, GAO-18-347 (2018): [gao.gov/products/GAO-18-347](https://www.gao.gov/products/GAO-18-347). CRS R48179 (2025).
* Eventbrite, precios para organizadores en EE.UU.: [eventbrite.com/organizer/pricing](https://www.eventbrite.com/organizer/pricing/). En Argentina: [eventbrite.com.ar/organizer/pricing](https://www.eventbrite.com.ar/organizer/pricing/). Paquetes heredados (5,99 % / 6,99 %): [support.eventbrite.com](https://support.eventbrite.com/hc/en-us/articles/34868013324818-Eventbrite-s-Ticketing-Fees).
* La Nación, *Mitos y verdades del service charge*: [lanacion.com.ar](https://lanacion.com.ar/economia/negocios/polemica-en-el-show-mitos-y-verdades-del-service-charge-nid2203716). Tikzet, *¿Cuál es la ticketera más conveniente en Argentina? Guía 2026*: [tikzet.com](https://www.tikzet.com/blog/ticketera-mas-conveniente-argentina-2026/) (fuente con interés comercial). Tarifas de bajo costo: [Tikzet](https://www.tikzet.com/pricing), [Eventloop](https://eventloop.ar/precios).
* FTC contra Live Nation/Ticketmaster (2025): [ftc.gov/node/299426](https://www.ftc.gov/node/299426).
* Precios de entradas: [Atrápalo, Club Casa Blanca](https://www.atrapalo.com.ar/entradas/cabaret_e4951921/); [La Nación, Maná 2026](https://www.lanacion.com.ar/que-sale/mana-argentina-2026-precios-entradas-como-comprar-nid18062026/).
* Reventa: Leslie y Sorensen, *Resale and Rent-Seeking*, Review of Economic Studies (2014): [NBER w15476](https://www.nber.org/papers/w15476).
* Render: [render.com/pricing](https://render.com/pricing). Koios: [koios.rest/tiers.html](https://koios.rest/tiers.html). UTXOS sin precio público: [G2](https://www.g2.com/products/utxos/pricing).
* On-ramp: [Mercuryo, What fees do you charge](https://help.mercuryo.io/hc/en-gb/articles/14495507432989-What-fees-do-you-charge); [Transak, prices and fees](https://support.transak.com/en/articles/7845942-how-does-transak-calculate-prices-and-fees).
* CNV, RG 1058/2025 (PSAV): [argentina.gob.ar/normativa/nacional/norma-410635](https://www.argentina.gob.ar/normativa/nacional/norma-410635/texto), con el capítulo PSAV sustituido por la [RG 1172/2026](https://www.boletinoficial.gob.ar/detalleAviso/primera/348986/20261015). Ingresos Brutos CABA: [Ley 6927, art. 18](https://documentosboletinoficial.buenosaires.gob.ar/publico/PL-LEY-LCABA-LCBA-6927-25-ANX.pdf). Sueldos: [developargentina.com](https://www.developargentina.com/blog/cuanto-gana-programador-argentina-2026).
* Repositorio: `spec/carrot.md` (§7, §8, §11), `off-chain/src/carrot/quote.ts`, `off-chain/src/carrot/tx/buyTicket.ts`, `off-chain/src/carrot/tx/resale.ts`, `off-chain/src/cli.ts`, `docs/deploy/preprod.md`, `render.yaml`, `web/components/add-funds.tsx`.
* Locales bailables en CABA: [AGCBA](https://agcba.gov.ar/docs/inf-20250122_2394---AGC-HABILITACION-DE-LOCALES-BAILABLES-CLASE-C-.pdf).
* Ingresos complementarios en otras ticketeras: Eventbrite, resultados del tercer trimestre de 2025 (Eventbrite Ads creció 38 % interanual): [sec.gov](https://www.sec.gov/Archives/edgar/data/1475115/000147511525000114/ebq32025earningspressrelea.htm); precios de Eventbrite Ads y Eventbrite Premium: [eventbrite.co.uk/help](https://www.eventbrite.co.uk/help/en-gb/articles/193833/); costo de campañas de Eventbrite Ads: [eventbrite.co.uk/blog](https://www.eventbrite.co.uk/blog/?p=438746). Live Nation, Form 10-K 2025 (Sponsorship & Advertising): [sec.gov](https://www.sec.gov/Archives/edgar/data/1335258/000133525826000009/lyv-20251231.htm). Fever, servicios para organizadores y marcas: [business.feverup.com](https://business.feverup.com).
* Patrocinio de marcas en eventos en Argentina: [Infobae, Primavera Sound y Fratelli Branca](https://www.infobae.com/inhouse/2022/11/23/primavera-sound-buenos-aires-como-fue-la-experiencia-inmersiva-del-festival/); [Infonegocios, Pepsi en Cosquín Rock](https://infonegocios.info/nota-principal/pepsi-copa-la-parada-en-cordoba-belgrano-talleres-dogos-xv-mionca-oktoberfest-y-hasta-cosquin-rock-para-hacer-branca-con-pepsi-black); [Insider Latam, Corona Sunset Sessions](https://insiderlatam.com/?p=110995); preventas de bancos: [BBVA Argentina](https://www.bbva.com/es/ar/economia-y-finanzas/ed-sheeran-en-huracan-como-acceder-a-la-preventa-exclusiva-de-entradas-con-bbva/).
