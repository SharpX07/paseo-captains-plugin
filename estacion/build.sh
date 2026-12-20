#!/bin/bash
# Builds the estación rootfs: this machine's node, gh, Claude Code and Paseo CLI on Ubuntu 24.04,
# plus the guest kernel and Firecracker. Output in /var/harness/microvm. Run again after upgrading
# any of them here.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
M=/var/harness/microvm; B=$M/build; FC=v1.19.0; KERNEL=firecracker-ci/v1.15/x86_64/vmlinux-6.1.155
sudo mkdir -p "$M" && sudo chown "$(id -un)" "$M"; mkdir -p "$B"
[ -x "$M/firecracker" ] || curl -fsSL "https://github.com/firecracker-microvm/firecracker/releases/download/$FC/firecracker-$FC-x86_64.tgz" |
  tar xz -C "$M" --strip-components=1 "release-$FC-x86_64/firecracker-$FC-x86_64" && mv -f "$M/firecracker-$FC-x86_64" "$M/firecracker" 2>/dev/null || true
[ -f "$M/vmlinux" ] || curl -fsSL -o "$M/vmlinux" "https://s3.amazonaws.com/spec.ccfc.min/$KERNEL"
cp "$HERE/Dockerfile" "$HERE/station-init" "$HERE/start.sh" "$HERE/fetch-credentials.mjs" "$B/"
cp /usr/bin/node "$B/node"; rm -rf "$B/npm"; cp -a /usr/lib/node_modules/npm "$B/npm"; cp /usr/bin/gh "$B/gh"; cp -L "$(command -v claude)" "$B/claude"
rm -rf "$B/paseo-cli"; cp -a "$(dirname "$(dirname "$(readlink -f "$(command -v paseo)")")")" "$B/paseo-cli"
docker build -q -t captains-estacion:latest "$B"
docker rm -f est-export >/dev/null 2>&1 || true
docker create --name est-export captains-estacion:latest >/dev/null
rm -f "$M/rootfs.ext4"; truncate -s 12G "$M/rootfs.ext4"; mkfs.ext4 -F -q "$M/rootfs.ext4"
sudo mkdir -p /mnt/est; sudo mount -o loop "$M/rootfs.ext4" /mnt/est
docker export est-export | sudo tar -x -C /mnt/est
sudo umount /mnt/est; docker rm est-export >/dev/null
echo "rootfs ready: $M/rootfs.ext4"
