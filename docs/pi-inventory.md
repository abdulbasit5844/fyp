# Raspberry Pi inventory: what must be on the vehicle unit

The complete list of what the working unit runs, taken from the Pi on 3 Dec 2026. If the disk
is lost or corrupted, rebuild it from this list in the order of **Rebuild** below. Everything
not listed here is stock Raspberry Pi OS.

## Hardware

| Part | Detail |
|---|---|
| Board | Raspberry Pi 4 Model B Rev 1.5 |
| Boot / system disk | SanDisk Extreme portable SSD 1 TB on USB (`/dev/sda`); no SD card |
| Camera | OV5647 on the CSI port (`/dev/video0`, picamera2) |
| GPS | NMEA module on the GPIO UART, read from `/dev/serial0` (`DMS_GPS_PORT`), 9600 baud. **Not fitted yet**: wire GPS TX → GPIO15/RXD (pin 10), GPS RX → GPIO14/TXD (pin 8), VCC, GND |
| Buzzer, LED, button | GPIO (gpiozero) |

## Operating system

| Item | Value |
|---|---|
| OS | Raspberry Pi OS (Debian 13 trixie), 64-bit, kernel 6.18 `rpi-v8` |
| Image | Raspberry Pi OS **Lite** 64-bit, written with Raspberry Pi Imager |
| Hostname | `raspberrypi` (reachable as `raspberrypi.local` via avahi) |
| User | `raspberrypi`, with sudo; groups `video gpio dialout systemd-journal` (camera, GPIO, GPS serial, logs) |
| SSH | enabled; the Mac's key in `~/.ssh/authorized_keys` |
| Wi-Fi | NetworkManager; hotspot `PiTest` (Pi was 10.204.129.249, gateway 10.204.129.233) |
| Time zone | `Asia/Karachi`; country `PK` |
| Partitions | `sda1` 512 MB FAT `/boot/firmware`, `sda2` ext4 `/` (`noatime`); `fsck.repair=yes` in `cmdline.txt` |

## System packages (apt)

Installed by `deploy/pi-setup.sh` (everything else is in the stock image):

```
ca-certificates curl gnupg ffmpeg
mosquitto mosquitto-clients
python3-venv python3-pip python3-numpy python3-opencv python3-picamera2
python3-paho-mqtt python3-serial python3-gpiozero python3-pytest
libgles2 libegl1
nodejs            # 22.x from https://deb.nodesource.com/node_22.x (Node 22.23, npm 10.9)
```

Also present on the unit: `rpicam-apps-lite`, `python3-libgpiod`, `python3-rpi-lgpio`,
`v4l-utils`, `avahi-daemon`, `rpi-eeprom`, `rpi-connect-lite`.

## Software outside apt

| What | Version | Where | Source |
|---|---|---|---|
| MongoDB (unofficial Pi 4 build) | 7.0.x | `/opt/mongodb/bin` | github.com/themattman/mongodb-raspberrypi-binaries |
| OpenSSL 1.1 libs for mongod only | 1.1 | `/opt/mongodb/lib/libssl.so.1.1`, `libcrypto.so.1.1` | Debian 11 `libssl1.1` package (pi-setup.sh) |
| MediaMTX (RTSP server for live view) | v1.21.2 | `/usr/local/bin/mediamtx` | github.com/bluenviron/mediamtx releases, `linux_arm64` |
| AI models | see below | `~/dms/edge/models` | downloaded by `install-app.sh` |

## Configuration files

| File | Content |
|---|---|
| `/etc/mongod.conf` | dbPath `/var/lib/mongodb`, log `/var/log/mongodb/mongod.log`, `bindIp 127.0.0.1`, port 27017, WiredTiger cache 0.25 GB |
| `/etc/mosquitto/conf.d/dms.conf` | `listener 1883 127.0.0.1`, `allow_anonymous true` (localhost only) |
| `/etc/mediamtx.yml` | RTSP only on `:8554`, TCP; `authMethod: http` → `http://127.0.0.1:3000/api/stream/auth`; everything else off |
| `/etc/apt/apt.conf.d/80dms-network` | apt timeouts 20 s, 5 retries (the hotspot is slow) |
| `~/dms/backend/.env` | **secret, not in git**: `NODE_ENV PORT MONGODB_URI MQTT_URL JWT_SECRET CLIPS_DIR TLS_CERT TLS_KEY FIREBASE_SERVICE_ACCOUNT TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_FROM EMAIL_USER EMAIL_PASS` |

## Services (all start at boot)

