#!/bin/bash
# Boots estación microVM N: tap network with NAT, a read-only station drive with short-lived
# credentials as environment variables, and Firecracker. Usage: launch.sh N "owner/repo ..."
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
N=$1; REPOS=$2
M=${CAPTAINS_STATE:-$HOME/harness}/microvm; VM=$M/vm$N; mkdir -p "$VM"; chmod 700 "$VM"
TAP=tap-est$N; NET=172.16.$N; HOST_IP=$NET.1; GUEST_IP=$NET.2
id -nG | grep -qw kvm || [ -w /dev/kvm ] || sudo chmod o+rw /dev/kvm
if ! ip link show "$TAP" >/dev/null 2>&1; then
  sudo ip tuntap add "$TAP" mode tap user "$(id -un)"
  sudo ip addr add "$HOST_IP/30" dev "$TAP"
fi
sudo ip link set "$TAP" up
sudo sysctl -qw net.ipv4.ip_forward=1
sudo iptables -t nat -C POSTROUTING -s "$NET.0/30" ! -o "$TAP" -j MASQUERADE 2>/dev/null ||
  sudo iptables -t nat -A POSTROUTING -s "$NET.0/30" ! -o "$TAP" -j MASQUERADE
sudo iptables -C FORWARD -i "$TAP" -j ACCEPT 2>/dev/null || sudo iptables -I FORWARD -i "$TAP" -j ACCEPT
sudo iptables -C FORWARD -o "$TAP" -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT 2>/dev/null ||
  sudo iptables -I FORWARD -o "$TAP" -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT

# Rootfs: a copy of the base image per VM, created once.
[ -f "$VM/rootfs.ext4" ] || cp --sparse=always "$M/rootfs.ext4" "$VM/rootfs.ext4"

# Claude's access token reaches the VM from the token server below, renewed while it runs. The
# station drive carries the gh token, the daemon password and the token server's address.
umask 077
DRIVE=$(mktemp -d "$VM/drive.XXXX")
[ -f "$VM/password" ] || head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$VM/password"
[ -f "$VM/token-secret" ] || head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$VM/token-secret"
[ -f "$VM/token.pid" ] && kill "$(cat "$VM/token.pid")" 2>/dev/null || true
nohup node "$(dirname "$(readlink -f "$0")")/token-server.mjs" "$HOST_IP" 8787 "$VM/token-secret" > "$VM/token-server.log" 2>&1 &
echo $! > "$VM/token.pid"
{
  printf 'TOKEN_URL=http://%s:8787/credentials\n' "$HOST_IP"
  printf 'TOKEN_SECRET=%s\n' "$(cat "$VM/token-secret")"
  printf 'GH_TOKEN=%s\n' "$(gh auth token)"
  printf 'PASEO_PASSWORD=%s\n' "$(cat "$VM/password")"
  printf 'STATION_REPOS="%s"\n' "$REPOS"
} > "$DRIVE/station.env"
echo "estacion-vm$N" > "$DRIVE/hostname"; echo "$GUEST_IP/30" > "$DRIVE/guest_cidr"; echo "$HOST_IP" > "$DRIVE/gateway"
rm -f "$VM/station.ext4"; truncate -s 16M "$VM/station.ext4"; mkfs.ext4 -q -F -d "$DRIVE" "$VM/station.ext4"
rm -rf "$DRIVE"

cat > "$VM/vm.json" <<JSON
{
  "boot-source": { "kernel_image_path": "$M/vmlinux", "boot_args": "console=ttyS0 reboot=k panic=1 pci=off init=/sbin/station-init" },
  "drives": [
    { "drive_id": "rootfs", "path_on_host": "$VM/rootfs.ext4", "is_root_device": true, "is_read_only": false },
    { "drive_id": "station", "path_on_host": "$VM/station.ext4", "is_root_device": false, "is_read_only": true }
  ],
  "network-interfaces": [ { "iface_id": "eth0", "guest_mac": "06:00:AC:10:$(printf %02X "$N"):02", "host_dev_name": "$TAP" } ],
  "machine-config": { "vcpu_count": ${VCPUS:-4}, "mem_size_mib": ${MEM_MIB:-8192} }
}
JSON
nohup "$M/firecracker" --no-api --config-file "$VM/vm.json" > "$VM/console.log" 2>&1 &
echo $! > "$VM/pid"
echo "vm$N booting, pid $(cat "$VM/pid"), guest $GUEST_IP"
