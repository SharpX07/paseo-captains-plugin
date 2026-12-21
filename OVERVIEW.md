# Capitanes

Harness agéntico sobre Paseo: Capitanes de larga vida por dominio planifican y lanzan Marineros,
un Práctico enruta los tickets y un Inspector con contexto limpio verifica cada entrega. Miguel
decide desde el Buzón y es el único que ordena un merge.

## Cómo funciona

- **Tickets.** Entran por la pestaña Tickets del Puente, con un Capitán elegido o sin él. Sin Capitán, el
  Práctico decide: primero por reglas (etiqueta, dominio en el texto) y, si no alcanzan, con un
  agente corto. Si un dominio tiene varios Capitanes, el ticket va al menos cargado.
  El Capitán también crea los suyos con `ticket_create` para las tareas que Miguel le pide en el chat.
- **Capitán.** Un agente de Paseo por dominio con el perfil `captains-capitan`. Es un orquestador
  sin repo propio: se da de alta con nombre y dominio, trabaja en su carpeta `capitanes/<id>` y
  elige el repo de cada Marinero al crear su workspace (`create_workspace` con `path`). Escribe su
  plan en la Bitácora, congela un contrato por ticket y lanza Marineros con `create_agent`. Es un
  agente de fondo: no aparece entre los hilos, sino en su propia sección de la barra lateral, con un
  personaje animado que muestra si trabaja, espera o tiene algo en el Buzón, y su último mensaje. Al
  hacer clic se abre su chat: burbujas, sin el detalle de herramientas, con los avisos del harness
  como marcas. Cada Marinero que lanza, que la Capitanía le rechaza, al que le encarga más trabajo o
  que termina aparece en el chat como una tarjeta que abre al Marinero. A la derecha, un panel de
  detalles lista sus Marineros con el estado que Paseo ve ahora (trabajando, en espera, pide
  permiso, con error), sus tickets y datos del Capitán. El detalle completo sigue en la vista normal
  del agente. Una bolita marca el chat con un mensaje del Capitán que no has abierto; lo leído se
  guarda en el estado, así que vale para todos tus dispositivos. En sus ajustes cambias su
  personaje, modelo, razonamiento y modo, o lo das de baja: se archiva su agente y su historial se
  conserva. No se da de baja con tickets abiertos ni con Marineros trabajando.
  En web y Electron el chat adjunta archivos de cualquier tipo (máx. 20 MB) con el clip, pegando o
  arrastrando: se guardan en el daemon y esperan como chips sobre el input (miniatura si es imagen,
  nombre corto si no, con botón de quitar). Al enviar, el texto lleva una línea `Path: <ruta>` por
  adjunto y las imágenes van además como imagen. En la burbuja esas líneas se pintan como chips y
  miniaturas (el daemon las lee con `captains.attachment.read`, solo bajo `attachments/`). En el
  móvil no aparece.
  Sus Marineros se lanzan con `background: false` y sí son hilos normales.
- **Marineros.** Agentes de Paseo con el perfil `captains-marinero`: no lanzan agentes, no mergean
  y reportan con `report`, siempre con evidencia en la Bodega.
- **Capitanía.** Rechaza en código la creación de un Marinero por concurrencia, presupuesto
  (tokens, US$ o ejecuciones), modelo no permitido o falta de memoria o disco. La concurrencia
  cuenta los Marineros y los Capitanes que Paseo ve en un turno en esta máquina; uno detenido no
  cuenta, aunque su hilo siga ahí. La pestaña Sistema del Puente muestra lo que mide.
- **Estaciones.** Un host conectado a este daemon (`paseo host`) con la metadata
  `captains.station=true` recibe Marineros: el Capitán los lanza con `marinero_estacion` y les
  escribe con `marinero_estacion_enviar`, pasando el repo (`dueño/repo` o la ruta del clon). La
  estación no necesita el plugin. El plugin de aquí pone el perfil del Marinero allí, crea el
  worktree en la estación y vigila el turno. El bloque JSON con que termina el Marinero se guarda
  como su reporte. Metadata opcional: `captains.root` (dónde están los clones: `<root>/<repo>`; sin
  ella, el repo se pasa como ruta del clon en la estación) y `captains.maxMarineros` (por defecto
  4).
  La estación usa sus propias credenciales de agente y de `gh`. Su evidencia son citas
  (comandos, commits, PR, CI) y no archivos de la Bodega. El presupuesto vale igual; la memoria,
  el disco y el límite de agentes de esta máquina no. Una estación puede ser una microVM Firecracker
  en esta misma máquina: ver `estacion/` en este repo.
