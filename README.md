# Vision Based Driver Monitoring and Safety Assistance System

A low-cost driver safety system for any car. A camera and a Raspberry Pi 4 watch the driver, detect drowsiness and
distraction in real time, sound an alarm, and message emergency contacts with the location if the driver does not
respond. A mobile app serves the owner and family, and a web dashboard serves the administrator.

*Final year project, BS Artificial Intelligence, COMSATS University Islamabad.*

[Problem](#the-problem) · [Solution](#the-solution) · [How it works](#how-it-works) · [Features](#features) ·
[Technologies](#technologies-used) · [Setup](#first-time-pi-setup) · [Tests](#tests) · [Limitations](#limitations)

## The problem

Tired, distracted or upset drivers cause road accidents, and often do not notice their own condition getting worse.

- **Most cars cannot help.** Driver monitoring is mainly found in expensive cars. Low- and mid-range cars have
  nothing that watches the driver.
- **Nobody is told.** If a driver stops responding, family or friends do not find out automatically, or learn where
  the car is.
- **Cloud monitoring is a poor fit.** It needs a constant internet connection, adds delay, and sends video of the
  driver away from the car.
- **Unknown drivers go unnoticed.** Many cars cannot tell the owner that a stranger is in the driver's seat.

## The solution

All detection runs **inside the car**, on a Raspberry Pi 4, so warnings do not depend on the internet.

| Problem | What this system does |
|---|---|
| Drowsy or distracted driving goes unnoticed | Tracks the eyes, mouth, head position and expression, and warns with a buzzer and an LED |
| The driver does not respond | Waits for an acknowledgement (15 s by default), then messages up to 5 emergency contacts with a Google Maps link |
| Cloud delay and lost connections | Detects, alerts and records offline; messages that could not be sent are retried when the internet returns |
| Privacy | Analyses video on the Pi and records only short clips around an event. Clips stay on the Pi; the dashboard gets the event records and the unknown-driver photo |
| Unknown driver | Recognises registered drivers by face, and sends the owner an alert with a photo when it sees someone else |
| Cost | Uses a Raspberry Pi 4, a camera module and a few small parts, with free pretrained AI models |

## How it works

```mermaid
flowchart LR
  subgraph car["In the car: Raspberry Pi 4"]
    cam[Camera] --> edge["AI pipeline<br/>Python"]
    gps[GPS] --> edge
    edge <--> io["Buzzer, LED,<br/>button"]
    edge <-->|MQTT| api["Backend<br/>Node.js + Express"]
    api <--> db[(MongoDB)]
    edge -->|live video| mtx[MediaMTX]
  end
  api <-->|REST + WebSocket| app["Mobile app<br/>Flutter"]
  mtx --> app
  api -->|"WhatsApp, email, SMS, push"| people["Owner and<br/>emergency contacts"]
  api <-->|sync every 30 s| dash["Admin dashboard<br/>Express + React"]
  dash <--> db2[(MongoDB)]
```

1. **See:** the camera sends 640×480 video at 15 frames per second to the Python pipeline.
2. **Understand:** AI models find the face, its landmarks, the expression and who is driving.
3. **Decide:** the signals are combined over time, so a blink or a mirror check does not raise an alarm.
4. **Warn:** the buzzer and LED go off, and the event appears in the app.
5. **Escalate:** if a critical alert is not acknowledged with the button or in the app, the emergency contacts are messaged.
6. **Record:** a clip from 15 s before to 15 s after the event is saved for review.

## Features

| What it detects | How |
|---|---|
| Drowsiness | Eyes closed for about 2 s (eye aspect ratio), or the head nodding with closed eyes |
| Fatigue | Share of time with closed eyes (PERCLOS), repeated yawns, slow blinks |
| Distraction | Head turned away, or the face out of view |
| Looking down at a phone | Head and eyes down for a sustained time |
| Emotional distress | Anger or fear that lasts |
| Unknown driver | Face does not match any registered driver |

**Mobile app:** live status and video, alerts, event history with clips, drivers and face registration, emergency
contacts, family and guest access, detection settings.

**Admin dashboard:** all users, vehicles and safety events in one place, charts, search, account and vehicle
controls, audit log, admin accounts and password reset.

## Technologies used

| Part | Technology | What it is used for |
|---|---|---|
| **Hardware** | Raspberry Pi 4, OV5647 camera module | Runs the whole in-car system and films the driver |
| | Buzzer, LED, push button, NEO-6M GPS (optional) | Warning, acknowledgement and location |
| **AI and vision** | Python, OpenCV, NumPy | Video pipeline, image processing and head pose |
| | MediaPipe Face Landmarker on LiteRT | Face landmarks for the eyes, mouth and head |
| | YuNet, SFace, MobileFaceNet on ONNX Runtime / OpenCV | Face detection, driver recognition, expression |
| | Picamera2, gpiozero, pySerial, FFmpeg | Camera, buzzer/LED/button, GPS, event clips |
| **Backend** | Node.js, Express | REST API for the app |
| | MongoDB, Mongoose | Accounts, drivers, events and settings |
| | MQTT (Mosquitto) | Messages between the AI pipeline and the backend |
| | WebSocket, MediaMTX | Live status and live video in the app |
| | JWT, bcrypt, Helmet | Sign-in, password hashing and secure headers |
| **Messages** | WhatsApp (Baileys), email (Nodemailer), Twilio SMS, ntfy, Firebase | Alerts to the owner and emergency contacts; each one is optional |
| **Mobile app** | Flutter, Dart, Provider, media_kit | One codebase for iPhone, Android and desktop |
| **Admin dashboard** | React, Vite, Recharts, Framer Motion | Web pages and charts |
| | Node.js, Express (MVC), MongoDB | Dashboard API and its own central database |
| **Testing** | Node test runner, pytest, flutter_test, Playwright | Unit, integration and browser end-to-end tests |
| **Deployment** | systemd, Bash, Terraform (AWS EC2, Caddy) | Services on the Pi; optional cloud hosting for the dashboard |

## AI models (all pretrained, nothing to train)

`edge/scripts/download_models.py` fetches them; the deploy script runs it on the Pi.

| Task | Model | Source |
|---|---|---|
| Face detection | YuNet | OpenCV Model Zoo |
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

## Project structure

| Folder | What it is |
|---|---|
| `edge/` | Python AI pipeline on the Pi: camera, detection, alerts, clips |
| `backend/` | Node.js API on the Pi: accounts, events, live feed, escalation messages |
| `app/` | Flutter app |
| `dashboard/` | Admin dashboard: Express API (`server/`) and React app (`web/`) |
| `e2e/` | End-to-end tests of the unit and dashboard running together |
| `deploy/` | Pi setup and install scripts, systemd services |
| `infra/` | Terraform config for an AWS server that hosts the dashboard ([infra/README.md](infra/README.md)) |
| `docs/` | [Setup guide](docs/SETUP.md), [MQTT messages](docs/mqtt-contract.md), [Pi inventory](docs/pi-inventory.md) |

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

From the project root:

```bash
npm run install:all    # once
npm run test:unit      # backend, dashboard, edge (Python) and app (Flutter)
npm run test:e2e       # API with its database, and the unit and dashboard together in Chrome
```

## Accounts and passwords

* **Owner**: registers in the app and controls everything. Add **family members** (see everything, get
  alerts, Start/Stop and live view) and **guests** (look only) under **Family & guests**.
* **Change your password**: menu (⋮) → **Change password**. Your other devices are signed out.
* **A family member or guest forgot theirs**: the owner resets it under **Family & guests** → ⋮ → **Reset password**.
* **The owner forgot theirs**: on the Pi run
  `cd ~/dms/backend && npm run reset-password -- you@example.com`. It prints a new password.
* **A dashboard admin forgot theirs**: **Forgot password?** on the dashboard's sign-in page, with the recovery code from
  **My account**; or another admin resets it on the **Admins** page; or on the Pi run
  `cd ~/dms/dashboard/server && npm run create-admin -- <admin email>`, which prints a new password.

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

## Limitations

* This is a prototype that assists the driver. It is not a certified medical or safety device.
* Poor light, glare, sunglasses, face masks or a turned head make detection less accurate.
* Escalation messages need the Pi to have internet; without it they wait and are retried for up to 6 hours.

## Not built yet

* Unauthorized occupant detection while parked (FR4.1) and key-left-inside (FR4.2) need engine/door
  signals and an object-detection model.
* Mobile push on the Flutter side needs a Firebase project (`firebase_messaging`; on iPhone also an APNs key).
