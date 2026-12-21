# Capitanes

Harness agéntico sobre Paseo: Capitanes de larga vida por dominio planifican y lanzan Marineros,
un Práctico enruta los tickets y un Inspector con contexto limpio verifica cada entrega. Miguel
decide desde el Buzón y es el único que ordena un merge.

## Cómo funciona

- **Tickets.** Entran por la pestaña Tickets del Puente, con un Capitán elegido o sin él. Sin Capitán, el
  Práctico decide: primero por reglas (etiqueta, dominio en el texto) y, si no alcanzan, con un
  agente corto. Si un dominio tiene varios Capitanes, el ticket va al menos cargado.
  El Capitán también crea los suyos con `ticket_create` para las tareas que Miguel le pide en el chat.
- **Capitán.** Un agente de Paseo por dominio con el perfil `captains-capitan`. Escribe su plan en
  la Bitácora, congela un contrato por ticket y lanza Marineros con `create_agent`. Es un agente de
  fondo: no aparece entre los hilos, sino en su propia sección de la barra lateral, con un personaje
  animado que muestra si trabaja, espera o tiene algo en el Buzón, y su último mensaje. Al hacer
  clic se abre su chat: burbujas, sin el detalle de herramientas, con los avisos del harness como
  marcas. Cada Marinero que lanza, que la Capitanía le rechaza, al que le encarga más trabajo o
  que termina aparece en el chat como una tarjeta que abre al Marinero. A la derecha, un panel de
  detalles lista sus Marineros con el estado que Paseo ve ahora (trabajando, en espera, pide
  permiso, con error), sus tickets y datos del Capitán. El detalle completo sigue en la vista
  normal del agente. Una bolita marca el chat con un
  mensaje del Capitán que no has abierto; lo leído se guarda en el estado, así que vale para todos
  tus dispositivos. En sus ajustes cambias su personaje, modelo, razonamiento y modo, o lo das de
  baja: se archiva su agente y su historial se conserva. No se da de baja con tickets abiertos ni
  con Marineros trabajando.
  Cuando el Capitán termina un turno y no tienes su chat en pantalla, llega un push que abre el
  chat (`notifications.replies`, activo por defecto). Un turno detenido o que solo dice que no hay
  nada que reportar no avisa. El botón rojo de Stop corta el turno en curso sin perder el chat.
  Sobre el composer, una barra resume sus Marineros vivos por estado (permiso, error, trabajando,
  espera); al abrirla, cada uno tiene Abrir y Stop. A un Marinero de estación lo lee y lo detiene
  el daemon a través de su estación, con 4 s de plazo para leerlo.
  La lupa (o ⌘F/Ctrl+F) busca en el chat sin distinguir mayúsculas ni tildes, desde lo más nuevo;
  ↑ y Enter van a lo anterior y leen páginas más viejas cuando hace falta.
  Cuando necesita una decisión, el Capitán muestra una tarjeta con `show_card` (confirmar, elegir,
  formulario o borrador). La respondes en el chat; la respuesta le llega como mensaje y la tarjeta
  queda cerrada con lo que elegiste. El plan de un permiso se despliega entero con «Ver todo el plan».
  En web y Electron, una ruta en sus mensajes abre el archivo (en su línea) o la carpeta en el
  workspace de Paseo que la contiene: el repo, el worktree de un Marinero o la Bodega, que recibe su
  propio workspace la primera vez. Las rutas relativas son del repo del Capitán.
  Junto a cada mensaje (con el ratón encima, o con «…» en pantallas táctiles) están Copiar, Guardar y
  Citar. Citar añade el mensaje como cita al composer. Los guardados viven en el daemon, así que
  valen en todos tus dispositivos; el marcador de la cabecera los lista con un buscador, y abrir uno
  lo busca en el chat.
  En web y Electron, «Leer en voz alta» lee una respuesta del Capitán con una voz del dispositivo;
  la eliges por Capitán en sus ajustes, y queda en ese dispositivo. En el Command Center están
  «abrir el Puente» y «detener la lectura». En el composer, ⌘/ o Ctrl+/ abre el modelo y Shift+Tab
  pasa al modo siguiente.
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
  escribe con `marinero_estacion_enviar`. La estación no necesita el plugin. El plugin de aquí pone
  el perfil del Marinero allí, crea el worktree en la estación y vigila el turno. El bloque JSON
  con que termina el Marinero se guarda como su reporte. Metadata opcional: `captains.root` (dónde
  están los clones; por defecto la misma ruta que aquí) y `captains.maxMarineros` (por defecto 4).
  La estación usa sus propias credenciales de agente y de `gh`. Su evidencia son citas
  (comandos, commits, PR, CI) y no archivos de la Bodega. El presupuesto vale igual; la memoria,
  el disco y el límite de agentes de esta máquina no. Una estación puede ser una microVM Firecracker
  en esta misma máquina: ver `captains/estacion` en el repo del harness.
- **Despertar.** Por defecto, el aviso nativo de Paseo. Con el modo Vigía, los resultados de rutina
  llegan agrupados y los fallos, bloqueos, cambios de contrato y permisos, al instante. Un latido
  despierta a un Capitán inactivo con tickets en curso.
