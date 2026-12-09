import argparse
import json
from pathlib import Path
import random
import re
import shutil

import cv2

from common import CLASSES
from coin_vision.model import crop_frame


def extract(args):
    roi = tuple(float(n) for n in args.roi.split(","))
    if len(roi) != 4 or not all(0 <= n <= 1 for n in roi) or min(roi[2:]) < .1 or roi[0]+roi[2] > 1 or roi[1]+roi[3] > 1 or args.every <= 0:
        raise ValueError("Use a normalized in-frame crop and a positive extraction interval.")
    output = Path(args.output); output.mkdir(parents=True, exist_ok=True)
    for path in args.videos:
        path = Path(path)
        name = re.sub(r"[^A-Za-z0-9_-]", "_", path.stem).replace("--", "_")
        if list(output.glob(f"{name}--*.jpg")):
            raise ValueError(f"Frames already exist for session {name}; use a new unique recording name.")
        capture = cv2.VideoCapture(str(path))
        fps = capture.get(cv2.CAP_PROP_FPS)
        if not capture.isOpened() or fps <= 0:
            raise ValueError(f"Cannot open recording: {path}")
        frame_number, written = 0, 0
        step = max(1, round(args.every*fps))
        try:
            while True:
                ok, image = capture.read()
                if not ok:
                    break
                if frame_number % step == 0:
                    image = crop_frame(image, roi)
                    if not cv2.imwrite(str(output/f"{name}--{frame_number:08d}.jpg"), image):
                        raise ValueError("Could not write extracted frame.")
                    written += 1
                frame_number += 1
        finally:
            capture.release()
        if not written:
            raise ValueError(f"No frames extracted from {path}")
        print(f"{name}: {written} frames")


def split(args):
    data = json.loads(Path(args.annotations).read_text())
    if sorted(c["name"] for c in data["categories"]) != sorted(CLASSES):
        raise ValueError(f"Create exactly these CVAT labels: {CLASSES}")
    root, output = Path(args.images).resolve(), Path(args.output)
    if output.exists() and any(output.iterdir()):
        raise ValueError("Dataset output must be empty; use a new directory to preserve existing splits.")
    groups = {}
    image_ids = set()
    for image in data["images"]:
        name = Path(image["file_name"]).name
        if "--" not in name or image["id"] in image_ids:
            raise ValueError("Expected unique image IDs and recording--frame filenames from extract.")
        image_ids.add(image["id"])
        source = root/name
        if not source.is_file():
            raise ValueError(f"Missing image {source}")
        image["file_name"] = name
        groups.setdefault(name.split("--")[0], []).append(image)
    sessions = sorted(groups)
    if len(sessions) < 3:
        raise ValueError("Record at least three independent sessions; ten or more is preferable.")
    random.Random(args.seed).shuffle(sessions)
    n = max(1, round(len(sessions)*.15))
    assignment = {"val": sessions[:n], "test": sessions[n:2*n], "train": sessions[2*n:]}
    (output/"annotations").mkdir(parents=True)
    (output/"images").mkdir()
    for name, selected in assignment.items():
        images = [image for session in selected for image in groups[session]]
        ids = {image["id"] for image in images}
        subset = {"images": images, "categories": data["categories"], "annotations": [a for a in data["annotations"] if a["image_id"] in ids]}
        (output/"annotations"/f"{name}.json").write_text(json.dumps(subset))
        for image in images:
            shutil.copyfile(root/image["file_name"], output/"images"/image["file_name"])
    (output/"splits.json").write_text(json.dumps({"seed": args.seed, "sessions": assignment}, indent=2))
    print(json.dumps({name: len(sessions) for name, sessions in assignment.items()}))


def main():
    p = argparse.ArgumentParser(description="Extract recording frames or split labeled COCO data by recording session.")
    sub = p.add_subparsers(dest="action", required=True)
    e = sub.add_parser("extract")
    e.add_argument("videos", nargs="+")
    e.add_argument("--output", default="/data/frames")
    e.add_argument("--every", type=float, default=1.)
    e.add_argument("--roi", default="0,0,1,1")
    e.set_defaults(run=extract)
    s = sub.add_parser("split")
    s.add_argument("--annotations", required=True)
    s.add_argument("--images", default="/data/frames")
    s.add_argument("--output", default="/data/dataset")
    s.add_argument("--seed", type=int, default=42)
    s.set_defaults(run=split)
    args = p.parse_args(); args.run(args)


if __name__ == "__main__":
    main()
