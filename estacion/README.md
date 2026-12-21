# Estación microVM

Una estación del harness Capitanes dentro de una microVM Firecracker. El plugin la trata como
cualquier estación: un host conectado con `captains.station=true` (ver `../plugin/OVERVIEW.md`).

- `build.sh` arma `$CAPTAINS_STATE/microvm/rootfs.ext4` (por defecto `~/harness`) con el node, gh, Claude Code y CLI de Paseo
  de esta máquina sobre Ubuntu 24.04, y baja Firecracker y el kernel de invitado.
- `launch.sh N "dueño/repo ..."` arranca la VM N en `172.16.N.2`, con una red tap y NAT propias.
  Clona los repos en `/home/paseo/repos` la primera vez y arranca el daemon en el puerto 6767.
- `stop.sh N` la apaga. Su disco (clones, worktrees y estado del daemon) queda para el próximo
  arranque.

Para conectarla:

```bash
paseo host add "tcp://172.16.N.2:6767?password=$(cat ${CAPTAINS_STATE:-~/harness}/microvm/vmN/password)" \
  --label "estacion-vmN" --meta captains.station=true \
  --meta captains.root=/home/paseo/repos --meta captains.maxMarineros=6
```

## Credenciales

Las credenciales no entran en el rootfs.

- **Claude:** `token-server.mjs` corre en esta máquina, escuchando solo en la IP tap de la VM, y le
  entrega el access token vigente de Claude Code detrás de un secreto propio (`vmN/token-secret`).
  La VM lo copia a `~/.claude/.credentials.json` cada 4 minutos. Nunca recibe el refresh token: si
  la VM refrescara un token copiado, la rotación cerraría la sesión de esta máquina. Cuando al
  token le quedan menos de 10 minutos, el servidor corre un `claude -p` mínimo aquí para que Claude
  Code lo renueve, y la VM recibe el nuevo en su siguiente consulta.
- **GitHub:** `GH_TOKEN` va en una unidad de solo lectura (`vmN/station.ext4`, modo 600) que se
  arma en cada arranque. `git push` lo usa a través de `gh`.
- **Daemon:** `PASEO_PASSWORD` protege el daemon de la VM. Se genera una vez en `vmN/password`.

## Tamaño

`VCPUS` y `MEM_MIB` fijan la VM (por defecto 4 y 8192). La red tap solo es visible desde esta
máquina.

## El PC como estación

`pc-host.sh` convierte una máquina a la que esta VM llega por SSH en una estación:

```bash
captains/estacion/pc-host.sh pc 100.99.234.81 "SharpX07/harness-sandbox" 6
```

Instala la misma versión del CLI de Paseo que este daemon en `~/.local/share/captains/paseo-cli-<versión>` (una carpeta por versión) y clona los repos en `~/captains-repos`. Levanta un daemon propio como servicio de usuario `captains-station`, con home `~/.paseo-captains`, escuchando solo en la IP de la tailnet. Por último lo registra aquí con `captains.station=true`. No toca el Paseo que el PC ya tenga.

El PC usa sus propias sesiones de Claude Code y gh: no se copia ninguna credencial de esta VM. El script se detiene si falta alguna de las dos. La contraseña del daemon se guarda en `$CAPTAINS_STATE/pc/<host>/password` y en `~/.paseo-captains/daemon.env` del PC, con modo 600, y viaja por stdin, nunca en la línea de comandos remota.

systemd arranca con un PATH mínimo, así que el script escribe en `daemon.env` las carpetas de claude, gh, git y node. Sin eso el daemon reporta `Provider 'claude' is not available`.

El alias `pc` está en `~/.ssh/config` con la clave `~/.ssh/captains_pc`. Su parte pública tiene que estar en `~/.ssh/authorized_keys` del PC, porque el PC solo acepta claves y no tiene Tailscale SSH activado.
