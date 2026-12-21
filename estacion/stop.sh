#!/bin/bash
# Stops estación microVM N. Its rootfs (clones, worktrees, daemon state) stays for the next boot.
set -euo pipefail
VM=${CAPTAINS_STATE:-$HOME/harness}/microvm/vm$1
[ -f "$VM/pid" ] && kill "$(cat "$VM/pid")" 2>/dev/null || true
[ -f "$VM/token.pid" ] && kill "$(cat "$VM/token.pid")" 2>/dev/null || true
rm -f "$VM/pid" "$VM/token.pid" "$VM/station.ext4"
