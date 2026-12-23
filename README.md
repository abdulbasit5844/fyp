# Vision Based Driver Monitoring and Safety Assistance System

| Folder | What it is |
|---|---|
| `backend/` | Node.js + Express + MongoDB API, JWT auth, WebSocket feed, MQTT bridge, FCM/SMS escalation |
| `edge/` | Python pipeline on the Pi: camera → MediaPipe landmarks → EAR, head pose, emotion → fusion → alerts, clips |
| `app/` | Flutter app (iPhone, Android, Windows/Linux desktop): login, live status, alerts, event logs + video, settings |
| `dashboard/` | Admin dashboard: Express MVC API + MongoDB (`server/`) and a React app (`web/`); the units sync to it |
| `deploy/` | Pi setup script, install script and systemd user services |
| `infra/` | Terraform config for an AWS EC2 server that hosts the admin dashboard ([infra/README.md](infra/README.md)) |
| `docs/mqtt-contract.md` | Topics and payloads between the edge pipeline and the backend |

## Architecture (all on the Raspberry Pi 4)

```
camera ─► edge pipeline (Python) ──MQTT 127.0.0.1:1883──► backend (Node) ──► MongoDB 7 (127.0.0.1)
             │ buzzer / LED / button (GPIO)                   │  REST + WebSocket :3000
             │ GPS (UART)                                     ▼
             └ clips → /var/lib/dms/clips ◄── streamed ── Flutter app (laptop / Pi / phone)
                                                              FCM push / Twilio SMS → emergency contacts
```

## First-time Pi setup

1. Copy the code to the Pi (from the project root, in Terminal on macOS or Git Bash on Windows):
   `bash deploy/deploy.sh` (default `raspberrypi@raspberrypi.local`; or e.g. `raspberrypi@10.204.129.249`)
   (first run will fail at the install step until step 2 is done; that is expected).
2. On the Pi, once: `sudo bash ~/dms/deploy/pi-setup.sh` installs Node 22, MongoDB 7.0
   (community Pi 4 build, 256 MB cache, localhost only), Mosquitto, OpenCV, ffmpeg and GPIO libraries.
3. Then `bash deploy/deploy.sh` again. It installs dependencies, downloads models, creates
   `backend/.env` with a random JWT secret, and starts `dms-backend` and `dms-edge`.

Logs: `journalctl --user-unit dms-backend -f` and `journalctl --user-unit dms-edge -f` on the Pi.

## Wiring (BCM pin numbers, change in `deploy/systemd/dms-edge.service` via `DMS_*_PIN`)

| Part | Pin |
|---|---|
| Active buzzer (+) | GPIO 17 |
| LED (+, with 330 Ω resistor) | GPIO 27 |
| Acknowledge button (to GND) | GPIO 22 |
| NEO-6M GPS TX → Pi RX | GPIO 15 (`/dev/serial0`; enable the serial port in `raspi-config`) |

## Running the app

### iPhone (macOS)

Needs Xcode, the Flutter SDK and CocoaPods (`brew install cocoapods`).

```
cd app
flutter pub get
flutter run                 # on a connected iPhone, or pick an iOS Simulator
```
First time on a real iPhone: connect it by cable, unlock it and tap **Trust**, turn on
**Settings → Privacy & Security → Developer Mode**, then open `app/ios/Runner.xcworkspace` in Xcode once,
choose your Apple ID under **Runner → Signing & Capabilities → Team**, and run `flutter run` again.
On first launch, allow **Local Network** access: the app needs it to reach the Pi on Wi-Fi.
The iPhone must be on the same Wi-Fi as the Pi.

### Other platforms

```
cd app
flutter run -d windows      # or -d linux on the Pi, or an Android device
```
Sign in with the Pi's address: `http://raspberrypi.local:3000` (the default), or its IP, e.g. `http://10.204.129.249:3000`. First use: register → Devices & drivers →
Pair a unit (`pi-vision-01`) → add a driver → Enroll face → add emergency contacts.

**Enroll face** offers three sources: the **vehicle camera** (the driver sits facing the unit; most
reliable, since it is the camera that will recognise them), **this phone's camera**, or the **photo
gallery** (1 to 5 photos). Photos are sent to the unit, which reads the face with the same model as its
camera and says which photos it could not use and why (no face, several faces, turned away, blurry, or a
different person).

## AI models (all pretrained, nothing to train)

`edge/scripts/download_models.py` fetches them; the deploy script runs it on the Pi.

| Task | Model | Source |
|---|---|---|
| Face landmarks → EAR drowsiness, head pose (solvePnP) | MediaPipe Face Landmarker (float16) | Google MediaPipe |
| Driver identity | SFace, INT8, 128-d embeddings | OpenCV Model Zoo |
| Emotion, 7 classes | MobileFaceNet facial expression, INT8 | OpenCV Model Zoo |

### Optional: custom MobileNetV2 emotion model

Not needed. If you later want a model trained yourself, train MobileNetV2 on FER-2013 (GPU or Colab):

```
pip install -r edge/training/requirements.txt
python edge/training/train_emotion.py --data path/to/fer2013 --epochs 30
```
Copy `emotion_mobilenetv2_int8.onnx` and `.json` from `training/output/` to `~/dms/edge/models/` on the Pi;
the pipeline prefers it automatically.

## Optional services

* **Push notifications (FCM)**: create a Firebase project, download a service-account JSON to the Pi and
  set `FIREBASE_SERVICE_ACCOUNT=/path/to/file.json` in `backend/.env`.
* **SMS fallback (Twilio)**: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`.
* **Email escalation (free)**: set `EMAIL_USER` (a Gmail address) and `EMAIL_PASS` (a Google app password) in
  `backend/.env`. Every emergency contact with an email address gets an SOS email with the Maps link,
  alongside push/SMS.
* **HTTPS (SEC-1)**: set `TLS_CERT` / `TLS_KEY` and use `https://` in the app.

