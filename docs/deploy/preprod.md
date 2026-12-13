# Deploy en preprod

Deploy de Carrot en **preprod** hecho el 2026-12-12 con `CARDANO_NETWORK=preprod just -f off-chain/Justfile deploy` (L3.4), sobre main `f0c307e` (blueprint de L2.12). El estado que lee off-chain está en [`off-chain/carrot.deployment.json`](../../off-chain/carrot.deployment.json).

- **Red:** preprod (networkId 0). **Proveedor:** Koios (`INDEXER_URL` vacío, `KOIOS_API_KEY` opcional).
- **Wallet de deploy y plataforma:** `addr_test1qzs4hfvycp52483eqc4ldc7z68x7558t2xmgtgl5u7m2nacmnyf4794nl087a54q3wsc7ncfkgxgkc0n5rpfmnfsqwvqqtv5tq` (pkh `a15ba584c068aa9e39062bf6e3c2d1cdea50eb51b685a3f4e7b6a9f7`). Es una wallet de prueba y su mnemonic no está en el repo.

## Platform Settings

| Campo | Valor |
|---|---|
| Policy del NFT | `d7563a73f2d27afc368a0b039f3be77de19022557eeb469c1b3da603` |
| Nombre del token | `settings` (`73657474696e6773`) |
| Dirección | `addr_test1wrt4vwnn7tf84lpk3g9s88emua77rypz24lwk35urv76vqchg8wxy` |
| Seed | `c51dbfed1fe038ec08b6bb79430764e9cc422c7cc4d81d2e38139619dc5a1a62#0` |
| Clave que propone y aplica cambios | `a15ba584c068aa9e39062bf6e3c2d1cdea50eb51b685a3f4e7b6a9f7` (`applyDelay` 0) |
| Config inicial | `platformPkh` = la wallet de arriba, `feeBp` 250 (2,5 %), `feeFixed` 0, `resaleFeeBp` 100 (1 %), `paused` false |
| Config vigente | `platformPkh` = la wallet de arriba, `feeBp` 400 (4 %), `feeFixed` 0, `resaleFeeBp` 300 (3 %), `paused` false. Se aplicó con `platform-propose 400 0 300 false` (tx `8bb66cc9c4b1b69800b88e421687ae2af292673dc926e70417b15cd692705808`) y `platform-apply` (tx `edb6bbd16d5124dff9b8142712b7066d73b731997e75404cb22716ad8e9439ea`). Los scripts y sus hashes no cambian |

## Scripts

