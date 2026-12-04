#!/usr/bin/env bash
# Protects the Pi against power cuts and lets the app turn it off safely.
# Run once on the Pi as the user that runs the DMS services:
#   bash ~/dms/deploy/power-safety.sh          # set up
#   bash ~/dms/deploy/power-safety.sh --undo   # put everything back
#
# 1. The boot partition (/boot/firmware, FAT, the part most easily corrupted by
#    a power cut) is mounted read-only. apt makes it writable for the length of
#    an install and read-only again afterwards; boot-rw / boot-ro do it by hand
#    (for editing config.txt or running raspi-config).
# 2. The DMS backend may run exactly two commands as root, without a password:
#    systemctl poweroff and systemctl reboot (the app's Turn off / Restart).
# Disk check and repair at startup (fsck.repair=yes) is part of Raspberry Pi OS
# already; this only reports it.
set -euo pipefail

USER_NAME="${SUDO_USER:-$(id -un)}"
SUDOERS=/etc/sudoers.d/dms-power
APT_HOOK=/etc/apt/apt.conf.d/05dms-boot-rw
BOOT=/boot/firmware

if [ "${1:-}" = "--undo" ]; then
  echo "==> undoing (enter the Pi password if asked)"
  sudo rm -f "$SUDOERS" "$APT_HOOK" /usr/local/bin/boot-rw /usr/local/bin/boot-ro
  sudo sed -i -E "\#[[:space:]]$BOOT[[:space:]]# s#(vfat[[:space:]]+)defaults,ro#\1defaults#" /etc/fstab
  sudo systemctl daemon-reload
  sudo mount -o remount,rw "$BOOT"
  echo "==> done: boot partition writable, no power permission"
  exit 0
fi

echo "==> power permission for $USER_NAME (enter the Pi password if asked)"
tmp=$(mktemp)
cat > "$tmp" <<EOF
# DMS: the app's Turn off / Restart buttons (deploy/power-safety.sh)
$USER_NAME ALL=(root) NOPASSWD: /usr/bin/systemctl poweroff, /usr/bin/systemctl reboot
EOF
sudo visudo -cf "$tmp" >/dev/null   # refuse to install a broken rule
sudo install -m 0440 -o root -g root "$tmp" "$SUDOERS"
rm -f "$tmp"
sudo -u "$USER_NAME" sudo -n -l /usr/bin/systemctl poweroff >/dev/null && echo "    ok: the backend can turn the unit off and restart it"

echo "==> boot partition read-only"
if ! grep -Eq "[[:space:]]$BOOT[[:space:]]+vfat[[:space:]]+defaults,ro[[:space:]]" /etc/fstab; then
  sudo cp /etc/fstab "/etc/fstab.before-dms-$(date +%Y%m%d%H%M%S)"
  sudo sed -i -E "\#[[:space:]]$BOOT[[:space:]]# s#(vfat[[:space:]]+)defaults([[:space:]])#\1defaults,ro\2#" /etc/fstab
fi
grep -E "[[:space:]]$BOOT[[:space:]]" /etc/fstab | sed 's/^/    fstab: /'
sudo findmnt --verify --tab-file /etc/fstab >/dev/null && echo "    ok: fstab checks out"
sudo systemctl daemon-reload

# apt writes kernels and firmware to the boot partition: writable only while it runs.
sudo tee "$APT_HOOK" >/dev/null <<EOF
// DMS (deploy/power-safety.sh): the boot partition is read-only, except during installs.
DPkg::Pre-Invoke { "mount -o remount,rw $BOOT 2>/dev/null || true"; };
DPkg::Post-Invoke { "sync; mount -o remount,ro $BOOT 2>/dev/null || true"; };
EOF

sudo tee /usr/local/bin/boot-rw >/dev/null <<EOF
#!/bin/sh
# Make the boot partition writable (to edit config.txt or run raspi-config). Run boot-ro afterwards.
exec sudo mount -o remount,rw $BOOT
EOF
sudo tee /usr/local/bin/boot-ro >/dev/null <<EOF
#!/bin/sh
# Make the boot partition read-only again.
sync; exec sudo mount -o remount,ro $BOOT
EOF
sudo chmod 755 /usr/local/bin/boot-rw /usr/local/bin/boot-ro

sync
sudo mount -o remount,ro "$BOOT"
echo "    mounted: $(findmnt -no OPTIONS "$BOOT" | cut -d, -f1) ($BOOT)"

echo "==> disk check at startup"
if grep -q 'fsck.repair=yes' "$BOOT/cmdline.txt"; then
  echo "    ok: damaged files are repaired automatically at startup"
else
  echo "    note: fsck.repair=yes is not in $BOOT/cmdline.txt"
fi
echo POWER_SAFETY_DONE
