"""Face enrollment on the edge: live view → capture → result, driven by cmd/enroll."""
import threading

import numpy as np

from dms_edge import pipeline as pl
from dms_edge.landmarks import Face


class FakeMqtt:
    def __init__(self):
        self.sent = []

    def publish(self, kind, payload, retain=False):
        self.sent.append((kind, payload))


def make_pipeline():
    p = object.__new__(pl.Pipeline)  # skip camera / models
    p.mqtt, p.enroll, p.verified = FakeMqtt(), None, True
    p.lock, p.detecting = threading.Lock(), False
    p._embedding = lambda frame, face: np.ones(128)
    return p


FRAME = np.zeros((480, 640, 3), np.uint8)
FACE = Face(np.zeros((478, 2), np.float32), (250, 150, 140, 160))


def last(p):
    return p.mqtt.sent[-1][1]


def test_preview_streams_view_and_warns_when_nobody_is_there(monkeypatch):
    p = make_pipeline()
    p._on_enroll({"driverId": "d1", "action": "preview"})
    p._handle_enrollment(p.enroll, FRAME, None)
    msg = last(p)
    assert msg["status"] == "progress" and msg["mode"] == "preview"
    assert msg["faceVisible"] is False and msg["preview"]
    assert msg["samples"] == 0  # preview never stores samples


def test_capture_collects_samples_and_sends_photo(monkeypatch):
    p = make_pipeline()
    clock = [100.0]
    monkeypatch.setattr(pl.time, "monotonic", lambda: clock[0])
    p._on_enroll({"driverId": "d1", "action": "capture"})
    p._handle_enrollment(p.enroll, FRAME, FACE)
    p._handle_enrollment(p.enroll, FRAME, FACE)  # too soon after the first: not a new sample
    assert len(p.enroll["vectors"]) == 1
    for _ in range(pl.ENROLL_SAMPLES - 1):
        clock[0] += pl.ENROLL_SPACING
        p._handle_enrollment(p.enroll, FRAME, FACE)
    msg = last(p)
    assert msg["status"] == "done" and msg["ok"] is True
    assert len(msg["vector"]) == 128 and msg["photo"]
    assert p.enroll is None


def test_capture_without_a_person_fails_with_warning(monkeypatch):
    p = make_pipeline()
    p._on_enroll({"driverId": "d1", "action": "capture"})
    clock = [1000.0]
    monkeypatch.setattr(pl.time, "monotonic", lambda: clock[0])
    p.enroll["deadline"] = 1000.5
    p._handle_enrollment(p.enroll, FRAME, None)
    clock[0] = 1001.0
    p._handle_enrollment(p.enroll, FRAME, None)
    msg = last(p)
    assert msg["status"] == "failed" and msg["error"] == pl.NO_PERSON


def test_cancel_stops_only_that_driver():
    p = make_pipeline()
    p._on_enroll({"driverId": "d1", "action": "preview"})
    p._on_enroll({"driverId": "other", "action": "cancel"})
    assert p.enroll is not None
    p._on_enroll({"driverId": "d1", "action": "cancel"})
    assert p.enroll is None


def finish_capture(p, monkeypatch):
    clock = [100.0]
    monkeypatch.setattr(pl.time, "monotonic", lambda: clock[0])
    p._on_enroll({"driverId": "d1", "action": "capture"})
    for _ in range(pl.ENROLL_SAMPLES):
        clock[0] += pl.ENROLL_SPACING
        p._handle_enrollment(p.enroll, FRAME, FACE)


def test_enrolling_while_detecting_resets_who_is_driving(monkeypatch):
    """The previous driver must not stay "verified" until three new matches."""
    p = make_pipeline()
    p.detecting = True
    calls = []
    p._reset_identity = lambda: calls.append("identity")
    p._reset_driver_model = lambda: calls.append("model")
    p._publish_status = lambda now, force=False: calls.append(("status", force))
    finish_capture(p, monkeypatch)
    assert last(p)["ok"] is True
    assert calls == ["identity", "model", ("status", True)]


def test_finished_enrollment_does_not_clear_a_newer_request(monkeypatch):
    """The app may start a new enrollment (MQTT thread) while the old one finishes."""
    p = make_pipeline()
    p._on_enroll({"driverId": "d1", "action": "capture"})
    old = p.enroll
    p._on_enroll({"driverId": "d2", "action": "preview"})  # arrives meanwhile
    p._finish_enrollment(old, ok=False, error="x")
    assert p.enroll is not None and p.enroll["driverId"] == "d2"
