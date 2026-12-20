#!/bin/bash
# The estación's daemon. Credentials come from the read-only station drive as environment
# variables and are never written to disk inside the VM.
set -a; . /run/station/station.env; set +a
export PASEO_HOME=$HOME/.paseo PASEO_LISTEN=0.0.0.0:6767 PASEO_WEB_UI_ENABLED=false
git config --global credential.helper '!gh auth git-credential'
git config --global user.name "${GIT_AUTHOR_NAME:-Capitanes estación}"
git config --global user.email "${GIT_AUTHOR_EMAIL:-capitanes@localhost}"
mkdir -p "$HOME/repos" "$PASEO_HOME"
for repo in $STATION_REPOS; do
  dir="$HOME/repos/${repo##*/}"
  [ -d "$dir/.git" ] || git clone -q "https://github.com/$repo" "$dir"
done
exec node /opt/paseo-cli/node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js
