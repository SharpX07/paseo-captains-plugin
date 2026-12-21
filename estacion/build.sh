#!/bin/bash
# Builds the estación rootfs: this machine's node, gh, Claude Code and Paseo CLI on Ubuntu 24.04,
# plus the guest kernel and Firecracker. Output in $CAPTAINS_STATE/microvm (default ~/harness). Run again after upgrading
# any of them here.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.local/bin:$PATH"
M=${CAPTAINS_STATE:-$HOME/harness}/microvm; B=$M/build; FC=v1.19.0; ARCH=$(uname -m)
KERNEL=firecracker-ci/v1.15/$ARCH/vmlinux-6.1.155
mkdir -p "$B" 2>/dev/null || { sudo mkdir -p "$M" && sudo chown "$(id -un)" "$M"; mkdir -p "$B"; }
[ -x "$M/firecracker" ] || curl -fsSL "https://github.com/firecracker-microvm/firecracker/releases/download/$FC/firecracker-$FC-$ARCH.tgz" |
  tar xz -C "$M" --strip-components=1 "release-$FC-$ARCH/firecracker-$FC-$ARCH" && mv -f "$M/firecracker-$FC-$ARCH" "$M/firecracker" 2>/dev/null || true
[ -f "$M/vmlinux" ] || curl -fsSL -o "$M/vmlinux" "https://s3.amazonaws.com/spec.ccfc.min/$KERNEL"
cp "$HERE/Dockerfile" "$HERE/station-init" "$HERE/start.sh" "$HERE/fetch-credentials.mjs" "$B/"
cp -L "$(command -v node)" "$B/node"; rm -rf "$B/npm"; cp -aL "$(dirname "$(dirname "$(readlink -f "$(command -v npm)")")")" "$B/npm"; cp -L "$(command -v gh)" "$B/gh"; cp -L "$(command -v claude)" "$B/claude"
rm -rf "$B/paseo-cli"; cp -a "$(dirname "$(dirname "$(readlink -f "$(command -v paseo)")")")" "$B/paseo-cli"
docker build -q -t captains-estacion:latest "$B"
docker rm -f est-export >/dev/null 2>&1 || true
docker create --name est-export captains-estacion:latest >/dev/null
rm -f "$M/rootfs.ext4"; truncate -s 12G "$M/rootfs.ext4"; mkfs.ext4 -F -q "$M/rootfs.ext4"
sudo mkdir -p /mnt/est; sudo mount -o loop "$M/rootfs.ext4" /mnt/est
docker export est-export | sudo tar -x -C /mnt/est
sudo umount /mnt/est; docker rm est-export >/dev/null
echo "rootfs ready: $M/rootfs.ext4"
