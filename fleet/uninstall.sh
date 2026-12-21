#!/usr/bin/env bash
# Removes a fleet made by install.sh: its service, unit file and PASEO_HOME (daemon state, plugin
# settings). The root (Bitácora, Bodega, sqlite) stays unless --purge-root is given. Never touches
# any other daemon on the machine.
#
#   uninstall.sh <ssh-host> <name> [--purge-root]
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,/^set -/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 64; }
SSH_HOST=$1; NAME=$2; PURGE=${3:-}
[ $# -le 3 ] && [ -z "$PURGE" -o "$PURGE" = --purge-root ] || { echo "opción desconocida: ${3:-}" >&2; exit 64; }
[[ $NAME =~ ^[a-z][a-z0-9-]{0,30}$ ]] || { echo "nombre inválido" >&2; exit 64; }
# shellcheck disable=SC2086  # SSH_OPTS is a word list on purpose
ssh -o BatchMode=yes ${SSH_OPTS:-} "$SSH_HOST" "bash -s -- '$NAME' '$PURGE'" <<'REMOTE'
set -euo pipefail
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}  # systemctl --user needs it without a login session
NAME=$1; PURGE=$2; UNIT=captains-fleet-$NAME; HOME_DIR=$HOME/.paseo-fleet-$NAME
ROOT=$(sed -n 's/^CAPTAINS_ROOT=//p' "$HOME_DIR/daemon.env" 2>/dev/null || true)
systemctl --user disable --now "$UNIT.service" 2>/dev/null </dev/null || true
rm -f "$HOME/.config/systemd/user/$UNIT.service"; systemctl --user daemon-reload </dev/null
rm -rf "$HOME_DIR"
[ "$PURGE" != --purge-root ] || { [ -z "$ROOT" ] || rm -rf "$ROOT"; }
echo "flota $NAME desinstalada${ROOT:+ (root $ROOT $([ "$PURGE" = --purge-root ] && echo borrado || echo conservado))}"
REMOTE
rm -rf "${CAPTAINS_STATE:-$HOME/harness}/fleet/$NAME"
