"""Round decision policy; no model, network, or GPU dependencies."""
from dataclasses import dataclass
import math


@dataclass
class Coin:
    side: str
    confidence: float | None
    box: tuple[float, float, float, float]
    aspect_ratio: float | None = None

    def wire(self):
        return {"side": self.side, "confidence": self.confidence, "box": list(self.box)}


def overlap(a, b):
    x = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    y = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return x * y


def readable(coins, threshold=0.9, *, require_confidence=True):
    if len(coins) != 3:
        return False
    for c in coins:
        if c.side not in ("kara", "krus"):
            return False
        if require_confidence and (c.confidence is None or not math.isfinite(c.confidence) or not threshold <= c.confidence <= 1):
            return False
        x1, y1, x2, y2 = c.box
        if not all(math.isfinite(n) for n in c.box) or not (0.005 < x1 < x2 < 0.995 and 0.005 < y1 < y2 < 0.995):
            return False
        width, height = x2 - x1, y2 - y1
        if min(width, height) < 0.04 or not 0.7 <= (c.aspect_ratio if c.aspect_ratio is not None else width / height) <= 1.43:
            return False
    return not any(overlap(a.box, b.box) > 0 for i, a in enumerate(coins) for b in coins[i + 1:])


def same_coins(a, b):
    # Stable boxes are disjoint, so ordering by horizontal center is sufficient here.
    a = sorted(a, key=lambda c: (c.box[0] + c.box[2], c.box[1] + c.box[3]))
    b = sorted(b, key=lambda c: (c.box[0] + c.box[2], c.box[1] + c.box[3]))
    return len(a) == len(b) and all(x.side == y.side and max(abs(p-q) for p, q in zip(x.box, y.box)) <= 0.02 for x, y in zip(a, b))


class Policy:
    def __init__(self, threshold=0.9, stable_seconds=2.0, stable_frames=10):
        self.threshold = threshold
        self.stable_seconds = stable_seconds
        self.stable_frames = stable_frames
        self.status = "waiting"
        self.message = "Ready. Toss all three coins now."
        self.motion_seen = False
        self.motion_frames = 0
        self.since = None
        self.frames = 0
        self.reference = []
        self.proposal = None

    def unavailable(self, message):
        self.status, self.message = "unavailable", message
        self.proposal = None

    def update(self, coins, moving, now):
        if self.status == "unavailable":
            return
        if self.status == "proposed":
            if moving or not readable(coins, self.threshold) or not same_coins(self.reference, coins):
                self.unavailable("The proposed coins changed. Staff must retry or confirm manually.")
            return
        self.motion_frames = self.motion_frames + 1 if moving else 0
        if self.motion_frames >= 2:
            self.motion_seen = True
        if not self.motion_seen:
            return
        self.status, self.message = "detecting", "Waiting for three readable coins to remain still."
        if moving or not readable(coins, self.threshold):
            self.since, self.frames, self.reference = None, 0, []
            return
        if self.since is None or not same_coins(self.reference, coins):
            self.since, self.frames, self.reference = now, 1, list(coins)
        else:
            self.frames += 1
        if now - self.since >= self.stable_seconds and self.frames >= self.stable_frames:
            self.status, self.message = "proposed", "Three settled coin faces detected."
            self.proposal = {"coins": [c.wire() for c in coins], "winner": "kara" if sum(c.side == "kara" for c in coins) >= 2 else "krus"}
