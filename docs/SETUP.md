# Setup: Mac, Pi and iPhone

Every command here runs on the Mac, in the `fyp` folder, unless it says otherwise.

## 1. Put the Mac, the Pi and the iPhone on one network

The Pi joins the Wi-Fi hotspot **`PiTest`** by itself when it starts. Then:

1. Turn on the `PiTest` hotspot and switch on the Pi. Wait about a minute.
2. Connect the **Mac** to `PiTest` too, and also the **iPhone**, unless the iPhone is the hotspot.
3. Check that the Mac can see the Pi:
   ```bash
   ping -c 3 raspberrypi.local
   ```
   If the name doesn't resolve, find the Pi's address on the hotspot's
   "connected devices" screen. Last time it was `10.204.129.249`.

The app and the dashboard find the Pi at `http://raspberrypi.local:3000` (app) and
`http://raspberrypi.local:4000` (dashboard). If the name doesn't resolve, use the address instead.

## 2. Log in to the Pi with a key instead of a password (once)

The Mac already has a key (`~/.ssh/id_ed25519`). Copy it to the Pi. This asks
for the Pi password **one last time**:

```bash
ssh-copy-id -i ~/.ssh/id_ed25519.pub raspberrypi@raspberrypi.local
```

Test it: this must print the Pi's name **without asking for a password**:

```bash
ssh -o BatchMode=yes raspberrypi@raspberrypi.local hostname
```

Optional: a short name, so `ssh pi` works. Add this to `~/.ssh/config`:

```
Host pi
  HostName raspberrypi.local
  User raspberrypi
  IdentityFile ~/.ssh/id_ed25519
```

## 3. Seed the Pi with test data

```bash
npm run seed:pi
```

This adds 120 realistic users with their cars, drivers, contacts, settings and
about 5,000 safety events. Every seed account signs in with password `Seed@12345`.
Remove them again with `npm run seed:pi -- raspberrypi.local --clear`. Real accounts
are never touched: seed accounts all use example.com/.org/.net emails.

## 4. Put the app on the iPhone

**On the Mac, once (and again whenever it says your login expired):**

1. Open **Xcode → Settings → Accounts**. Select your Apple ID. If it shows an error,
   remove it with "−" and add it again with "+", then sign in.
2. Open `app/ios/Runner.xcworkspace` in Xcode, select **Runner → Signing & Capabilities**,
   tick **Automatically manage signing** and choose your team (Personal Team).

**On the iPhone, once:**

1. Connect it to the Mac with the cable, unlock it and tap **Trust This Computer**.
2. **Settings → Privacy & Security → Developer Mode** → on (the phone restarts).

**Build and install:**

```bash
npm run build:ios
```
```bash
npm run install:ios
```

The first time, the phone may say "Untrusted Developer". Go to **Settings → General
→ VPN & Device Management**, tap your Apple ID and tap **Trust**.

A free Apple ID signs the app for **7 days only**. After that the app stops opening.
Connect the phone and run the two commands again.

**In the app:** sign in with your account or a seed account. If it can't find the
unit, set the server under Settings to `http://raspberrypi.local:3000`, or to the
Pi's address.

## 5. Run the tests

```bash
npm run install:all
```
Unit tests (backend, dashboard, edge in Python, app in Flutter):

```bash
npm run test:unit
```

End-to-end tests (the unit's API with its database, and the unit and dashboard
running together, used through the API and in Chrome):

```bash
npm run test:e2e
```

The tests run on the Mac only: they start their own temporary databases and
never touch the Pi.