- **Contratos.** El Capitán congela la v1 con `contract_freeze` y cada versión nueva con
  `contract_amend`, sin pasar por el Buzón. Cada versión deja una entrada en
  `contracts/<ticket>/CHANGELOG.md` con fecha, motivo y diff, y el harness avisa a los Marineros
  del ticket que están trabajando. El Inspector revisa contra la última versión congelada.
- **Verificación.** `pr_abierto` manda los PRs a reglas fijas (CI, tamaño, orden de la pila,
  alcance del contrato, manifiestos de dependencias) y luego al Inspector, con el perfil
  `captains-inspector`, de solo lectura. Si aprueba, publica la guía del PR en cada PR y abre la
  orden de merge.
- **Merge.** Solo cuando Miguel responde «Mergear». El harness mergea PR por PR, actualiza las
  ramas que quedaron atrás y se detiene ante conflictos o CI en rojo. Si los PRs cambiaron desde la
  aprobación, lanza otra ronda del Inspector.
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
| `artifacts/`           | Bodega: evidencia de los Marineros y reportes del Inspector, por ticket |
| `attachments/`         | Adjuntos del chat, por Capitán, con el nombre saneado                   |
| `state/harness.sqlite` | Estado: Capitanes, tickets, Asks, Marineros, rondas y consumo           |

El plugin mantiene tres perfiles de proveedor en la configuración del daemon y el del Marinero en
cada estación. Usa `gh`, con la
sesión de la máquina, para leer PRs, comentar la guía y mergear.

## Instalar una flota

Una flota es un harness completo en un host: daemon de Paseo propio, este plugin, Bitácora, Bodega,
sqlite y credenciales propias. `captains/fleet/install.sh` la instala por SSH y se puede repetir:

```bash
captains/fleet/install.sh <ssh-host> <nombre> [--root RUTA] [--port PUERTO] [--ip IP] \
  [--repos "dueño/repo ..."] [--plugin-ref REF]
```

- **Requisitos en el host:** node >=22.16, git, y `claude` y `gh` con sesión iniciada. Si falta algo,
  se detiene con un mensaje. Las credenciales son las del host; no se copia ninguna.
- **Daemon:** unidad de usuario `captains-fleet-<nombre>` con linger, `PASEO_HOME=~/.paseo-fleet-<nombre>`
  y `pluginsEnabled`. Escucha solo en una IP y el puerto (por defecto 6790): `--ip`, o la de tailnet
  del host, o loopback si el host SSH es `localhost`. La contraseña (modo 600) se crea en
  `$CAPTAINS_STATE/fleet/<nombre>/password` (por defecto `~/harness`) y viaja por stdin.
- **Plugin:** `git:SharpX07/paseo-captains:captains/plugin` fijado a `--plugin-ref` (por defecto el
  commit de este checkout, que debe estar en GitHub). El `build` de `paseo-plugin.json`
  (`npm ci`) corre en el host al instalar. `PLUGIN_SOURCE` cambia la fuente (forks, pruebas).
  Los ajustes iniciales (raíz, presupuesto, despertar y roles) se escriben en
  `$PASEO_HOME/plugin-settings/captains.json`; si ya existía se conserva, salvo la raíz cuando se
  pasa `--root`. Sin `--root`, una repetición conserva la raíz ya instalada (la de `captains.json`,
  si no la de `daemon.env`); en la primera instalación es `~/harness-<nombre>`. Si `config.json` o
  `captains.json` existen pero no son JSON válido, el instalador se detiene sin tocarlos.
- **Flota:** los ajustes iniciales fijan `fleet.name=<nombre>`, así que (ver «Privacidad entre
  flotas») las estaciones de esa flota tienen que declarar `captains.fleet=<nombre>`. Con
  `pc-host.sh` se pasa con `FLEET=<nombre> captains/estacion/pc-host.sh ...`.
- **Actualizar el ref:** si repites con otro `--plugin-ref`, el instalador lo compara con el
  revision de `plugin ls` y actualiza con `plugin update captains --ref REF --yes`. Si no puede,
  lo dice y sale con error; el plugin instalado no cambia.
- **CLI de Paseo:** cada versión va en `~/.local/share/captains/paseo-cli-<versión>`, también en
  `pc-host.sh`: ninguna instalación reescribe el CLI de otra, que puede estar corriendo.
- **Variables:** `PASEO_VERSION` fija la versión del CLI (si no, la lee de `paseo --version`) y
  `SSH_OPTS` añade opciones a cada llamada ssh.
- **Al terminar** imprime cómo agregar el host en la app, sin la contraseña.
- **Desinstalar:** `captains/fleet/uninstall.sh <ssh-host> <nombre> [--purge-root]` (rechaza otras opciones) borra el servicio y
  el `PASEO_HOME`; la raíz queda salvo con `--purge-root`. Deja a propósito lo que comparte con
  otras flotas y con `pc-host.sh`: linger, el `credential.helper` global de git, los clones de
  `~/captains-repos` y las carpetas `paseo-cli-<versión>`.

Los scripts de `captains/estacion` usan `CAPTAINS_STATE` (por defecto `~/harness`) y `uname -m`.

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
  cuerpo de las preguntas de `ask_human`, del aviso de presupuesto y de las respuestas del Capitán
  es genérico; el texto se lee en el Buzón, en Consumo y en el chat. Sistema muestra si `hideBody`
  está activo.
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
