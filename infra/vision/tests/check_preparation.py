"""Exercise the documented extraction and recording-level split workflow."""
import json
from pathlib import Path
import subprocess
import tempfile

import cv2
import numpy as np

with tempfile.TemporaryDirectory(prefix="coin-preparation-check-") as folder:
    root = Path(folder)
    recording = root/"session01.avi"
    writer = cv2.VideoWriter(str(recording),cv2.VideoWriter_fourcc(*"MJPG"),10,(80,60))
    assert writer.isOpened()
    for i in range(20): writer.write(np.full((60,80,3),i*10,np.uint8))
    writer.release()
    frames = root/"frames"
    subprocess.run(["python","tools/prepare.py","extract",str(recording),"--output",str(frames),"--roi","0.25,0.25,0.5,0.5"],check=True)
    extracted = list(frames.glob("*.jpg"))
    assert len(extracted) == 2
    assert cv2.imread(str(extracted[0])).shape[:2] == (30,40)
    images = []
    for i in range(10):
        name = f"recording{i:02d}--00000000.jpg"
        cv2.imwrite(str(frames/name),np.full((30,40,3),50,np.uint8))
        images.append({"id":i+1,"file_name":name,"width":40,"height":30})
    labels = root/"labels.json"
    labels.write_text(json.dumps({"images":images,"annotations":[],"categories":[{"id":i+1,"name":name} for i,name in enumerate(["kara","krus","unreadable_coin"])]}))
    dataset = root/"dataset"
    command = ["python","tools/prepare.py","split","--annotations",str(labels),"--images",str(frames),"--output",str(dataset)]
    subprocess.run(command,check=True)
    split = json.loads((dataset/"splits.json").read_text())["sessions"]
    assert set(split["train"]).isdisjoint(split["val"])
    assert set(split["train"]).isdisjoint(split["test"])
    assert set(split["val"]).isdisjoint(split["test"])
    assert sum(len(values) for values in split.values()) == 10
    assert len(list((dataset/"images").glob("*.jpg"))) == 10
    assert subprocess.run(command,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode != 0
print("Frame extraction, crop dimensions, session isolation and overwrite protection passed.")
