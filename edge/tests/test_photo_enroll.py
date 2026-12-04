"""Enrollment from the phone's camera or gallery: photos become the same kind of
embedding as a Pi-camera enrollment; bad photos are refused with a reason."""
import base64
import threading
from types import SimpleNamespace

import cv2
import numpy as np

from dms_edge import photo_enroll as pe
from dms_edge import pipeline as pl

RNG = np.random.default_rng(11)


def unit(v):
    v = np.asarray(v, np.float32)
    return v / np.linalg.norm(v)


PERSON = unit(RNG.normal(size=128))
STRANGER = unit(RNG.normal(size=128))


def near(v, noise=0.15):
    return unit(v + noise * unit(RNG.normal(size=128)))


def jpeg(w=800, h=600, value=120) -> str:
    img = np.full((h, w, 3), value, np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return base64.b64encode(buf.tobytes()).decode()


def fakes(plan):
    """plan[i] for photo i: ('ok', vector) | ('noface',) | ('many',) | ('bad', reason)."""
    calls = {"n": -1}

    def detect(img):
        calls["n"] += 1
        kind = plan[calls["n"]][0]
        if kind == "noface":
            return None, 0
        return SimpleNamespace(i=calls["n"]), (2 if kind == "many" else 1)

    def embed(img, face):
        step = plan[face.i]
        return (step[1], None) if step[0] == "ok" else (None, step[1])

    def crop(img, face):
        return f"crop{face.i}"

    return detect, embed, crop


def run(photos, plan):
    return pe.enroll_from_photos(photos, *fakes(plan), threshold=0.363)


def test_good_photos_give_one_averaged_embedding_and_a_profile_photo():
    r = run([jpeg(), jpeg(), jpeg()], [("ok", near(PERSON)), ("ok", near(PERSON)), ("ok", near(PERSON))])
    assert r["ok"] and r["used"] == 3 and r["rejected"] == []
    vec = np.asarray(r["vector"])
    assert vec.shape == (128,) and abs(np.linalg.norm(vec) - 1) < 1e-3
    assert float(vec @ PERSON) > 0.95  # the average is the person
    assert r["photo"] == "crop0"


def test_a_single_photo_is_enough():
    r = run([jpeg()], [("ok", near(PERSON))])
    assert r["ok"] and r["used"] == 1


def test_unusable_photos_are_skipped_with_reasons():
    r = run([jpeg(), jpeg(), jpeg(), jpeg()],
            [("noface",), ("many",), ("bad", "too blurry"), ("ok", near(PERSON))])
    assert r["ok"] and r["used"] == 1 and r["photo"] == "crop3"
    reasons = {x["index"]: x["reason"] for x in r["rejected"]}
    assert reasons[0] == "no face found"
    assert "more than one face" in reasons[1]
    assert reasons[2] == "too blurry"


def test_a_different_person_among_the_photos_is_left_out():
    r = run([jpeg(), jpeg(), jpeg()], [("ok", near(STRANGER)), ("ok", near(PERSON)), ("ok", near(PERSON))])
    assert r["ok"] and r["used"] == 2
    assert r["rejected"] == [{"index": 0, "reason": "does not look like the same person as the other photos"}]
    assert r["photo"] == "crop1"  # never the stranger's face
    assert float(np.asarray(r["vector"]) @ PERSON) > 0.9


def test_two_different_people_fail_instead_of_guessing():
    r = run([jpeg(), jpeg()], [("ok", near(PERSON)), ("ok", near(STRANGER))])
    assert not r["ok"] and "same person" in r["error"]


def test_nothing_usable_explains_each_photo():
    r = run([jpeg(), "not base64 at all!!"], [("noface",)])
    assert not r["ok"] and r["used"] == 0
    assert "photo 1: no face found" in r["error"] and "photo 2: not a readable" in r["error"]


def test_no_photos():
    assert not run([], [])["ok"]


def test_photos_are_decoded_and_scaled_down():
    img = pe.decode_photo(jpeg(4000, 3000))
    assert img is not None and max(img.shape[:2]) == pe.MAX_SIDE
    assert pe.decode_photo("data:image/jpeg;base64," + jpeg(100, 80)).shape[:2] == (80, 100)
    assert pe.decode_photo("") is None and pe.decode_photo(123) is None
    assert pe.decode_photo(base64.b64encode(b"hello").decode()) is None


class FakeMqtt:
    def __init__(self):
        self.sent = []
        self.done = threading.Event()

    def publish(self, kind, payload, retain=False):
        self.sent.append((kind, payload))
        if kind == "enrollment":
            self.done.set()


def test_pipeline_answers_photo_enrollment_like_a_camera_enrollment(monkeypatch):
    p = object.__new__(pl.Pipeline)  # no camera or models
    p.lock, p.enroll, p.detecting = threading.Lock(), None, True
    p._photo_lock, p._identity_reset_pending = threading.Lock(), False
    p._photo_landmarks = SimpleNamespace(detect_still=lambda img: (SimpleNamespace(i=0), 1))
    p._embedding_or_reason = lambda img, face: (near(PERSON), None)
    p.s = SimpleNamespace(verify_threshold=0.363)
    p.mqtt = FakeMqtt()
    monkeypatch.setattr(pl, "face_photo", lambda img, face: "profile")  # the real crop needs a real face box

    p._on_enroll({"driverId": "d1", "action": "photos", "photos": [jpeg(), jpeg()]})
    assert p.mqtt.done.wait(5)
    kind, msg = p.mqtt.sent[-1]
    assert kind == "enrollment"
    assert msg["driverId"] == "d1" and msg["status"] == "done" and msg["ok"] is True
    assert msg["source"] == "photos" and msg["used"] == 2 and msg["photo"] == "profile"
    assert msg["model"] == pl.MODEL_NAME and len(msg["vector"]) == 128
    assert p._identity_reset_pending  # the driver is identified again against the new profile
    assert p.enroll is None  # the camera enrollment state is untouched


def test_pipeline_reports_a_failure_instead_of_going_silent():
    p = object.__new__(pl.Pipeline)
    p.lock, p.enroll, p.detecting = threading.Lock(), None, True
    p._photo_lock, p._identity_reset_pending = threading.Lock(), False
    p._photo_landmarks = SimpleNamespace(detect_still=lambda img: (_ for _ in ()).throw(RuntimeError("boom")))
    p.s = SimpleNamespace(verify_threshold=0.363)
    p.mqtt = FakeMqtt()

    p._on_enroll({"driverId": "d1", "action": "photos", "photos": [jpeg()]})
    assert p.mqtt.done.wait(5)
    _, msg = p.mqtt.sent[-1]
    assert msg["ok"] is False and msg["status"] == "failed" and "boom" in msg["error"]
    assert not p._identity_reset_pending
