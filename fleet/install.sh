#!/usr/bin/env bash
# Installs one fleet (a whole Capitanes harness) on a machine reachable over SSH: its own Paseo
# daemon as a systemd user service, the captains plugin pinned to a git ref, and the plugin settings.
#
#   install.sh <ssh-host> <name> [--root PATH] [--port PORT] [--ip IP] [--repos "owner/repo ..."]
#                                [--repo-dir PATH] [--plugin-ref REF]
#
# --root and --repo-dir must be absolute paths on the host (start with /): a "~" or a relative path
# would be expanded by the local shell, with this machine's home and not the host's.
#
# Idempotent: a second run keeps the password, the settings and the running daemon, and restarts
# the service only when its unit or environment changed. The machine uses its own Claude Code and
# gh logins. The daemon password is created once in $CAPTAINS_STATE/fleet/<name>/password (default
# ~/harness), travels over stdin and is never printed. SSH_OPTS adds options to every ssh call.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
usage() { sed -n '2,/^set -/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 64; }
[ $# -ge 2 ] || usage
SSH_HOST=$1; NAME=$2; shift 2
ROOT=""; PORT=6790; IP=""; REPOS=""; REPO_DIR=""; PLUGIN_REF=""
while [ $# -gt 0 ]; do
  case $1 in
    --root) ROOT=${2:?--root needs a path}; shift 2 ;;
    --port) PORT=${2:?--port needs a number}; shift 2 ;;
    --ip) IP=${2:?--ip needs an address}; shift 2 ;;
    --repos) REPOS=${2:?--repos needs a list}; shift 2 ;;
    --repo-dir) REPO_DIR=${2:?--repo-dir needs a path}; shift 2 ;;
    --plugin-ref) PLUGIN_REF=${2:?--plugin-ref needs a ref}; shift 2 ;;
    *) echo "opción desconocida: $1" >&2; usage ;;
  esac
