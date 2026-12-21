# Migración desde el fork

Hasta el corte, el plugin se instalaba desde `git:SharpX07/paseo-captains:captains/plugin`, una
copia entera de Paseo. Desde el corte se instala desde este repo, sin subcarpeta:
`git:SharpX07/paseo-captains-plugin`. Este documento dice cómo cambiar cada instalación sin perder
ajustes, estado ni Bitácora.

## Qué cambia y qué no

- **El id no cambia.** `paseo-plugin.json` sigue declarando `"id": "captains"`, y se instala con
  `--id captains`.
- **Los ajustes** viven en `$PASEO_HOME/plugin-settings/captains/captains.json`. El daemon los
  guarda por id de plugin (`plugin-settings/<pluginId>/<settingsId>.json`), no por fuente.
- **El estado, la Bitácora y la Bodega** viven en la raíz del harness (`root` en los ajustes: por
  defecto `CAPTAINS_ROOT` o `~/harness`): `state/harness.sqlite`, `kb/` y `artifacts/`. Ni quitar
  ni instalar el plugin toca esa carpeta.
- **Los commits tienen otro sha.** La historia de `captains/` se reescribió para que el plugin
  quede en la raíz: el sha de un commit en el fork no existe aquí. Fija `--plugin-ref` con un sha
  de este repo.

## Por qué no basta con `plugin update`

`paseo plugin update` vuelve a bajar del remote que guardó al instalar
(`$PASEO_HOME/plugins/sources.json`), que sigue siendo el fork. Un sha de este repo no existe allí
y la actualización falla. Hay que quitar el plugin e instalarlo desde la fuente nueva.

`paseo plugin remove` borra `plugin-settings/captains/` entero. Por eso el corte respalda esa
carpeta antes de quitar el plugin y la restaura **antes** de instalarlo de nuevo: si la instalación
arranca sin ajustes, el plugin arranca con los valores por defecto.

## El corte

Hazlo cuando ningún Capitán esté a mitad de un merge. Con `H` como el `PASEO_HOME` del daemon que
corre el plugin y `REF` como el sha de este repo que quieres fijar:

```bash
PASEO=~/.local/share/captains/paseo-cli-<versión>/bin/paseo   # o el paseo de la máquina
p() { PASEO_HOME=$H "$PASEO" plugin "$@" --home "$H"; }
B=$(mktemp -d)
cp -a "$H/plugin-settings/captains" "$B/"           # 1. respaldar los ajustes
p remove captains                                    # 2. quitar (borra plugin-settings/captains/)
cp -a "$B/captains" "$H/plugin-settings/"           # 3. restaurar antes de instalar
p install git:SharpX07/paseo-captains-plugin --ref "$REF" --id captains   # 4. instalar
p ls                                                 # 5. captains running, fuente nueva
```

Comprueba después con `captains.status` (pantalla de estado o RPC) que `root`, la cabeza de la
Bitácora, `privacy.fleet` y los límites son los de antes. Guarda `$B` hasta haberlo comprobado.

Este procedimiento no se ha ensayado. La verificación es la del corte real, después del merge:
`captains.status` por RPC en el PC y en la flota `trabajo`, con el plugin instalado desde este repo,
y la salida guardada como evidencia en la Bodega del ticket.

## Cada instalación

| Instalación                    | `PASEO_HOME`               | Qué hacer                                                                                                                                                                                                                                          |
| ------------------------------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PC (Paseo de la máquina)       | `~/.paseo`                 | El corte de arriba con `H=~/.paseo`.                                                                                                                                                                                                               |
| Flota `trabajo` (VM)           | `~/.paseo-fleet-trabajo`   | El corte de arriba con `H=~/.paseo-fleet-trabajo`. Después, las repeticiones de `fleet/install.sh` desde un clon de este repo ya actualizan con `plugin update`.                                                                                   |
| Estación del PC (`pc-host.sh`) | `~/.paseo-captains` del PC | Nada. La estación no corre el plugin: es un daemon registrado como host con `captains.station=true`, y su unidad usa el CLI de `~/.local/share/captains`, no el checkout. Para volver a correr `pc-host.sh`, hazlo desde `estacion/` de este repo. |

`fleet/install.sh` sobre una flota instalada desde el fork no hace el corte: intenta
`plugin update` y se detiene porque el sha no está en el fork. Corta primero a mano.

Los ajustes iniciales que escribe `fleet/install.sh` en `main` van a
`plugin-settings/captains.json`, que el daemon no lee. El arreglo viene en la rama
`captains/fleet-installer-fresh`. Hasta que entre, revisa que los ajustes de una flota nueva estén en
`plugin-settings/captains/captains.json`.

## El fork después del corte

1. Mergea en este repo las ramas portadas que sigan vivas. Las ramas del fork no se mergean más.
2. Cierra los PRs abiertos del fork con un enlace al PR equivalente de este repo.
3. Archiva `SharpX07/paseo-captains` (Settings → Archive), sin borrarlo: los mensajes de commit de
   aquí enlazan a sus PRs (`SharpX07/paseo-captains#N`).