| Script | Hash | Dirección | Reference script (tx#idx) |
|---|---|---|---|
| ticket_reference | `4e5421307418a32cf6bf41ca527d67387648d5125ddbd10c91eac057` | `addr_test1wp89ggfswsv2xt8khaqu55navuu8vjx4zfwah5gvj84vq4cht3gmp` | `233ab6d9…8186#0` |
| escrow | `fa6363652f012b69afbdc9b303cdc803d0505237bb095b31c35c8ede` | `addr_test1wraxxcm99uqjk6d0hhymxq7deqpaq5zjx7asjke3cdwgahst2783n` | `233ab6d9…8186#1` |
| tickets | `461286b3e1a21d658a398a55a3464a7d22f7c76fe6c88af888e068c9` | `addr_test1wprp9p4nux3p6ev28x99tg6xff7j9a78dlnv3zhc3rsx3jgqp2hpy` | `273c9d42…0145#0` |
| lot | `a747df0e0146afaf5f2b094f3ecae22c370154958da11f11997bebfd` | `addr_test1wzn50hcwq9r2lt6l9vy570k2ugkrwq25jkx6z8c3n9a7hlglm5gzq` | `cceec5fe…9f30#0` |
| event | `9237a3361d9aff272c63cb37f56386a21f4e5d64d2fc4d35054eac1f` | `addr_test1wzfr0gekrkd07fevv09n0atrs63p7njavnf0cnf4q482c8cyu3wx9` | `273c9d42…0145#2` |
| event_policy | se parametriza por evento (`seed`, hash de `event`, hash de `lot`) | — | va inline en el UTxO del evento |

**Stake del escrow:** `stake_test17raxxcm99uqjk6d0hhymxq7deqpaq5zjx7asjke3cdwgahstzqlxe`, **registrada** (depósito de 2 tADA, sin delegar). `publish` rechaza la baja, así que el depósito queda bloqueado.

## Transacciones

| # | Paso | Tx | Fee (tADA) |
|---|---|---|---|
| 1 | Lanzar Settings | `6af9447a7efc915b26be7bf534b9ce976b36b597ad1f3b5cce6752fcce6acffc` | 0,312 |
| 2 | Reference scripts: ticket_reference y escrow | `233ab6d99fef81426f55ba58a08a5f21f4d02695dc51e9ddc0b9760ae8318186` | 0,330 |
| 3 | Reference scripts: tickets, lot (descartado) y event | `273c9d42ee05df126a0b772aea0635d46815b60e246d0f841cf34f5dbadb0145` | 0,757 |
| 4 | Reference script: lot (corregido) | `cceec5fef43fc06a4f15667b1c38ada2c3ea5d6db7a2d888039c27161b969f30` | 0,397 |
| 5 | Registro de la stake del escrow | `d0122af501f9abfea96282d8d2b47c72a3ee62511145840124e9081f92f4ec45` | 0,288 |

Fees: 2,08 tADA. También quedan bloqueados 2 tADA de depósito de la stake y 2,5 tADA en el UTxO de Settings. Los reference scripts (≈100 tADA de min-UTxO) quedaron en la dirección de la wallet de deploy.

Explorador: `https://preprod.cardanoscan.io/transaction/<tx>`.

## Problemas encontrados y arreglados en el camino

1. **La CLI usaba Demeter** con `DEMETER_API_KEY`, mientras que el resto del SDK usa Koios. Arreglado en #33.
2. **Los 5 reference scripts en una sola tx** pesaban 17 405 B, más que el máximo de 16 384. Además, el progreso solo se guardaba al final, así que un fallo a mitad de camino podía relanzar Settings. Arreglado en #37: los scripts se agrupan por tamaño y hay un checkpoint después de cada tx. El registro de Settings del primer intento se recuperó a mano y se verificó contra la cadena.
3. **Hash de los validadores sin parámetros:** off-chain calculaba el hash sobre el código crudo, sin el envoltorio CBOR (el escrow daba `ecef0793…` en lugar de `fa636365…`). Las direcciones del escrow, `ticket_reference` y `event` salían mal, y `lot` se parametrizaba con esos hashes. Arreglado en #38. El primer reference script de `lot` (`273c9d42…#1`, hash `c11e338d…`) quedó descartado y se republicó.

## Riesgos para quien use esta wallet

- **Los reference scripts están en una dirección de wallet que se puede gastar.** El SDK los excluye de la selección de fondos y de collateral desde #36, y publica futuros reference scripts en una dirección always-fail. El deploy histórico sigue en la wallet. La recuperación de ≈23,4 tADA del `lot` descartado (`273c9d42…#1`) queda para #25.
- **Cada cambio en un validador cambia su hash** y obliga a redeployar (ver #25).

## L2.11 · Runner de M2 y M3

Desde la raíz, con el mnemonic de prueba en el `.env` ignorado de
`off-chain/` y el deploy registrado en `carrot.deployment.json`:

```bash
CARDANO_NETWORK=preprod CARROT_PREPROD_E2E=1 just -f off-chain/Justfile e2e-preprod
```

El runner financia cuentas separadas para organizador, compradores, staff y
ejecutor. Usa la wallet de deploy solo para el fondeo, con selección explícita
de entradas sin scripts. Guarda los hashes y las mediciones de Koios en
`off-chain/e2e-preprod.state.json`. Para empezar desde cero, archivá ese
archivo o indicá otro con `CARROT_E2E_STATE`. Una corrida abre eventos nuevos
y consume tADA de preprod.

El cierre de lotes usa hasta 16 entradas por transacción. El organizador
confirma cada tanda antes de construir la próxima desde los lotes restantes.
En el ensayo anterior, el cierre único de 20 lotes consumió 14 791 862
unidades de memoria y 4 641 247 853 pasos. En la época 331 de preprod, los
límites son 17 500 000 de memoria, 10 000 000 000 pasos y 16 384 bytes.

### Corrida completa M2 y M3 (2026-12-12)

Se verificaron los 13 criterios de M2, M3 y el cierre completo del Evento A en
preprod (incluyendo vouchers por tipo en ronda, `List`/`Unlist`/`BuyResale` con
fees, QR firmado, `Redeem { code, amount }` con co-firma, `Withdraw` post-fecha
y `Burn` del par 222+100; `MarkAbsent`, 44 compras en Evento B, `Distribute`,
`Release` en 2 tandas de 40 + 4 UTxOs con montos de §8, `CloseLots` en 2 tandas
de 16 + 4 lotes, y cancelación + reembolsos incluido tras reventa en Evento C).
Al finalizar, Koios confirmó que los 6 UTxOs protegidos de la wallet de deploy
siguen intactos.

- **Evento A (M2):** `46f1db02bb6b8a1c2f90e0aa24f2f88179f2f46edfc0d161faedcdd7`
- **Evento B (M3 · 44 entradas, 20 lotes):** `a9d06e5368c004a097b4a52cabc131ab2898e87b2d33a95a6ca2d9ae`
- **Evento C (M3 · cancelación y reembolsos):** `4544bdedd0704ab4a26527327fe285715f16873e74e897f979b0b903`

Mediciones reales sumadas por transacción a partir de `tx_info` de Koios:

| Paso | Redeemers | Memoria | Pasos (CPU) | Fee (tADA) | Bytes | Tx |
|---|---:|---:|---:|---:|---:|---|
| `fund-roles` | 0 | 0 | 0 | 0.288525 | 3025 | [`4804a7eb3ba3`](https://preprod.cardanoscan.io/transaction/4804a7eb3ba35fd79c6be0e1fd4988c0131aa2f1f79896750516b663553d9b4d) |
| `A.create` | 1 | 530688 | 177930277 | 0.604863 | 9227 | [`1c4a8cc0343c`](https://preprod.cardanoscan.io/transaction/1c4a8cc0343c570f7fbf525b78f42a855dca7d312efa27f81db488f0d42f8223) |
| `A.buy1` | 2 | 1140323 | 396701191 | 0.447408 | 1301 | [`12c587dc0015`](https://preprod.cardanoscan.io/transaction/12c587dc001593cada87a888ec0fc555f50f9637b146e5a5bd25335d604f0fdc) |
| `A.buy2` | 2 | 1150437 | 399830797 | 0.449494 | 1330 | [`fa94d452d3e7`](https://preprod.cardanoscan.io/transaction/fa94d452d3e701173f38b5d177c5b7e9fad35ca351d0d1fa0ea39c9b576a727d) |
| `A.list1` | 1 | 355385 | 124045859 | 0.302026 | 794 | [`7d4b98d5135f`](https://preprod.cardanoscan.io/transaction/7d4b98d5135f91fc18acb1feffc2660393a9d0ab77115a0cba622f716d050306) |
| `A.unlist` | 1 | 237462 | 80929190 | 0.289737 | 740 | [`ef4959858559`](https://preprod.cardanoscan.io/transaction/ef4959858559bc384c08c5cc8afea0ec9433fc48b908bea1aa95f9677c914f92) |
| `A.list2` | 1 | 355385 | 124045859 | 0.302026 | 794 | [`f22ec9ddd9cc`](https://preprod.cardanoscan.io/transaction/f22ec9ddd9cc0188678cfc0df1ed814cfdfcf057cb8aa8473442f019dc0d23d3) |
| `A.buyResale` | 1 | 793042 | 286421080 | 0.410875 | 1010 | [`4fbc8bfd42d5`](https://preprod.cardanoscan.io/transaction/4fbc8bfd42d5c64525acfc1c9b0f7bad395e22dcb63b18d6c986f28b3eae4fd9) |
| `A.redeem.merch` | 2 | 544874 | 183505921 | 0.388036 | 985 | [`316fc8670088`](https://preprod.cardanoscan.io/transaction/316fc8670088e2ec63b4b88d1336b861118f5a23a82ba824b08ad19372149765) |
| `A.redeem.drink` | 2 | 556472 | 186095107 | 0.388231 | 970 | [`138e27e06d9d`](https://preprod.cardanoscan.io/transaction/138e27e06d9db7e2fdede626ce0cd584006562c08343d66069bb4fadbd15d8e7) |
| `A.redeem.drink2` | 2 | 537948 | 181443077 | 0.387531 | 986 | [`a995b1e320a5`](https://preprod.cardanoscan.io/transaction/a995b1e320a5216b8a478dfb8b92d468742bcd119a442c4b14bea57d93292dc0) |
| `A.withdraw` | 1 | 134598 | 47314365 | 0.275878 | 615 | [`1a46d2190f1b`](https://preprod.cardanoscan.io/transaction/1a46d2190f1bbc8fb39fc8639a55a2e425937aac0fab5e8aefc48d5dff9b74f8) |
| `A.burn` | 2 | 287774 | 88671267 | 0.281608 | 570 | [`d092fcf7a93f`](https://preprod.cardanoscan.io/transaction/d092fcf7a93f4cccb717eeb72c312008703e667f173255a47058ffb248b834bd) |
| `A.distribute` | 1 | 200660 | 74785588 | 0.490405 | 4941 | [`e7937388ef71`](https://preprod.cardanoscan.io/transaction/e7937388ef719a0e3138c665fad5b8d8bf24b312cfc28891c5d634538fb1f1ab) |
| `A.release.batch1` | 3 | 569467 | 207224242 | 0.339013 | 799 | [`3842fe653bf3`](https://preprod.cardanoscan.io/transaction/3842fe653bf30182b3b7674633f21b54f227a226d7951250e100f4057da29e7b) |
| `A.closeLots.batch1` | 2 | 346845 | 108215340 | 0.349981 | 600 | [`6a2f9db5a27d`](https://preprod.cardanoscan.io/transaction/6a2f9db5a27d6fb75b2a9a5e1cb95464b3c99dabdea7a32fc8d231a79754fa67) |
| `B.create` | 1 | 2252033 | 751785389 | 0.848256 | 11561 | [`b539713dafa3`](https://preprod.cardanoscan.io/transaction/b539713dafa3c877d7ae65a688999825e02f95bee664850a8b1a85e419134e97) |
| `B.markAbsent` | 1 | 227660 | 83815356 | 0.494550 | 4985 | [`f2d7ce054c77`](https://preprod.cardanoscan.io/transaction/f2d7ce054c774b22b38a75ba1b69329ab84f649ce4890af95790069d61ca6e80) |
| `B.bulk.sample` (1 de 44) | 2 | 1055302 | 368200355 | 0.438996 | 1268 | [`45c8cd45d850`](https://preprod.cardanoscan.io/transaction/45c8cd45d8500240f4fb39e497dcd31b545f46848e93ee28073f72728c78eb4b) |
| `B.distribute` | 1 | 204554 | 76953880 | 0.489862 | 4920 | [`e80911f81e85`](https://preprod.cardanoscan.io/transaction/e80911f81e8552050dd044674f4f95195a580e49bc7048bd1ac16a65acafd99d) |
| `B.release.batch1` (40 escrows) | 41 | 7319736 | 3571979793 | 1.059058 | 2801 | [`8548bd25944c`](https://preprod.cardanoscan.io/transaction/8548bd25944ca2ad6c6bdbe24eab74e52f82e4cfb88ae5f06b74700d036e6ab0) |
| `B.release.batch2` (4 escrows) | 5 | 682362 | 253424280 | 0.350574 | 841 | [`c4dcf3b8e0a6`](https://preprod.cardanoscan.io/transaction/c4dcf3b8e0a61c64efa90d81abb39b6bf7167a43512144b3a9252a71889f8ee8) |
| `B.closeLots.batch1` (16 lotes) | 17 | 10226734 | 3202062139 | 1.176909 | 1368 | [`8dd7a2cc322b`](https://preprod.cardanoscan.io/transaction/8dd7a2cc322b89fa31fe87a14f1d0f227cfb63f125828231b3911166f2c16de0) |
| `B.closeLots.batch2` (4 lotes) | 5 | 1376854 | 424784773 | 0.437517 | 717 | [`d07aeaf98717`](https://preprod.cardanoscan.io/transaction/d07aeaf98717a4baac7fc340f3124bf1531592bac01d3017b6dd06c8a6a02af7) |
| `C.create` | 1 | 554938 | 186957286 | 0.609773 | 9292 | [`e50be7e7e5a4`](https://preprod.cardanoscan.io/transaction/e50be7e7e5a4d96a94e5da5ae2ab6aef10ca5fade42a0ec197d429a83567f8a6) |
| `C.buy1` | 2 | 1090869 | 378844472 | 0.443223 | 1300 | [`af3739f060eb`](https://preprod.cardanoscan.io/transaction/af3739f060eb6cb5c35b88524ae89aea256babd8eeb8c2b541b92ae5b011ac88) |
| `C.buy2` | 2 | 1090869 | 378844472 | 0.443223 | 1300 | [`13fcaa1033f1`](https://preprod.cardanoscan.io/transaction/13fcaa1033f10a1a4f607a49b37abc44a050e9d229f70b1e1254e9b59168cb78) |
| `C.buy3` | 2 | 1090869 | 378844472 | 0.443267 | 1301 | [`4fda9ee4be38`](https://preprod.cardanoscan.io/transaction/4fda9ee4be384e08810dee0fa0f4d5e1c563bc569856fb49636dc9aff1017cb2) |
| `C.list` | 1 | 359579 | 126671336 | 0.302457 | 794 | [`0052e3d91bcc`](https://preprod.cardanoscan.io/transaction/0052e3d91bcc5e4a81613a8bfb7614072092c93393b881cb1831fc74d3c5634f) |
| `C.buyResale` | 1 | 774598 | 275789626 | 0.409044 | 1010 | [`6693e2d1bca1`](https://preprod.cardanoscan.io/transaction/6693e2d1bca1c0812cf21f763046765eb125fd55fb507ef50dc8e615bd5a0d68) |
| `C.cancel` | 1 | 212221 | 77745817 | 0.490361 | 4920 | [`6551869d9994`](https://preprod.cardanoscan.io/transaction/6551869d9994f39710a48c600d27e86d6c0a52e7d4d6c8ad490250270db63fa3) |
| `C.refund.resold` | 2 | 442714 | 144611284 | 0.405528 | 714 | [`606e17a7bf20`](https://preprod.cardanoscan.io/transaction/606e17a7bf20d60d54b51238b8cb7e3002753e589d254075f474ea1421143bf5) |
| `C.refund.locked` | 2 | 442714 | 144611284 | 0.405528 | 714 | [`4abf4c760442`](https://preprod.cardanoscan.io/transaction/4abf4c7604424beaea70fa8d7c4c84cfbf3b733d72fe0800368b7951d30653c8) |
| `C.withdraw.cancelled` | 1 | 226729 | 74433513 | 0.347514 | 657 | [`94d14ae1c7df`](https://preprod.cardanoscan.io/transaction/94d14ae1c7dfbf00162506fdcc79802b06a66b2ac9977beb200fb64a8ea75906) |
| `C.refund.wallet` | 1 | 168424 | 55189665 | 0.294263 | 560 | [`e87c1163c4dd`](https://preprod.cardanoscan.io/transaction/e87c1163c4dd358ad782ec99dd25eca176ba41b752a12cc9119303ca21a969ff) |
| `C.burn.afterRefund` | 2 | 293570 | 87084768 | 0.282488 | 582 | [`42860798adf1`](https://preprod.cardanoscan.io/transaction/42860798adf1d8f8d486696227204b619888c6d024c19b457524189d453383f6) |
| `C.closeLots.batch1` (2 lotes) | 3 | 590416 | 182082015 | 0.369889 | 612 | [`d6d304ebe10b`](https://preprod.cardanoscan.io/transaction/d6d304ebe10bfd80b351bb5044b3811d3b142074820befdd0277924314f9ae0d) |

Márgenes reales medidos en las tandas grandes respecto de los límites de protocolo de preprod (17 500 000 mem / 10 000 000 000 pasos / 16 384 B):
- `B.release.batch1` (40 escrows + 1 withdraw): **41,8 % mem**, **35,7 % pasos**, **17,1 % tamaño**.
- `B.closeLots.batch1` (16 lotes + 1 mint): **58,4 % mem**, **32,0 % pasos**, **8,3 % tamaño**.

## M2 y M3: resultados por criterio

### ✅ M2 · Retirar después de la fecha y quemar el par 222 + 100

El retiro por fecha se confirmó en cadena dos veces, sobre el **Evento A**
(`46f1db02…cdd7`). El evento estaba `Distributing`, nunca `Cancelled`, así que
el camino que pasó es `after(withdraw_from)`. Ninguna de las dos txs de
`Withdraw` lleva el UTxO del evento como reference input: el único reference
input es el script `tickets` (`273c9d42…#0`). Por eso el validador no pudo
pasar por la rama de evento cancelado. Las dos tienen un lower bound de
validez (`invalid_before` = slot 141 427 938).

| Entrada | Paso | Tx | Redeemers (mem / pasos) | Fee (tADA) | Bytes |
|---|---|---|---|---:|---:|
| #2 (sin vouchers, corrida completa) | `Withdraw` | [`1a46d219…74f8`](https://preprod.cardanoscan.io/transaction/1a46d2190f1bbc8fb39fc8639a55a2e425937aac0fab5e8aefc48d5dff9b74f8) | `tickets` spend 134 598 / 47 314 365 | 0,275878 | 615 |
| #2 | `BurnReference` + `BurnTicket` | [`d092fcf7…34bd`](https://preprod.cardanoscan.io/transaction/d092fcf7a93f4cccb717eeb72c312008703e667f173255a47058ffb248b834bd) | `ticket_reference` 146 859 / 48 116 637; mint 140 915 / 40 554 630 | 0,281608 | 570 |
| #1 (con 1 `VOUCHER_DRINK` restante, 2026-12-13) | `Withdraw` | [`1c4252b0…197b`](https://preprod.cardanoscan.io/transaction/1c4252b06876d926373aa5d900040f7e69e88491cffd74687ae02739e5dc197b) | `tickets` spend 130 404 / 44 688 888 | 0,276107 | 630 |
| #1 | `BurnReference` + `BurnTicket` (222, 100 y el voucher) | [`e94c3b53…caf5`](https://preprod.cardanoscan.io/transaction/e94c3b532e7c6614d434b79ae6396698b6ec01b919adbfb701dad77327fccaf5) | `ticket_reference` 139 071 / 42 961 683; mint 154 499 / 44 123 085 | 0,282488 | 585 |

- La entrada #1 se había revendido. La retiró su dueño según el datum
  (`buyer2`, cuenta 3), y el 222 llegó a su wallet junto con el voucher.
- La segunda tx de cada par quema `222(n) −1` y `100(n) −1`. En la #1 también
  quema `VOUCHER_DRINK −1`, el último voucher de la entrada. El 100 sale de
  `ticket_reference` con `BurnReference`, y el 222 se gasta desde la wallet.
- Koios (`asset_addresses`) confirma que no hay tenedores de `000de14031`,
  `000643b031`, `000de14032`, `000643b032` ni `VOUCHER_DRINK` de esa policy.
  `asset_history` muestra el mint `+1` y la quema `−1` de cada nombre.
  `policy_asset_info` todavía muestra `total_supply` 1 porque su caché está
  desactualizada. No hay que usarlo para esta verificación.

### Corrida anterior de M3 (2026-12-12)

Es una corrida previa, con otros eventos: el **B'** (`aeaa3911…`, 44 entradas,
20 lotes) y el **C'** (`36c453c2…`, cancelación y reembolsos). Todas las txs
están confirmadas en Koios. Los valores salen de `tx_info`.

| Paso | Tx | Redeemers | Memoria | Pasos (CPU) | Fee (tADA) | Bytes |
|---|---|---:|---:|---:|---:|---:|
| B' `MarkAbsent` | [`d9edf635…bdd0`](https://preprod.cardanoscan.io/transaction/d9edf635a3b258d8350bac30142b05a72debafcccf6ecc779b10cc26517bcdd0) | 1 | 231 554 | 86 392 833 | 0,494960 | 4985 |
| B' `Distribute` | [`fb50fc84…94ba`](https://preprod.cardanoscan.io/transaction/fb50fc848a1f43e7466b5b888a001ca889c062ac3c86946f319dc3b973d894ba) | 1 | 204 554 | 76 953 880 | 0,489906 | 4921 |
| B' `Release` tanda 1 (40 escrows + withdraw) | [`22d83862…fcda`](https://preprod.cardanoscan.io/transaction/22d838629d9e5ccf7a32cfaf34a6c45b1cdcf948c2f08d719c68bcd2ab16fcda) | 41 | 7 365 870 | 3 600 860 040 | 1,063890 | 2803 |
| B' `Release` tanda 2 (4 escrows + withdraw) | [`79ed1873…6e38`](https://preprod.cardanoscan.io/transaction/79ed187348343359c554e601e985087cd8f1ae4da6c409ffa6f13a6c0a6f6e38) | 5 | 678 168 | 250 798 803 | 0,350142 | 838 |
| B' `CloseLot` de los 20 lotes en una tx | [`052aad9b…e060`](https://preprod.cardanoscan.io/transaction/052aad9bddce39ea714354a87fe5d84b6729b920440ccd9ee10e607c1726e060) | 21 | 14 791 862 | 4 641 247 853 | 1,553586 | 1584 |
| C' `Cancel` | [`1f22ce72…cbd4`](https://preprod.cardanoscan.io/transaction/1f22ce72d1185c7f52c14f759995c43eb0534f508780070e179fa7a88cbacbd4) | 1 | 212 221 | 77 745 817 | 0,490361 | 4920 |
| C' `Refund` después de una reventa | [`3807e50c…dc3f`](https://preprod.cardanoscan.io/transaction/3807e50c4de19ef953f0511d3661e09811c593fc16cc01c5dd3d4344139edc3f) | 2 | 391 156 | 133 036 128 | 0,401718 | 714 |
| C' `Refund` | [`c7496508…4723`](https://preprod.cardanoscan.io/transaction/c7496508cdefc82b37f1b5ececbd082fb93531a8f92c32c4156b06cecd6a4723) | 2 | 359 633 | 118 140 499 | 0,398825 | 714 |
| C' `Refund` (222 desde la wallet) | [`48bc7efa…5964`](https://preprod.cardanoscan.io/transaction/48bc7efadac72f99f8c18eb5330f1beb978d3fdcc0c829d1fda5825ba4065964) | 1 | 153 512 | 50 957 113 | 0,293097 | 560 |
| C' `Withdraw` por cancelación | [`5ac38507…7fb6`](https://preprod.cardanoscan.io/transaction/5ac385076fa75ebefe4803f1e151b89ece4cbcd44db009ed5d792b8fe73a7fb6) | 1 | 215 411 | 72 730 438 | 0,346783 | 661 |
| C' `BurnReference` + `BurnTicket` | [`4dacd5be…85b5`](https://preprod.cardanoscan.io/transaction/4dacd5be87f88da3df527633034e41a601e2e537117bb8ee8fe73b6f9b4d85b5) | 2 | 293 570 | 87 084 768 | 0,282488 | 585 |

El cierre de los 20 lotes en una sola tx usó el 84,5 % de la memoria máxima
por tx (17 500 000). Por eso el SDK cierra en tandas de 16 lotes (§7.3 del
spec; `B.closeLots.batch1` arriba: 58,4 %).