- **Despertar.** Por defecto, el aviso nativo de Paseo. Con el modo Vigía, los resultados de rutina
  llegan agrupados y los fallos, bloqueos, cambios de contrato y permisos, al instante. Un latido
  despierta a un Capitán inactivo con tickets en curso. Un aviso que no pide nada, como la
  aprobación del Inspector, no lo despierta: queda como nota y entra con el próximo mensaje del
  harness o en el próximo turno que empiece por otra causa. En un turno sin herramientas, esa nota
  cuesta una llamada más al final del turno.
- **Contratos.** El Capitán congela la v1 con `contract_freeze` y cada versión nueva con
  `contract_amend`, sin pasar por el Buzón. Cada versión deja una entrada en
  `contracts/<ticket>/CHANGELOG.md` con fecha, motivo y diff, y el harness avisa a los Marineros
  del ticket que están trabajando. El Inspector revisa contra la última versión congelada. Un
  glob del alcance puede llevar prefijo `dueño/repo:` y vale solo en ese repo; sin prefijo vale en
  cualquiera. El repo de cada archivo sale de la URL de su PR.
- **Verificación.** `pr_abierto` manda los PRs a reglas fijas (CI, tamaño, orden de la pila,
  alcance del contrato, manifiestos de dependencias) y luego al Inspector, con el perfil
  `captains-inspector`, de solo lectura. Una pila se revisa dentro de cada repo. El Inspector lee
  el `AGENTS.md` de cada repo de los PRs desde un clon local que el harness conozca (workspaces de
  Paseo); si no hay clon, revisa ese repo solo con su diff. Si aprueba, publica la guía del PR en
  cada PR y abre la orden de merge.
- **Merge.** Solo cuando Miguel responde «Mergear». El harness mergea PR por PR, actualiza las
  ramas que quedaron atrás y se detiene ante conflictos o CI en rojo. Si los PRs cambiaron desde la
  aprobación, lanza otra ronda del Inspector, salvo que los diffs sean los que el Inspector
  leyó: un rebase que solo mueve posiciones conserva la aprobación.
- **Spikes.** Terminan en un RFC en la Bitácora. La opción elegida en el Buzón se convierte en
  tickets.
- **Entre Capitanes.** Solo por `dependency_request`, que abre un ticket en el otro dominio.
- **Cierre.** El Capitán cierra sus tickets con `ticket_update` (hecho o descartado) y elige en
  `keep` qué Marineros conserva; el resto se archiva y sus worktrees se liberan. Nada se libera
  solo: un ticket cerrado por una orden de merge o un RFC conserva su tripulación hasta que el
  Capitán lo cierra. Si los PRs se mergean en GitHub fuera del Buzón, el harness se lo avisa al
  Capitán. La Bodega borra los tickets cerrados pasados los días de retención.

## Datos en disco

Bajo la raíz configurada (por defecto `$CAPTAINS_ROOT` o `~/harness`):

| Carpeta                | Qué es                                                                  |
| ---------------------- | ----------------------------------------------------------------------- |
| `kb/`                  | Bitácora: repo git con planes, reglas, digests, contratos, RFCs y ADRs  |
| `capitanes/<id>/`      | Carpeta de trabajo de cada Capitán (no es un repo)                      |
| `artifacts/`           | Bodega: evidencia de los Marineros y reportes del Inspector, por ticket |
| `attachments/`         | Adjuntos del chat, por Capitán, con el nombre saneado                   |
| `state/harness.sqlite` | Estado: Capitanes, tickets, Asks, Marineros, rondas y consumo           |

`usage` separa entrada fresca y caché leída, y cada fila lleva su turno para no contarlo dos veces.
`cache_creation_tokens` queda en 0 hasta que Paseo exponga la caché escrita.