done
[[ $NAME =~ ^[a-z][a-z0-9-]{0,30}$ ]] || { echo "nombre inválido: minúsculas, dígitos y guiones" >&2; exit 64; }
[[ $PORT =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] || { echo "puerto inválido: $PORT" >&2; exit 64; }
[ "$PORT" != 6767 ] || { echo "6767 es el puerto del Paseo de la máquina: elige otro" >&2; exit 64; }

# The AppImage CLI prints log lines on stdout: take the last semver-looking token.
VERSION=${PASEO_VERSION:-$(paseo --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?' | tail -1 || true)}
[ -n "$VERSION" ] || { echo "no pude leer la versión de paseo: define PASEO_VERSION" >&2; exit 2; }
# Where the plugin comes from; override only to test a fork or a local clone.
PLUGIN_SOURCE=${PLUGIN_SOURCE:-git:SharpX07/paseo-captains:captains/plugin}
# The pin: the commit of this checkout unless told otherwise. It must exist on the remote.
[ -n "$PLUGIN_REF" ] || PLUGIN_REF=$(git -C "$(dirname "$0")" rev-parse HEAD 2>/dev/null) ||
  { echo "pasa --plugin-ref: no hay checkout git del que sacar un ref" >&2; exit 64; }
for pair in --root:"$ROOT" --repo-dir:"$REPO_DIR"; do
  [[ -z ${pair#*:} || ${pair#*:} == /* ]] || { echo "${pair%%:*} debe ser una ruta absoluta del host (empieza por /), no «${pair#*:}»: «~» y las rutas relativas no valen" >&2; exit 64; }
done
# These values go inside single quotes on the remote command line: refuse anything but plain characters.
for pair in NAME:"$NAME" PORT:"$PORT" IP:"$IP" ROOT:"$ROOT" REPOS:"$REPOS" REPO_DIR:"$REPO_DIR" PLUGIN_REF:"$PLUGIN_REF" PLUGIN_SOURCE:"$PLUGIN_SOURCE"; do
  [[ ${pair#*:} =~ ^[A-Za-z0-9._/:@+=,\ -]*$ ]] || { echo "${pair%%:*} tiene caracteres no permitidos (comillas u otros): solo letras, dígitos y . _ / : @ + = , - espacio" >&2; exit 64; }
done
# Where the daemon listens. A loopback ssh host stays on loopback, anything else goes on the
# tailnet address of the machine, resolved there; --ip overrides both.
case $SSH_HOST in localhost | 127.*) : "${IP:=127.0.0.1}" ;; esac

DIR=${CAPTAINS_STATE:-$HOME/harness}/fleet/$NAME; mkdir -p "$DIR"; chmod 700 "$DIR"
[ -s "$DIR/password" ] || (umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$DIR/password")

# First stdin line is the password, so it never shows in a command line on the machine.
# shellcheck disable=SC2086  # SSH_OPTS is a word list on purpose
{ cat "$DIR/password"; cat <<'REMOTE'
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"  # ssh runs non-interactive: node and claude may live here
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}  # systemctl --user needs it without a login session
VERSION=$1; NAME=$2; PORT=$3; IP=$4; ROOT=$5; REPOS=$6; PLUGIN_REF=$7; SOURCE=$8; REPO_DIR=$9; PASSWORD=$CAPTAINS_PW; unset CAPTAINS_PW
die() { echo "$*" >&2; exit 2; }
command -v node >/dev/null || die "falta node (>=22.16) en la máquina"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=16)?0:1)' ||
  die "node $(node -v) es viejo: se necesita >=22.16"
command -v git >/dev/null || die "falta git en la máquina"
{ command -v claude >/dev/null && [ -s "$HOME/.claude/.credentials.json" ]; } || die "falta claude con sesión iniciada en la máquina"
{ command -v gh >/dev/null && gh auth status >/dev/null 2>&1; } || die "falta gh con sesión iniciada en la máquina"
[ -n "$IP" ] || IP=$(tailscale ip -4 2>/dev/null | head -1) || true
[ -n "$IP" ] || die "no encontré la IP donde escuchar (tailscale ip -4): pasa --ip"
UNIT=captains-fleet-$NAME; HOME_DIR=$HOME/.paseo-fleet-$NAME
# The daemon reads settings from plugin-settings/<pluginId>/<settingsId>.json. Early versions of
# this script wrote the flat plugin-settings/captains.json, which the daemon ignores: move it.
SETTINGS_DIR=$HOME_DIR/plugin-settings/captains; SETTINGS_CHANGED=""
if [ -f "$HOME_DIR/plugin-settings/captains.json" ] && [ ! -e "$SETTINGS_DIR/captains.json" ]; then
  mkdir -p "$SETTINGS_DIR"; mv "$HOME_DIR/plugin-settings/captains.json" "$SETTINGS_DIR/captains.json"; SETTINGS_CHANGED=1
fi
# Without --root, keep the root of a previous install (settings first, then the daemon env).
if [ -z "$ROOT" ]; then
  ROOT=$(node -e 'try { console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).values.root || ""); } catch {}' \
    "$SETTINGS_DIR/captains.json" 2>/dev/null || true)
  # A first install has no daemon.env: under pipefail a failed sed would end the script silently.
  [ -n "$ROOT" ] || ROOT=$(sed -n 's/^CAPTAINS_ROOT=//p' "$HOME_DIR/daemon.env" 2>/dev/null | head -1 || true)
  [ -n "$ROOT" ] || ROOT=$HOME/harness-$NAME
fi
LISTEN=$IP:$PORT
if ss -ltn | awk '{print $4}' | grep -qx "$LISTEN" && ! systemctl --user is-active -q "$UNIT"; then
  die "$LISTEN ya está en uso por otro proceso"
fi

# One folder per version, shared with pc-host.sh: a running daemon (this fleet's, a station's)
# never has its files rewritten by another install.
CLI=$HOME/.local/share/captains/paseo-cli-$VERSION
if [ "$(cat "$CLI/version" 2>/dev/null)" != "$VERSION" ]; then
  npm install --silent --global --prefix "$CLI" "@getpaseo/cli@$VERSION" </dev/null
  echo "$VERSION" > "$CLI/version"
fi
PASEO=$CLI/bin/paseo
ENTRY=$CLI/lib/node_modules/@getpaseo/cli/node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js
[ -f "$ENTRY" ] || ENTRY=$CLI/lib/node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js
[ -f "$ENTRY" ] || die "no encontré el supervisor de paseo en $CLI"

# Clones and their worktrees are per fleet: a fleet never shares them with another one or with pc-host.sh.
[ -n "$REPO_DIR" ] || REPO_DIR=$HOME/captains-repos-$NAME
mkdir -p "$REPO_DIR"
for repo in $REPOS; do
  name=$(basename "$repo" .git)
  [ -d "$REPO_DIR/$name/.git" ] || gh repo clone "$repo" "$REPO_DIR/$name" -- --quiet </dev/null
done
git config --global credential.helper '!gh auth git-credential' 2>/dev/null || true

LOG=$HOME_DIR/daemon.log; LOG_FROM=$(stat -c %s "$LOG" 2>/dev/null || echo 0)  # only lines after this count as "ready"
systemctl --user is-active -q "$UNIT" </dev/null && WAS_ACTIVE=1 || WAS_ACTIVE=""
mkdir -p "$SETTINGS_DIR" "$ROOT" "$HOME/.config/systemd/user"; chmod 700 "$HOME_DIR"
# Plugins stay off until pluginsEnabled is set; merge, never replace, the daemon's config.
SETTINGS_OUT=$(CFG=$HOME_DIR/config.json HOME_DIR=$HOME_DIR SETTINGS_DIR=$SETTINGS_DIR ROOT=$ROOT ROOT_SET=${ROOT_SET:-} NAME=$NAME node -e '
const fs = require("fs");
// A file that exists but does not parse is never replaced: stop and let a person look.
const read = (f) => {
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { console.error(f + " existe pero no es JSON válido (" + e.message + "): arréglalo o bórralo y repite"); process.exit(2); }
};
const write = (f, v) => { fs.writeFileSync(f + ".tmp", JSON.stringify(v, null, 2), { mode: 0o600 }); fs.renameSync(f + ".tmp", f); };
const cfg = read(process.env.CFG) ?? { version: 1 };
cfg.pluginsEnabled = true;
write(process.env.CFG, cfg);
// Initial plugin settings. An existing file wins, except `root` when --root was given.
const file = process.env.SETTINGS_DIR + "/captains.json";
const old = read(file)?.values ?? {};
const initial = {
  root: process.env.ROOT,
  fleet: { name: process.env.NAME },
  budget: { mode: "tokens", perCaptainPerDay: null, perDay: null, maxConcurrentAgents: 8 },
  wake: { mode: "native", batchSize: 3, windowMinutes: 10, heartbeatMinutes: 30 },
  roles: {
    practico: { provider: "claude", model: "claude-haiku-5-5" },
    capitan: { provider: "claude", model: "claude-opus-5-5" },
    marinero: { provider: "claude", model: "claude-sonnet-5-5" },
    inspector: { provider: "claude", model: "claude-opus-5-5" },
  },
};
const values = { ...initial, ...old, fleet: { ...initial.fleet, ...old.fleet } };
if (process.env.ROOT_SET) values.root = process.env.ROOT;
const next = { version: 1, values };
const prev = read(file);
if (JSON.stringify(prev) !== JSON.stringify(next)) { write(file, next); console.log("changed"); }
')
[ "$SETTINGS_OUT" != changed ] || SETTINGS_CHANGED=1

# systemd starts with a bare PATH: give the daemon the dirs where claude, gh, git and node live.
TOOLS_PATH=$(for t in claude gh git node; do dirname "$(command -v "$t")"; done | awk '!seen[$0]++' | paste -sd:):/usr/local/bin:/usr/bin:/bin
NEW=$(mktemp -d); trap 'rm -rf "$NEW"' EXIT
(umask 077; printf 'PASEO_HOME=%s\nPASEO_LISTEN=%s\nPASEO_WEB_UI_ENABLED=false\nPASEO_PASSWORD=%s\nCAPTAINS_ROOT=%s\nPATH=%s\n' \
  "$HOME_DIR" "$LISTEN" "$PASSWORD" "$ROOT" "$TOOLS_PATH" > "$NEW/env")
cat > "$NEW/unit" <<UNITFILE
[Unit]
Description=Captains fleet $NAME (Paseo daemon)
After=network-online.target tailscaled.service
[Service]
EnvironmentFile=$HOME_DIR/daemon.env
ExecStart=$(command -v node) $ENTRY
Restart=on-failure
[Install]
WantedBy=default.target
UNITFILE
UNIT_FILE=$HOME/.config/systemd/user/$UNIT.service
CHANGED=""
cmp -s "$NEW/env" "$HOME_DIR/daemon.env" 2>/dev/null || { install -m 600 "$NEW/env" "$HOME_DIR/daemon.env"; CHANGED=1; }
cmp -s "$NEW/unit" "$UNIT_FILE" 2>/dev/null || { install -m 644 "$NEW/unit" "$UNIT_FILE"; CHANGED=1; }
systemctl --user daemon-reload
systemctl --user enable --now "$UNIT.service"
[ -z "$CHANGED" ] || systemctl --user restart "$UNIT.service"
loginctl enable-linger "$USER" 2>/dev/null || echo "aviso: no pude activar linger; el daemon no sobrevivirá al cierre de sesión" >&2
for _ in $(seq 40); do ss -ltn | awk '{print $4}' | grep -qx "$LISTEN" && break; sleep 1; done
ss -ltn | awk '{print $4}' | grep -qx "$LISTEN" || { journalctl --user -u "$UNIT" -n 30 --no-pager >&2; die "el daemon no abrió $LISTEN"; }

# The CLI reaches the daemon through its home (local IPC): no password on any command line.
plugins() { PASEO_HOME=$HOME_DIR "$PASEO" plugin "$@" --home "$HOME_DIR" 2>&1 </dev/null; }
ROW=$(plugins ls | awk '$1 == "captains"' || true)
REVISION=$(grep -Eo '[0-9a-f]{40}' <<<"$ROW" | head -1 || true)
if [ -z "$ROW" ]; then
  plugins install "$SOURCE" --ref "$PLUGIN_REF" --id captains
  CHANGED=1
elif [[ $PLUGIN_REF =~ ^[0-9a-f]{7,40}$ && -n $REVISION && ( $REVISION == "$PLUGIN_REF"* || $PLUGIN_REF == "$REVISION"* ) ]]; then
  :  # already at the requested commit
else
  echo "actualizando el plugin a $PLUGIN_REF (instalado: ${REVISION:-desconocido})"
  plugins update captains --ref "$PLUGIN_REF" --yes ||
    die "no pude actualizar el plugin a $PLUGIN_REF: sigue instalado ${REVISION:-el anterior}. Revisa el ref o usa plugin update a mano"
  CHANGED=1
fi
# Settings are read when the plugin starts: if this run changed them under a daemon that keeps
# running, reload the plugin so they apply.
if [ -n "$SETTINGS_CHANGED" ] && [ -z "$CHANGED" ] && [ -n "$WAS_ACTIVE" ]; then
  echo "los ajustes cambiaron: recargando el plugin"
  plugins reload captains || die "no pude recargar el plugin captains"
  CHANGED=1
fi
# A line already in the log proves nothing: wait for the plugin to be running, and, when this run
# started or changed anything, for a "ready at" written after LOG_FROM.
ROOT_RE=$(printf %s "$ROOT" | sed 's/[][\.*^$+?(){}|\/]/\\&/g')
ready() {
  plugins ls | awk '$1 == "captains" && $2 == "running" { ok = 1 } END { exit !ok }' || return 1
  [ -z "$CHANGED$([ -z "$WAS_ACTIVE" ] && echo 1)" ] || tail -c +"$((LOG_FROM + 1))" "$LOG" 2>/dev/null | grep -Eq "ready at $ROOT_RE(\"|\$)"
}
for _ in $(seq 60); do ready && break; sleep 1; done
ready || { plugins ls >&2 || true; die "el plugin no quedó running con «ready at $ROOT» nuevo en $LOG"; }
echo "FLEET_OK listen=$LISTEN root=$ROOT home=$HOME_DIR repos=$REPO_DIR"
REMOTE
} | ssh -o BatchMode=yes ${SSH_OPTS:-} "$SSH_HOST" "IFS= read -r CAPTAINS_PW; export CAPTAINS_PW ROOT_SET='${ROOT:+1}'; exec bash -s -- '$VERSION' '$NAME' '$PORT' '$IP' '$ROOT' '$REPOS' '$PLUGIN_REF' '$PLUGIN_SOURCE' '$REPO_DIR'" | tee "$DIR/setup.log"

REPO_DIR=$(sed -n 's/^FLEET_OK .* repos=\(.*\)$/\1/p' "$DIR/setup.log" | tail -1)
LISTEN=$(sed -n 's/^FLEET_OK listen=\([^ ]*\).*/\1/p' "$DIR/setup.log" | tail -1)
[ -n "$LISTEN" ] || { echo "la instalación no terminó: revisa arriba" >&2; exit 3; }
cat <<EOF

Flota «$NAME» lista. Para agregarla en la app (Ajustes → Hosts → Agregar):
  Dirección:  tcp://$LISTEN
  Contraseña: la guarda $DIR/password (modo 600); léela con
              cat $DIR/password
              y pégala en el campo de contraseña. No la pegues en chats ni logs.
  Si la app está en otro dispositivo, la dirección debe ser alcanzable desde él (tailnet).
Clones de esta flota: $REPO_DIR (el captains.root de sus estaciones, si las registras aquí).
Por CLI: paseo host add "tcp://$LISTEN?password=\$(cat $DIR/password)" --label $NAME
EOF
