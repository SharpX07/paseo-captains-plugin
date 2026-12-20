# Estación microVM

Una estación del harness Capitanes dentro de una microVM Firecracker. El plugin la trata como
cualquier estación: un host conectado con `captains.station=true` (ver `../plugin/OVERVIEW.md`).

- `build.sh` arma `/var/harness/microvm/rootfs.ext4` con el node, gh, Claude Code y CLI de Paseo
  de esta máquina sobre Ubuntu 24.04, y baja Firecracker y el kernel de invitado.
- `launch.sh N "dueño/repo ..."` arranca la VM N en `172.16.N.2`, con una red tap y NAT propias.
  Clona los repos en `/home/paseo/repos` la primera vez y arranca el daemon en el puerto 6767.
- `stop.sh N` la apaga. Su disco (clones, worktrees y estado del daemon) queda para el próximo
  arranque.

Para conectarla:

```bash
paseo host add "tcp://172.16.N.2:6767?password=$(cat /var/harness/microvm/vmN/password)" \
  --label "estacion-vmN" --meta captains.station=true \
  --meta captains.root=/home/paseo/repos --meta captains.maxMarineros=6
```

## Credenciales

Las credenciales no entran en el rootfs. Cada arranque arma una unidad de solo lectura
(`vmN/station.ext4`, modo 600) con variables de entorno. La VM las lee al arrancar y no las
escribe en su disco.

- `CLAUDE_CODE_OAUTH_TOKEN` es el access token vigente de Claude Code de esta máquina, nunca su
  refresh token. Si la VM refrescara un token copiado, la rotación cerraría la sesión de esta
  máquina. El access token vence en horas: vuelve a correr `launch.sh` para renovarlo. Para una
  estación permanente, crea un token propio con `claude setup-token` y ponlo en su lugar.
- `GH_TOKEN` es el token de `gh` de esta máquina. `git push` lo usa a través de `gh`.
- `PASEO_PASSWORD` protege el daemon de la VM. Se genera una vez en `vmN/password`.

## Tamaño

`VCPUS` y `MEM_MIB` fijan la VM (por defecto 4 y 8192). La red tap solo es visible desde esta
máquina.
