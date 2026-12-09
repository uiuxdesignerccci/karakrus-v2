import argparse
import json
from pathlib import Path
import time

import cv2

from common import CLASSES, load_dataset
from coin_vision.model import Model, crop_frame, motion_between
from coin_vision.policy import Coin, Policy, overlap, readable


def iou(a, b):
    intersection = overlap(a, b)
    return intersection / max(1e-9, (a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - intersection)


def main():
    p = argparse.ArgumentParser(description="Evaluate coin detections, static-frame winners, and complete held-out toss clips.")
    p.add_argument("--model", default="/output/export")
    p.add_argument("--data", default="/data/dataset")
    p.add_argument("--split", choices=["val", "test"], default="test")
    p.add_argument("--clips", help="JSON manifest of clips beginning before the toss, with file, winner (or null), and optional roi")
    p.add_argument("--output", default="/output/evaluation.json")
    args = p.parse_args()
    detector = Model(args.model)
    root, data, groups = load_dataset(args.data, args.split)
    counts = {name: {"tp": 0, "fp": 0, "fn": 0} for name in CLASSES}
    confusion = {name: {other: 0 for other in CLASSES} for name in CLASSES}
    rounds = {"frames": 0, "readable_frames": 0, "accepted": 0, "correct": 0, "wrong": 0, "unsafe_acceptances": 0}
    durations = []
    for info in data["images"]:
        path = (root/"images"/info["file_name"]).resolve()
        if not path.is_relative_to((root/"images").resolve()):
            raise ValueError("Image path escapes dataset.")
        image = cv2.imread(str(path))
        if image is None:
            raise ValueError(f"Missing image {path}")
        h, w = image.shape[:2]
        truth = [Coin(CLASSES[int(c[4])], 1., (c[0]/w, c[1]/h, c[2]/w, c[3]/h), (c[2]-c[0])/(c[3]-c[1])) for c in groups[info["id"]]]
        begin = time.monotonic(); found = detector.predict(image); durations.append(time.monotonic()-begin)
        matched = set()
        for c in sorted(found, key=lambda c: c.confidence, reverse=True):
            candidates = [(iou(c.box, t.box), i) for i, t in enumerate(truth) if i not in matched]
            score, index = max(candidates, default=(0, -1))
            if score >= .5:
                matched.add(index)
                actual = truth[index].side
                confusion[actual][c.side] += 1
                if actual == c.side:
                    counts[c.side]["tp"] += 1
                else:
                    counts[c.side]["fp"] += 1; counts[actual]["fn"] += 1
            else:
                counts[c.side]["fp"] += 1
        for i, c in enumerate(truth):
            if i not in matched:
                counts[c.side]["fn"] += 1
        rounds["frames"] += 1
        valid = readable(truth)
        rounds["readable_frames"] += int(valid)
        if readable(found):
            rounds["accepted"] += 1
            winner = "kara" if sum(c.side == "kara" for c in found) >= 2 else "krus"
            expected = "kara" if sum(c.side == "kara" for c in truth) >= 2 else "krus"
            if not valid: rounds["unsafe_acceptances"] += 1
            elif winner == expected: rounds["correct"] += 1
            else: rounds["wrong"] += 1
    clip_results = []
    if args.clips:
        manifest = Path(args.clips)
        for item in json.loads(manifest.read_text()):
            if item["winner"] not in (None, "kara", "krus"):
                raise ValueError("Clip winner must be kara, krus, or null for an invalid scene.")
            capture = cv2.VideoCapture(str(manifest.parent/item["file"]))
            fps = capture.get(cv2.CAP_PROP_FPS)
            if not capture.isOpened() or fps <= 0:
                raise ValueError(f"Cannot open clip {item['file']}")
            policy, previous, index, proposed = Policy(), None, 0, None
            try:
                while True:
                    ok, image = capture.read()
                    if not ok: break
                    timestamp = index/fps; index += 1
                    if (index-1) % max(1, round(fps/5)): continue
                    image = crop_frame(image, item.get("roi", [0, 0, 1, 1]))
                    coins = detector.predict(image)
                    previous, moving = motion_between(previous, image, coins)
                    policy.update(coins, moving, timestamp)
                    if policy.status == "proposed":
                        if proposed is None: proposed = timestamp
                        if timestamp-proposed >= 5: break
                    elif policy.status == "unavailable": break
            finally:
                capture.release()
            winner = policy.proposal["winner"] if policy.status == "proposed" and proposed is not None and timestamp-proposed >= 5 else None
            clip_results.append({"file": item["file"], "expected": item["winner"], "predicted": winner, "correct": winner == item["winner"], "rejected": winner is None})
    for values in counts.values():
        values["precision"] = values["tp"]/max(1, values["tp"]+values["fp"])
        values["recall"] = values["tp"]/max(1, values["tp"]+values["fn"])
    result = {"model": detector.digest, "split": args.split, "per_class": counts, "confusion": confusion, "static_frames": rounds, "rejection_rate": 1-rounds["accepted"]/max(1, rounds["frames"]), "accepted_winner_accuracy": rounds["correct"]/max(1, rounds["accepted"]), "mean_inference_seconds": sum(durations)/len(durations), "clips": clip_results}
    output = Path(args.output); output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2)); print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
