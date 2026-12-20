# Capitanes

Harness agéntico sobre Paseo: Capitanes de larga vida por dominio planifican y lanzan Marineros,
un Práctico enruta los tickets y un Inspector con contexto limpio verifica cada entrega. Miguel
decide desde el Buzón y es el único que mergea.

## Estado actual

Fase 0 (cimientos). Al arrancar, el plugin prepara bajo la raíz configurada (por defecto
`/var/harness`):

| Carpeta                | Qué es                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `kb/`                  | Bitácora: repo git propio con `harness.md`, `domains/`, `captains/`, `contracts/` y `adr/` |
| `artifacts/`           | Bodega: logs, diffs y evidencia de cada run                                                |
| `state/harness.sqlite` | Estado: Capitanes, tickets, Asks y consumo, con migraciones versionadas                    |

La pantalla Capitanes muestra el estado de las tres. La configuración (Settings → Plugins →
Capitanes) fija la forma de pago, el modo y los límites de presupuesto, el proveedor y el modelo
de cada rol, y la raíz.

## Datos

Todo queda en la máquina del daemon. El plugin no llama a servicios externos todavía.
