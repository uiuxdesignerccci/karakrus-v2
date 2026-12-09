"""Disposable synthetic fixture: checks the CPU toolchain, never coin accuracy."""
import json
from pathlib import Path
import subprocess
import tempfile

import cv2
import numpy as np

root = Path(tempfile.mkdtemp(prefix="coin-training-smoke-"))
data = root/"dataset"
(data/"images").mkdir(parents=True)
(data/"annotations").mkdir()
categories = [{"id": i+1, "name": name} for i, name in enumerate(["kara", "krus", "unreadable_coin"])]
for split, total in [("train", 4), ("val", 2), ("test", 2)]:
    images, annotations = [], []
    for i in range(total):
        name = f"{split}--{i}.jpg"
        image = np.full((640, 640, 3), 30, dtype=np.uint8)
        for k in range(3):
            x, y = 40+k*200, 200
            cv2.circle(image, (x+50,y+50),50,(150,150,150),-1)
            cv2.putText(image,str(k+1),(x+30,y+65),cv2.FONT_HERSHEY_SIMPLEX,1,(30,30,30),2)
            annotations.append({"id":len(annotations)+1,"image_id":i+1,"category_id":k+1,"bbox":[x,y,100,100],"area":10000,"iscrowd":0})
        cv2.imwrite(str(data/"images"/name),image)
        images.append({"id":i+1,"file_name":name,"width":640,"height":640})
    (data/"annotations"/f"{split}.json").write_text(json.dumps({"images":images,"annotations":annotations,"categories":categories}))
run = root/"run"
commands = [
    ["tools/train.py","--data",str(data),"--output",str(run),"--epochs","1","--max-batches","1"],
    ["tools/train.py","--data",str(data),"--output",str(run),"--epochs","2","--max-batches","1","--resume",str(run/"last.pth")],
    ["tools/export.py","--checkpoint",str(run/"best.pth"),"--output",str(root/"export")],
    ["tools/evaluate.py","--data",str(data),"--model",str(root/"export"),"--output",str(root/"evaluation.json")],
]
for command in commands:
    subprocess.run(["python",*command],check=True)
print("CPU train/resume/export/inference smoke check passed. Synthetic results are not a deployable coin model.")