El plugin usa `gh`, con la sesión de la máquina, para leer PRs, comentar la guía y mergear.

## Perfiles

El plugin mantiene un perfil de proveedor por rol (`captains-capitan`, `-marinero`, `-inspector`) en
la configuración del daemon, y el del Marinero en cada estación. Cuando el rol corre
en Claude Code, carga el entorno del usuario como cualquier agente (ajustes `user`, `project` y
`local`, sus plugins y los conectores de claude.ai) y solo añade las variables de Claude Code que su
rol necesita:

- **Capitán.** Trabaja con una ventana de contexto de `roles.capitan.contextWindowTokens` (170 mil
  por defecto; `null` deja la del modelo). No acepta ventanas de menos de 100 mil.
  La compactación del Capitán ocurre cerca de 137 mil, derivado de /context (ventana menos búfer).
- **Inspector.** Escribe la caché a 5 minutos, que cuesta la mitad que la de 1 hora: su agente vive
  de 1 a 3 minutos.

### Otros proveedores

Ajustes ofrece, por rol, los proveedores que Paseo tiene disponibles y habilitados en el host (sin
los perfiles `captains-*`) y los modelos de cada uno. Esas variables de Claude Code solo se ponen
cuando el rol corre en `claude`.

- **Modo desatendido** (Marineros, Inspector, estaciones). Es el modo que Paseo marca `isUnattended`
  entre los modos reales del proveedor (`listModes`). Si Paseo no responde, se usa la tabla del
  manifiesto de Paseo: `claude` → `bypassPermissions`, `codex` → `full-access`, `copilot` →
  `allow-all`, `omp` → `full`. OpenCode y Pi no tienen: corren en su modo por defecto, y el prompt
  del Capitán no le pide `modeId`.
- **Práctico.** `default` en Claude; en otro proveedor, su modo de nivel `safe`, o el suyo por defecto.
- **Hueco: `disallowedTools`.** Paseo solo lo aplica en `claude` (y los perfiles que lo extienden).
  En `codex`, `copilot`, `opencode`, `pi`, `omp` y los proveedores de plugins, los perfiles
  `captains-*` no quitan subagentes en proceso, `gh pr merge`, `git push --force`, el CLI de Paseo
  ni, al Inspector, la escritura y Bash. Sí se aplican las herramientas de Paseo desactivadas
  (`paseoTools.disabledTools`). Con esos proveedores el merge solo lo bloquea la protección de rama
  de GitHub, que debe exigir PR y revisión en la rama base.

## Instalar una flota

Una flota es un harness completo en un host: daemon de Paseo propio, este plugin, Bitácora, Bodega,
sqlite y credenciales propias. `fleet/install.sh` la instala por SSH y se puede repetir:

```bash
fleet/install.sh <ssh-host> <nombre> [--root RUTA] [--port PUERTO] [--ip IP] \
  [--repos "dueño/repo ..."] [--plugin-ref REF]
```

- **Requisitos en el host:** node >=22.16, git, y `claude` y `gh` con sesión iniciada. Si falta algo,
  se detiene con un mensaje. Las credenciales son las del host; no se copia ninguna.
- **Daemon:** unidad de usuario `captains-fleet-<nombre>` con linger, `PASEO_HOME=~/.paseo-fleet-<nombre>`
  y `pluginsEnabled`. Escucha solo en una IP y el puerto (por defecto 6790): `--ip`, o la de tailnet
  del host, o loopback si el host SSH es `localhost`. La contraseña (modo 600) se crea en
  `$CAPTAINS_STATE/fleet/<nombre>/password` (por defecto `~/harness`) y viaja por stdin.
- **Plugin:** `git:SharpX07/paseo-captains-plugin` fijado a `--plugin-ref` (por defecto el
  commit de este checkout, que debe estar en GitHub). El `build` de `paseo-plugin.json`
  (`npm ci`) corre en el host al instalar. `PLUGIN_SOURCE` cambia la fuente (forks, pruebas).
  Los ajustes iniciales (raíz, presupuesto, despertar y roles) se escriben en
  `$PASEO_HOME/plugin-settings/captains.json`; si ya existía se conserva, salvo la raíz cuando se
  pasa `--root`. Sin `--root`, una repetición conserva la raíz ya instalada (la de `captains.json`,
  si no la de `daemon.env`); en la primera instalación es `~/harness-<nombre>`. Si `config.json` o
  `captains.json` existen pero no son JSON válido, el instalador se detiene sin tocarlos.
