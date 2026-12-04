# MQTT contract: edge pipeline ⇄ backend

Broker: Mosquitto on the Pi, `127.0.0.1:1883`, localhost only. Every payload is JSON.
`{id}` is the edge device ID (e.g. `pi-vision-01`). Timestamps are ISO-8601 UTC strings.

## Edge → backend

| Topic | QoS / retain | Payload |
|---|---|---|
| `dms/{id}/status` | 1, retained; also the Last Will with `{"online": false}` (also published on a clean stop) | `{online, state: "safe"\|"warning"\|"critical", detecting (Start/Stop from the app), monitoring (detecting and the driver verified), identity: "verifying"\|"verified"\|"unknown"\|"none", driverPresent (false = no face in the camera for 2 s), driverId?, location?: {lat, lng, accuracyM}, live (streaming the live view), liveQuality?: "480p"\|"720p"\|"1080p", fps (camera frame rate), cameraConnected, pipelineVersion, ts}` |
| `dms/{id}/event` | 1 | `{eventId, type, severity: "warning"\|"critical", detectedAt, description?, driverId?, signals?: {ear, emotion, emotionConfidence, yaw, pitch, roll, sustainedMs, mouthOpen, perclos, blinkRate, blinkMs, yawns}, location?}` |
| `dms/{id}/event/ack` | 1 | `{eventId, ts}`: driver pressed the physical button |
| `dms/{id}/event/escalate` | 1 | `{eventId, location?: {lat, lng, accuracyM, capturedAt}, ts}`: acknowledgment window expired |
| `dms/{id}/event/resolve` | 1 | `{eventId, ts}`: condition cleared (warnings only) |
| `dms/{id}/clip` | 1 | `{eventId, filePath, status: "available"\|"deleted", sizeBytes?, durationSec?, preEventSec?, postEventSec?, startedAt?}` |
| `dms/{id}/enrollment` | 1 | Result: `{driverId, status: "done"\|"failed", ok, vector?, model?, photo? (base64 JPEG, 200 px), error?}` (from photos also `source`, `used`, `rejected`, see `cmd/enroll`). During preview and capture, every 0.4 s: `{driverId, status: "progress", mode: "preview"\|"capture", samples, needed, faceVisible, secondsLeft, preview}` (`preview` = base64 JPEG, 320 px wide) |

`type` is one of `drowsiness`, `yawning`, `fatigue`, `inattention`, `looking_down`, `emotional_distress`,
`unverified_driver`, `unauthorized_occupant`, `key_left_inside`. `yawning` and `fatigue` are always warnings.

**Driver identity.** Monitoring starts only when an authorized enrolled driver is recognised (3 matching
face checks in a row). Six clear looks that match no authorized driver (about 2 s), or 15 s with the face
never clear enough, raise one `unverified_driver` event (critical, `photo` = base64 JPEG of the person). It
is silent in the car: the backend escalates it at once to the owner's WhatsApp with the photo (no
acknowledgment window, emergency contacts are not messaged). The check keeps running; if an authorized
driver is recognised later, the event is resolved and monitoring starts.

## Backend → edge

| Topic | QoS / retain | Payload |
|---|---|---|
| `dms/{id}/config` | 1, retained | `{earThreshold, earSustainSec, headPoseThresholdDeg, headPitchThresholdDeg, headPoseSustainSec, emotionSustainSec, ackWindowSec, alertSensitivity, videoRecordingEnabled, notifications, revision}` |
| `dms/{id}/drivers` | 1, retained | `[{id, displayName, isAuthorized, embeddings: [{vector, model}]}]` |
| `dms/{id}/cmd/ack` | 1 | `{eventId}`: acknowledged from the mobile app; the edge stops the alarm and cancels escalation |
| `dms/{id}/cmd/detection` | 1, retained | `{enabled}`: Start/Stop detecting from the app. Stopped: no detection, recording or alerts (enrollment still works); open alerts are resolved |
| `dms/{id}/cmd/enroll` | 1 | `{driverId, action: "photos", photos: [base64 JPEG/PNG/WebP, 1 to 5]}`: enrollment from photos taken with the phone or picked from its gallery. The unit finds the face in each photo (same detector, alignment, quality checks and SFace model as its camera), leaves out photos with no face, several faces, a turned or blurred face, or a different person, and answers on `dms/{id}/enrollment` with `{driverId, status: "done"\|"failed", ok, source: "photos", used, rejected: [{index, reason}], vector?, model?, photo?, error?}` |
| `dms/{id}/cmd/enroll` | 1 | `{driverId, action: "preview"\|"capture"\|"cancel"}`: `preview` streams the camera view to the app (stops after 120 s without Capture), `capture` collects the face samples and photo (8 s), `cancel` stops. Progress and the result go to `dms/{id}/enrollment`. Enrolling while detecting makes the unit identify the driver again |
| `dms/{id}/cmd/live` | 1 | `{enabled: true, quality: "480p"\|"720p"\|"1080p"}` / `{enabled: false}`: live view. The unit publishes H.264 over RTSP to MediaMTX on the Pi (`rtsp://<pi>:8554/{id}`; viewers need a ticket from `POST /api/devices/:id/live`). The app repeats `enabled: true` every 20 s; without it the stream stops after 45 s |

## Alert lifecycle

```
edge detects sustained condition ─► event (status active) ─► buzzer/LED + app alert
        │                                   │
        │ button press / app ack ◄──────────┤
        ▼                                   ▼ ackWindowSec expires (critical only)
   acknowledged                        escalate ─► backend sends GPS to emergency contacts
```

Escalation messages (email, WhatsApp, SMS, push) include the location as a Google Maps link, or
"Location: not available (no GPS fix)" when the GPS has no fix (FR6.3).

Unpairing a device clears its retained `config`, `drivers` and `cmd/detection` messages (empty retained
payloads), so the broker keeps no face embeddings for a unit nobody owns.

The edge owns the acknowledgment timer. The backend ignores an escalation for an
event that is already acknowledged, which handles the race between a late app
acknowledgment and the timer firing.