Without these, escalations are still logged and shown in the app; delivery is recorded as failed with the reason.

**Phone notifications (screen off).** Alerts and escalations ring the owner's and family's phones through the
free [ntfy](https://ntfy.sh) app, which works without a paid Apple developer account. Each owner gets a private
random topic (Settings → Phone notifications in the app shows it, with setup steps and a test button). Settings →
Notifications switches alert and escalation notifications on or off. `NTFY_URL` points at a self-hosted ntfy
server instead of ntfy.sh; `NTFY=off` disables it. Firebase push is still used if `FIREBASE_SERVICE_ACCOUNT` is set.

**Phone and unit on the same Wi-Fi.** The app talks to the Pi directly, so the phone must be on the same network
as the unit (e.g. the hotspot the Pi uses). The default address is `http://raspberrypi.local:3000`; the Pi's IP
also works. Alerts and escalations still reach phones anywhere through ntfy, WhatsApp and email.

**Camera placement.** See [docs/camera-placement.png](docs/camera-placement.png): low on the dashboard or steering
column, straight in front of the driver, 15–25 cm below the eyes and 50–80 cm away, aimed up at the face. From
there a phone glance tips the face towards the camera, so "Distracted by phone" is detected reliably.

**Power cuts.** Turn the unit off from the app (home page → Vehicle unit → Turn off / Restart, owner only) before
unplugging it. Run `bash ~/dms/deploy/power-safety.sh` once on the Pi: it allows the backend to run only
`systemctl poweroff` / `reboot` as root, and mounts the boot partition read-only so a power cut cannot corrupt the
boot files. apt makes it writable during installs automatically; run `boot-rw` before editing `config.txt` or using
`raspi-config`, and `boot-ro` afterwards. `--undo` reverts both.

**Location without a GPS module.** When the GPS has no fix (or is not fitted), the backend estimates the
location every 2 minutes: it lists the Wi-Fi networks around the Pi (`nmcli`, no root needed) and asks
[BeaconDB](https://beacondb.net) (free, no key) where they are, or Google's Geolocation API when
`GOOGLE_GEOLOCATION_API_KEY` is set in `backend/.env` (much better coverage; needs a Google Cloud project with
billing on). Phone hotspots and `_nomap` networks are skipped. With fewer than two known networks it falls back to
the area of the internet connection's IP address (ipinfo.io, then ip-api.com), which can be several km off, often
the city. Escalation messages say which it is ("Approximate location (from nearby Wi-Fi, ±40 m)" or "Approximate
area only … may be several km off") and always carry the Google Maps link. A fix is used for up to 30 minutes, so
a message resent after the internet returns still shows where the vehicle was. `GEOLOCATION=off` turns it off.

**No internet on the Pi.** Detection, alerts, clips and the event log all work offline (the app talks to the Pi
directly). An escalation message (WhatsApp, email, SMS, push) that cannot go out because the Pi has no internet is
kept as *pending* — the app shows "waiting for internet" — and the Pi sends it again every 30 s, marked as
delayed with the original alert time, once the connection is back. After 6 hours without internet it is given up
on and marked failed. Missing setup (e.g. email not configured) is not retried.

## Tests

On a laptop the edge tests need Python 3.12 (MediaPipe has no wheels for 3.13+ yet):
`python3.12 -m venv edge/.venv && edge/.venv/bin/pip install -r edge/requirements.txt`.

```
cd backend && npm test                     # API + edge→backend flow, in-memory MongoDB
cd edge && .venv/bin/python -m pytest      # EAR, head pose, NMEA, fusion, alerts, recorder
                                           # (Windows: .venv/Scripts/python)
cd app && flutter test
```

## Accounts and passwords

* **Owner**: registers in the app and controls everything. Add **family members** (see everything, get
  alerts, Start/Stop and live view) and **guests** (look only) under **Family & guests**.
* **Change your password**: menu (⋮) → **Change password**. Your other devices are signed out.
* **A family member or guest forgot theirs**: the owner resets it under **Family & guests** → ⋮ → **Reset password**.
* **The owner forgot theirs**: on the Pi run
  `cd ~/dms/backend && npm run reset-password -- you@example.com`. It prints a new password.

## Admin dashboard

`dashboard/server` is a separate Express (MVC) API with its own MongoDB database (`dms_admin`); it serves the
React app from `dashboard/web` (built with `npm run build` there, into `server/public`). Every unit's backend
pushes its accounts, cars, drivers, contacts, settings, events (with photos) and notification logs to it every
30 s when `DASHBOARD_URL` and `DASHBOARD_SYNC_KEY` are set in `backend/.env`, catches up after time offline, and
carries out admin commands (suspend / re-enable, reset password, delete, rename, unlink, detection on/off, alert
settings, resolve events). Accounts with the same email on several units are one user with several cars.

On the Pi (for testing): `bash ~/dms/deploy/dashboard-setup.sh` sets it up on port 4000, registers the unit and
prints the first admin's password. Elsewhere (e.g. EC2): `npm ci --omit=dev`, a `.env` from `.env.example`
(`COOKIE_SECURE=true` behind HTTPS), `npm run create-admin -- you@example.com`, `npm run create-unit -- <unit-id>`,
then point each unit's `DASHBOARD_URL` at it.

## Not built yet

* Unauthorized occupant detection while parked (FR4.1) and key-left-inside (FR4.2) need engine/door
  signals and an object-detection model.
* Mobile push on the Flutter side needs a Firebase project (`firebase_messaging`; on iPhone also an APNs key).