- **Flota:** los ajustes iniciales fijan `fleet.name=<nombre>`, así que (ver «Privacidad entre
  flotas») las estaciones de esa flota tienen que declarar `captains.fleet=<nombre>`. Con
  `pc-host.sh` se pasa con `FLEET=<nombre> estacion/pc-host.sh ...`.
- **Actualizar el ref:** si repites con otro `--plugin-ref`, el instalador lo compara con el
  revision de `plugin ls` y actualiza con `plugin update captains --ref REF --yes`. Si no puede,
  lo dice y sale con error; el plugin instalado no cambia.
- **CLI de Paseo:** cada versión va en `~/.local/share/captains/paseo-cli-<versión>`, también en
  `pc-host.sh`: ninguna instalación reescribe el CLI de otra, que puede estar corriendo.
- **Variables:** `PASEO_VERSION` fija la versión del CLI (si no, la lee de `paseo --version`) y
  `SSH_OPTS` añade opciones a cada llamada ssh.
- **Al terminar** imprime cómo agregar el host en la app, sin la contraseña.
- **Desinstalar:** `fleet/uninstall.sh <ssh-host> <nombre> [--purge-root]` (rechaza otras opciones) borra el servicio y
  el `PASEO_HOME`; la raíz queda salvo con `--purge-root`. Deja a propósito lo que comparte con
  otras flotas y con `pc-host.sh`: linger, el `credential.helper` global de git, los clones de
  `~/captains-repos` y las carpetas `paseo-cli-<versión>`.

Los scripts de `estacion/` usan `CAPTAINS_STATE` (por defecto `~/harness`) y `uname -m`.

## Privacidad entre flotas

Una flota es un harness completo en un host (por ejemplo el PC y la VM de la empresa). Entre
flotas no se cruzan datos.

**La frontera.** Es que el daemon de cada flota registre solo sus propias estaciones
(`paseo host add`), y que ninguna estación se comparta. Lo que no está registrado en un daemon no
se puede alcanzar desde él. La pestaña Sistema avisa de los hosts conectados que no son estación
de la flota: amarillo si no son estación o no declaran flota, rojo si declaran otra. Sin
`fleet.name`, los hosts que no son estación salen en amarillo igualmente.

**Lo que ayuda, sin ser frontera.** El Capitán y el Marinero corren con Bash y
`bypassPermissions`: quitarles herramientas y comandos evita usos accidentales, no a un agente que
quiera saltárselo. Con eso en mente:

- **Push.** Salen por el servicio de Expo. Con `notifications.hideBody` (activo por defecto) el
  cuerpo de las preguntas de `ask_human` y del aviso de presupuesto es genérico; el texto se lee en
  el Buzón y en Consumo. Sistema muestra si `hideBody` está activo.
- **Estaciones.** Con `fleet.name`, lanzar un Marinero exige que la estación declare la misma flota
  (`captains.fleet`); una sin flota o de otra se rechaza con un error. `estaciones`, el error de
  nombre desconocido y Sistema solo nombran las de la flota. Sin `fleet.name` nada cambia.
- **Herramientas.** `list_hosts` está desactivado para el Capitán y el Marinero, y ambos tienen
  denegado el CLI (`paseo`, `npx paseo`, `npm run cli`). El Capitán ya no administra estaciones ni
  recarga el plugin desde su shell: lo hace Miguel.
- **Pendiente.** Un `serverId` en `create_agent`, `send_agent_prompt`, `get_agent_activity` o
  `list_agents` se resuelve en el daemon, sin hook que lo vea. Cerrarlo necesita un hook en el
  daemon (`packages/server`); es un ticket aparte.
- **Bitácora.** Es un repo local. Sistema avisa si tiene un remoto git, que sacaría su historial de
  la máquina.

## Créditos

Los personajes vienen de [grok-bot-characters](https://github.com/ThePeeps191/grok-bot-characters)
(MIT), copiados en `client/vendor`.
