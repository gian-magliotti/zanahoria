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
