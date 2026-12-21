#!/usr/bin/env bash
# Turns a machine reachable over SSH (Miguel's PC) into a Captains station:
# a Paseo daemon of its own, separate from any Paseo the machine already runs,
# registered on this daemon as a connected host with captains.station=true.
#
#   [FLEET=<fleet name>] pc-host.sh <ssh-host> <tailnet-ip> "<repo urls>" [max-marineros]
# FLEET sets captains.fleet, which a fleet with fleet.name requires of its stations.
#
# The PC uses its own Claude Code and gh logins: nothing from this VM is copied there.
# The daemon password stays in $CAPTAINS_STATE/pc/<ssh-host>/password (default ~/harness) and on the PC.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
SSH_HOST=${1:?ssh host}; IP=${2:?tailnet ip}; REPOS=${3:?repo urls}; MAX=${4:-6}
PORT=${PORT:-6767}
# The AppImage CLI prints log lines on stdout: take the last semver-looking token.
VERSION=$(paseo --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?' | tail -1)
[ -n "$VERSION" ] || { echo "no pude leer la versión de paseo" >&2; exit 2; }
DIR=${CAPTAINS_STATE:-$HOME/harness}/pc/$SSH_HOST; mkdir -p "$DIR"; chmod 700 "$DIR"
[ -s "$DIR/password" ] || (umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$DIR/password")

# First stdin line is the password, so it never shows in a command line on the PC.
{ cat "$DIR/password"; cat <<'REMOTE'
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"  # ssh runs non-interactive: node may live here
VERSION=$1; IP=$2; PORT=$3; REPOS=$4; PASSWORD=$CAPTAINS_PW; unset CAPTAINS_PW
command -v node >/dev/null || { echo "falta node en el PC" >&2; exit 2; }
command -v claude >/dev/null && [ -s "$HOME/.claude/.credentials.json" ] || { echo "falta claude con sesión iniciada en el PC" >&2; exit 2; }
command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || { echo "falta gh con sesión iniciada en el PC" >&2; exit 2; }
# One folder per version: another install never rewrites the files a running daemon uses.
CLI=$HOME/.local/share/captains/paseo-cli-$VERSION
if [ "$(cat "$CLI/version" 2>/dev/null)" != "$VERSION" ]; then
  npm install --silent --global --prefix "$CLI" "@getpaseo/cli@$VERSION" </dev/null
  echo "$VERSION" > "$CLI/version"
fi
ENTRY=$CLI/lib/node_modules/@getpaseo/cli/node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js
[ -f "$ENTRY" ] || ENTRY=$CLI/lib/node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js
ROOT=$HOME/captains-repos; mkdir -p "$ROOT"
for url in $REPOS; do
  name=$(basename "$url" .git)
  [ -d "$ROOT/$name/.git" ] || gh repo clone "$url" "$ROOT/$name" -- --quiet </dev/null
done
git config --global credential.helper '!gh auth git-credential' 2>/dev/null || true
HOME_DIR=$HOME/.paseo-captains; mkdir -p "$HOME_DIR" "$HOME/.config/systemd/user"
# systemd starts with a bare PATH: give the daemon the dirs where claude, gh, git and node live.
TOOLS_PATH=$(for t in claude gh git node; do dirname "$(command -v "$t")"; done | awk '!seen[$0]++' | paste -sd:):/usr/local/bin:/usr/bin:/bin
(umask 077; printf 'PASEO_HOME=%s\nPASEO_LISTEN=%s:%s\nPASEO_WEB_UI_ENABLED=false\nPASEO_PASSWORD=%s\nPATH=%s\n' \
  "$HOME_DIR" "$IP" "$PORT" "$PASSWORD" "$TOOLS_PATH" > "$HOME_DIR/daemon.env")
cat > "$HOME/.config/systemd/user/captains-station.service" <<UNIT
[Unit]
Description=Captains station (Paseo daemon)
After=network-online.target tailscaled.service
[Service]
EnvironmentFile=$HOME_DIR/daemon.env
ExecStart=$(command -v node) $ENTRY
Restart=on-failure
[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now captains-station.service
systemctl --user restart captains-station.service
loginctl enable-linger "$USER" 2>/dev/null || true
for _ in $(seq 30); do ss -ltn | grep -q "$IP:$PORT" && { echo "daemon escuchando en $IP:$PORT"; echo "ROOT=$ROOT"; exit 0; }; sleep 1; done
echo "el daemon no abrió $IP:$PORT" >&2; journalctl --user -u captains-station -n 30 --no-pager >&2; exit 3
REMOTE
} | ssh -o BatchMode=yes "$SSH_HOST" "IFS= read -r CAPTAINS_PW; export CAPTAINS_PW; exec bash -s -- '$VERSION' '$IP' '$PORT' '$REPOS'" | tee "$DIR/setup.log"

ROOT=$(sed -n 's/^ROOT=//p' "$DIR/setup.log")
for id in $(paseo host ls --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j=[];for(const m of s.matchAll(/^\[/gm))try{j=JSON.parse(s.slice(m.index,s.lastIndexOf("]")+1));break}catch{}for(const h of j)if((h.label||"").startsWith(process.argv[1]))console.log(h.registrationId)})' "$SSH_HOST"); do
  paseo host rm "$id" > /dev/null
done
paseo host add "tcp://$IP:$PORT?password=$(cat "$DIR/password")" --label "$SSH_HOST (PC)" \
  --meta captains.station=true ${FLEET:+--meta "captains.fleet=$FLEET"} --meta "captains.root=$ROOT" --meta "captains.maxMarineros=$MAX" > /dev/null
echo "$SSH_HOST registrado como estación"
