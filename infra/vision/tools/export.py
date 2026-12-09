import argparse
import json
from pathlib import Path
import platform

import numpy as np
import onnx
import onnxruntime as ort
import torch

from common import CLASSES, coin_model, load_weights, sha256


def main():
    p = argparse.ArgumentParser(description="Export a custom coin checkpoint to decoded ONNX and verify numerical agreement.")
    p.add_argument("--checkpoint", required=True)
    p.add_argument("--output", default="/output/export")
    args = p.parse_args()
    torch.set_num_threads(2)
    model = coin_model()
    checkpoint = load_weights(model, args.checkpoint)
    if checkpoint.get("trainer") != "coins-cpu-v1":
        raise ValueError("Export a custom three-class checkpoint from tools/train.py.")
    model.eval(); model.head.decode_in_inference = True
    output = Path(args.output); output.mkdir(parents=True, exist_ok=True)
    sample = torch.rand(1, 3, 640, 640)*255
    path = output/"coins.onnx"
    with torch.no_grad():
        expected = model(sample).numpy()
        torch.onnx.export(model, sample, str(path), input_names=["images"], output_names=["predictions"], opset_version=17, do_constant_folding=True)
    onnx.checker.check_model(onnx.load(str(path)))
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    actual = session.run(None, {"images": sample.numpy()})[0]
    np.testing.assert_allclose(actual, expected, rtol=1e-3, atol=1e-3)
    manifest = {"classes": CLASSES, "input_size": 640, "preprocessing": "yolox-bgr-114-fp32", "decoded": True, "sha256": sha256(path), "checkpoint_sha256": sha256(args.checkpoint), "architecture": "yolox-nano", "provenance": checkpoint.get("provenance"), "export_platform": platform.machine()}
    (output/"manifest.json").write_text(json.dumps(manifest, indent=2))
    print(f"Verified ONNX agreement. Exported model and manifest to {output}.")


if __name__ == "__main__":
    main()
