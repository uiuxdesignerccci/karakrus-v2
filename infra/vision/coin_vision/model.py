import hashlib
import json
import os
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

from .policy import Coin, overlap

CLASSES = ["kara", "krus", "unreadable_coin"]


def preprocess(image, size):
    ratio = min(size / image.shape[0], size / image.shape[1])
    resized = cv2.resize(image, (int(image.shape[1] * ratio), int(image.shape[0] * ratio)))
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    canvas[:resized.shape[0], :resized.shape[1]] = resized
    return np.ascontiguousarray(canvas.transpose(2, 0, 1), dtype=np.float32)[None], ratio


class Model:
    def __init__(self, directory):
        directory = Path(directory)
        self.manifest = json.loads((directory / "manifest.json").read_text())
        m = self.manifest
        if m.get("classes") != CLASSES or m.get("preprocessing") != "yolox-bgr-114-fp32" or m.get("decoded") is not True or m.get("input_size") != 640:
            raise ValueError("Incompatible model manifest: expected the custom three-class 640px coin model.")
        path = directory / "coins.onnx"
        self.digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if m.get("sha256") != self.digest:
            raise ValueError("Model checksum does not match manifest.")
        options = ort.SessionOptions()
        options.intra_op_num_threads = int(os.getenv("VISION_THREADS", "2"))
        self.session = ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])
        self.input = self.session.get_inputs()[0].name
        if self.session.get_inputs()[0].shape != [1, 3, 640, 640]:
            raise ValueError("Unexpected ONNX input dimensions.")
        self.predict(np.full((640, 640, 3), 114, dtype=np.uint8))

    def predict(self, image):
        tensor, ratio = preprocess(image, 640)
        rows = self.session.run(None, {self.input: tensor})[0][0]
        if rows.ndim != 2 or rows.shape[1] != 8 or not np.isfinite(rows).all():
            raise ValueError("Unexpected ONNX output; expected decoded YOLOX with three classes.")
        scores = rows[:, 4:5] * rows[:, 5:]
        ids = scores.argmax(axis=1)
        confidence = scores[np.arange(len(rows)), ids]
        indices = np.flatnonzero(confidence >= 0.25)
        indices = indices[np.argsort(confidence[indices])[::-1]]
        h, w = image.shape[:2]
        result = []
        for i in indices:
            cx, cy, bw, bh = rows[i, :4] / ratio
            box = (max(0., float((cx-bw/2)/w)), max(0., float((cy-bh/2)/h)), min(1., float((cx+bw/2)/w)), min(1., float((cy+bh/2)/h)))
            if box[2] <= box[0] or box[3] <= box[1]:
                continue
            area = (box[2]-box[0]) * (box[3]-box[1])
            if any(overlap(box, c.box) / max(1e-9, area + (c.box[2]-c.box[0])*(c.box[3]-c.box[1]) - overlap(box, c.box)) > 0.45 for c in result):
                continue
            result.append(Coin(CLASSES[int(ids[i])], float(confidence[i]), box, float(bw / max(bh, 1e-9))))
            if len(result) >= 20:
                break
        return result


def crop_frame(image, roi):
    h, w = image.shape[:2]
    x, y, width, height = roi
    return image[int(y*h):int((y+height)*h), int(x*w):int((x+width)*w)]


def motion_between(previous, image, coins):
    gray = cv2.GaussianBlur(cv2.cvtColor(cv2.resize(image, (320, 320)), cv2.COLOR_BGR2GRAY), (5, 5), 0)
    return gray, motion_changed(previous, gray, coins)


def motion_changed(previous, gray, coins):
    if previous is None:
        return False
    delta = cv2.absdiff(previous, gray)
    moving = float(np.mean(delta > 20)) > float(os.getenv("VISION_MOTION_FRACTION", "0.005"))
    for c in coins:
        x1, y1, x2, y2 = (max(0, min(320, int(n*320))) for n in c.box)
        patch = delta[y1:y2, x1:x2]
        if patch.size and float(np.mean(patch > 10)) > 0.03:
            moving = True
    return moving


def snapshot(image, coins):
    import base64
    output = image.copy()
    h, w = output.shape[:2]
    for c in coins:
        x1, y1, x2, y2 = (int(n * (w if i % 2 == 0 else h)) for i, n in enumerate(c.box))
        cv2.rectangle(output, (x1, y1), (x2, y2), (0, 220, 0), 2)
        label = c.side if c.confidence is None else f"{c.side} {c.confidence:.2f}"
        cv2.putText(output, label, (x1, max(18, y1-6)), cv2.FONT_HERSHEY_SIMPLEX, .5, (0, 220, 0), 1)
    scale = min(1, 640/max(h, w))
    output = cv2.resize(output, (int(w*scale), int(h*scale)))
    ok, data = cv2.imencode(".jpg", output, [cv2.IMWRITE_JPEG_QUALITY, 75])
    if not ok:
        raise ValueError("Could not encode detection evidence.")
    return base64.b64encode(data).decode()