| Service | Kind | Runs |
|---|---|---|
| `mongod` | system, user `mongodb` | `/opt/mongodb/bin/mongod --config /etc/mongod.conf` with `LD_LIBRARY_PATH=/opt/mongodb/lib` |
| `mosquitto` | system | MQTT broker |
| `mediamtx` | system, `DynamicUser=yes` | `/usr/local/bin/mediamtx /etc/mediamtx.yml` |
| `dms-backend` | **user** service (`~/.config/systemd/user/`) | `node src/server.js` in `~/dms/backend` |
| `dms-edge` | **user** service | `~/dms/edge/.venv/bin/python -m dms_edge`, env `DMS_DEVICE_ID=pi-vision-01`, `DMS_CLIPS_DIR=/var/lib/dms/clips` |

User services need **linger**: `loginctl enable-linger raspberrypi`.
The unit files are in `deploy/systemd/`.

## Application

| Path | What |
|---|---|
| `~/dms/backend` | Node backend (`npm ci --omit=dev`); WhatsApp via Baileys, **no browser needed** |
| `~/dms/edge` | Python pipeline |
| `~/dms/edge/.venv` | Python 3.13 venv **with `--system-site-packages`** (uses apt's numpy, OpenCV, picamera2, gpiozero, paho-mqtt, pyserial) plus pip: `ai-edge-litert` 2.4.1, `onnxruntime` 1.32.0 |
| `~/dms/edge/models` | `face_landmarker.task`, `face_detection_yunet_2023mar.onnx`, `face_recognition_sface_2021dec_int8.onnx`, `facial_expression_recognition_mobilefacenet_2022july_int8.onnx` |
| `~/dms/deploy`, `~/dms/docs` | copies from the repo |

MediaPipe 1.x is **not** used on the Pi (it crashes on the Pi 4); the face mesh model runs on LiteRT.

## Data: back this up, it cannot be rebuilt

| Data | Where | Size (Dec 2026) |
|---|---|---|
| Database: accounts, drivers and face embeddings, events, contacts, settings | `/var/lib/mongodb` | — |
| Secrets | `~/dms/backend/.env` | small |
| WhatsApp login (else re-scan the QR code in the app) | `~/dms/backend/whatsapp-auth` | 132 MB |
| Event video clips | `/var/lib/dms/clips` | 718 MB |

Back up the database with `mongodump` (`/opt/mongodb/bin` does not include it; use the
`mongodb-database-tools` arm64 release) or stop `mongod` and copy `/var/lib/mongodb`.

## Rebuild (from a blank disk)

1. Flash **Raspberry Pi OS Lite 64-bit** to the SSD with Raspberry Pi Imager: hostname
   `raspberrypi`, user `raspberrypi`, SSH on, Wi-Fi `PiTest`, time zone Asia/Karachi.
2. From the Mac: `ssh-copy-id raspberrypi@raspberrypi.local`.
3. Copy the repo to `~/dms` (`bash deploy/deploy.sh` does this), then on the Pi:
   `sudo bash ~/dms/deploy/pi-setup.sh`: apt packages, Node 22, MongoDB 7 + OpenSSL 1.1,
   Mosquitto, MediaMTX, `/var/lib/dms/clips`, groups, linger.
4. Put back `~/dms/backend/.env` (or copy `backend/.env.example` and set a new `JWT_SECRET`).
5. `bash ~/dms/deploy/install-app.sh`: `npm ci`, the venv, pip packages, models, user services.
6. Restore the data above (database, `whatsapp-auth`, clips) if you have a backup.
7. Pi config (below), then reboot.
8. Check: `curl http://raspberrypi.local:3000/api/health`, then
   `systemctl is-active mongod mosquitto mediamtx` and `systemctl --user is-active dms-backend dms-edge`.
   Sign in from the app and press **Start detecting**.

If the owner password is lost: `cd ~/dms/backend && npm run reset-password -- owner@email`.

## Pi configuration (raspi-config / boot files)

| Setting | State on 3 Dec 2026 | Needed for |
|---|---|---|
| Camera: `camera_auto_detect=1` in `config.txt` | on | OV5647 |
| Serial port hardware on, serial login console off (`raspi-config nonint do_serial_hw 0`, `do_serial_cons 1`; gives `enable_uart=1` and removes `console=serial0` from `cmdline.txt`) | on since 3 Dec 2026 (`/dev/serial0` → `ttyS0`); backups `config.txt.bak-gps`, `cmdline.txt.bak-gps` | GPS. Without a module, escalations say "no GPS fix" |
| Bootloader EEPROM up to date (`sudo rpi-eeprom-update -a`) | update pending | reliable USB-SSD boot |
| `/boot/firmware` mounted read-only, rw only during apt (power-loss protection) | not done | survives power cuts |
| UPS HAT + safe shutdown on power loss | not fitted | survives power cuts in the car |
