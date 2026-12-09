import hashlib
import json
import random
from pathlib import Path

import cv2
import numpy as np
import torch
from torch.utils.data import Dataset

CLASSES = ["kara", "krus", "unreadable_coin"]


def load_dataset(root, split):
    root = Path(root)
    data = json.loads((root / "annotations" / f"{split}.json").read_text())
    mapping = {c["id"]: CLASSES.index(c["name"]) for c in data["categories"]}
    if sorted(c["name"] for c in data["categories"]) != sorted(CLASSES):
        raise ValueError(f"Categories must be exactly {CLASSES}")
    groups = {image["id"]: [] for image in data["images"]}
    for a in data["annotations"]:
        if a["image_id"] not in groups or a["category_id"] not in mapping:
            raise ValueError("Annotation references an unknown image/category.")
        if a.get("iscrowd", 0):
            raise ValueError("Coin annotations must not use iscrowd.")
        x, y, w, h = a["bbox"]
        if min(x, y) < 0 or min(w, h) <= 0:
            raise ValueError("Invalid bounding box.")
        groups[a["image_id"]].append([x, y, x+w, y+h, mapping[a["category_id"]]])
    if not data["images"]:
        raise ValueError(f"The {split} split is empty.")
    return root, data, groups


def coin_model():
    from yolox.exp import get_exp
    exp = get_exp(None, "yolox-nano")
    exp.num_classes = 3
    exp.input_size = exp.test_size = (640, 640)
    return exp.get_model().cpu()


def load_weights(model, path):
    checkpoint = torch.load(path, map_location="cpu", weights_only=True)
    source = checkpoint.get("model", checkpoint)
    target = model.state_dict()
    compatible = {k: v for k, v in source.items() if k in target and v.shape == target[k].shape}
    if not compatible:
        raise ValueError("No compatible weights in checkpoint.")
    model.load_state_dict(compatible, strict=False)
    return checkpoint


class Coins(Dataset):
    def __init__(self, root, split, augment=False):
        self.root, self.data, self.groups = load_dataset(root, split)
        self.augment = augment

    def __len__(self):
        return len(self.data["images"])

    def __getitem__(self, index):
        from yolox.data.data_augment import TrainTransform
        info = self.data["images"][index]
        path = (self.root / "images" / info["file_name"]).resolve()
        if not path.is_relative_to((self.root / "images").resolve()):
            raise ValueError("Image path escapes dataset directory.")
        image = cv2.imread(str(path))
        if image is None or image.shape[:2] != (info["height"], info["width"]):
            raise ValueError(f"Unreadable image or incorrect dimensions: {path}")
        targets = np.asarray(self.groups[info["id"]], dtype=np.float32).reshape(-1, 5)
        h, w = image.shape[:2]
        if len(targets) and (np.any(targets[:, 2] > w) or np.any(targets[:, 3] > h)):
            raise ValueError("Annotation extends outside its image.")
        if len(targets) > 50:
            raise ValueError("More than 50 coins in an image; check annotations.")
        if self.augment:
            # Quarter turns preserve boxes and coin details without mirrored text.
            turns = random.randrange(4)
            for _ in range(turns):
                image = cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE)
                if len(targets):
                    old = targets.copy()
                    targets[:, 0] = h-old[:, 3]
                    targets[:, 1] = old[:, 0]
                    targets[:, 2] = h-old[:, 1]
                    targets[:, 3] = old[:, 2]
                h, w = w, h
        transform = TrainTransform(max_labels=50, flip_prob=0.0, hsv_prob=0.5 if self.augment else 0.0)
        image, targets = transform(image, targets, (640, 640))
        return torch.from_numpy(image), torch.from_numpy(targets)


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()
