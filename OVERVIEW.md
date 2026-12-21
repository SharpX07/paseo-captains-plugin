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
- **Contratos.** La v1 se congela libre; cada versión nueva pasa por el Buzón con el diff exacto.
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

Bajo la raíz configurada (por defecto `/var/harness`):

| Carpeta                | Qué es                                                                  |
| ---------------------- | ----------------------------------------------------------------------- |
| `kb/`                  | Bitácora: repo git con planes, reglas, digests, contratos, RFCs y ADRs  |
| `artifacts/`           | Bodega: evidencia de los Marineros y reportes del Inspector, por ticket |
| `attachments/`         | Adjuntos del chat, por Capitán, con el nombre saneado                   |
| `state/harness.sqlite` | Estado: Capitanes, tickets, Asks, Marineros, rondas y consumo           |

El plugin mantiene tres perfiles de proveedor en la configuración del daemon y el del Marinero en
cada estación. Usa `gh`, con la
sesión de la máquina, para leer PRs, comentar la guía y mergear.

## Créditos

Los personajes vienen de [grok-bot-characters](https://github.com/ThePeeps191/grok-bot-characters)
(MIT), copiados en `client/vendor`.
