"""Face enrollment from photos taken with the phone or picked from its gallery.

The photos come from the app (through the backend) and are turned into the
same SFace embedding as a Pi-camera enrollment, with the same face detector,
alignment and model, so the unit recognises the driver either way.
"""
from __future__ import annotations

import base64
from typing import Callable

import cv2
import numpy as np

MAX_PHOTOS = 5
MAX_PHOTO_B64 = 8_000_000  # characters of base64 per photo (~6 MB image)
MAX_SIDE = 1280  # larger photos are scaled down: the face is aligned to 112x112 anyway

# detect(image) -> (face or None, number of faces seen)
Detect = Callable[[np.ndarray], tuple[object | None, int]]
# embed(image, face) -> (embedding or None, reason it could not be used)
Embed = Callable[[np.ndarray, object], tuple[np.ndarray | None, str | None]]
# photo(image, face) -> base64 JPEG for the driver's profile
Crop = Callable[[np.ndarray, object], str]


def decode_photo(b64: str) -> np.ndarray | None:
    """Base64 JPEG/PNG → BGR image (EXIF rotation applied), at most MAX_SIDE px."""
    if not isinstance(b64, str) or not b64 or len(b64) > MAX_PHOTO_B64:
        return None
    if b64.startswith("data:"):  # data URL from a browser
        b64 = b64.split(",", 1)[-1]
    try:
        raw = base64.b64decode(b64, validate=False)
    except (ValueError, TypeError):
        return None
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)  # honours EXIF orientation
    if img is None or img.size == 0:
        return None
    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v) + 1e-9)


def odd_ones_out(vectors: list[np.ndarray], threshold: float) -> list[int]:
    """Indexes of embeddings that do not look like the same person as the rest
    (cosine similarity to the mean of the others below the match threshold)."""
    if len(vectors) < 2:
        return []
    out = []
    for i, v in enumerate(vectors):
        others = _unit(np.mean([u for j, u in enumerate(vectors) if j != i], axis=0))
        if float(np.dot(_unit(v), others)) < threshold:
            out.append(i)
    return out


def enroll_from_photos(photos: list, detect: Detect, embed: Embed, crop: Crop, threshold: float) -> dict:
    """Returns the enrollment result: ok, vector (mean of the usable photos),
    photo (profile picture), used, rejected [{index, reason}] and error."""
    rejected: list[dict] = []
    vectors: list[np.ndarray] = []
    sources: list[int] = []
    crops: list[str] = []  # profile picture candidates, one per usable photo

    if not isinstance(photos, list) or not photos:
        return {"ok": False, "used": 0, "rejected": [], "error": "No photos received."}
    for i, b64 in enumerate(photos[:MAX_PHOTOS]):
        img = decode_photo(b64)
        if img is None:
            rejected.append({"index": i, "reason": "not a readable JPEG or PNG image"})
            continue
        face, count = detect(img)
        if face is None:
            rejected.append({"index": i, "reason": "no face found"})
            continue
        if count > 1:
            rejected.append({"index": i, "reason": "more than one face: use a photo of the driver alone"})
            continue
        vec, reason = embed(img, face)
        if vec is None:
            rejected.append({"index": i, "reason": reason or "face not clear enough"})
            continue
        vectors.append(_unit(np.asarray(vec, np.float32)))
        sources.append(i)
        crops.append(crop(img, face))

    odd = odd_ones_out(vectors, threshold)
    if odd and len(odd) * 2 >= len(vectors):
        # No clear majority: the photos may show different people.
        return {"ok": False, "used": 0, "rejected": rejected,
                "error": "The photos do not seem to show the same person. Use photos of one driver only."}
    for k in reversed(odd):
        rejected.append({"index": sources[k], "reason": "does not look like the same person as the other photos"})
        del vectors[k], sources[k], crops[k]
    rejected.sort(key=lambda r: r["index"])

    if not vectors:
        detail = "; ".join(f"photo {r['index'] + 1}: {r['reason']}" for r in rejected)
        return {"ok": False, "used": 0, "rejected": rejected,
                "error": f"None of the photos could be used ({detail}). Use a clear, well-lit photo of the "
                         "driver's face looking at the camera."}
    mean = _unit(np.mean(vectors, axis=0))
    return {"ok": True, "vector": [round(float(v), 6) for v in mean], "photo": crops[0],
            "used": len(vectors), "rejected": rejected}
