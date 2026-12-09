# Train YOLOX on the actual 2019 ₱1 coins

This guide produces a three-class YOLOX-Nano model for the camera and landing area used by the game. The same CPU Docker workflow runs on macOS and Ubuntu. Docker images pin the Python base digest, dependency constraints, and verified upstream YOLOX revision. Complete the environment setup in [coin-detection.md](coin-detection.md) first.

## 1. Build the training image

From the repository root:

```sh
docker compose -f infra/vision/compose.yaml --profile training build trainer
```

Training uses a CPU-specific entry point in `tools/train.py`, not upstream `tools/train.py --devices 0`. The [upstream trainer](https://github.com/Megvii-BaseDetection/YOLOX/blob/main/yolox/core/trainer.py) assumes CUDA. Our trainer keeps the YOLOX model/loss, uses FP32, and disables CUDA prefetching, AMP, distributed execution, and GPU evaluation.

Start with eight GB of Docker RAM, two CPU threads, batch size two, and zero data-loader workers. These are starting allocations, not measured requirements for every dataset. The first epoch reports its duration; use that to estimate training time. Neither GPU access nor a paid service is required.

Check bind-mount permissions on Ubuntu: set `VISION_UID`/`VISION_GID` in `infra/vision/.env` to your host `id -u`/`id -g`. Do not run the trainer as root just to work around directory ownership.

## 2. Capture training footage

Use the **actual three 2019 ₱1 coins**, the final overhead camera, a fixed lens/focus, diffuse light, and a plain matte surface. Record video with OBS using the intended stream settings so training reflects compression seen by the detector.

Collect several independent sessions, preferably ten or more, varying:

- Coin rotation through a full turn, position, wear, and all eight face combinations.
- Normal lighting variations, mild glare and shadows, and hands entering/leaving the area.
- Tossing, spinning in place, bouncing, edge-standing, cropped coins, overlap, and extra coins.
- Empty tables and objects that could be confused with coins.

Both readable classes need balanced examples. Include genuinely different frames rather than thousands of almost identical images. About 1,000 diverse annotated frames is an initial target; evaluation determines whether more are needed.

Use unique recording names, such as `session01.mp4`. Keep recordings in `infra/vision/data/recordings/`. Set the room crop before labeling and keep it consistent throughout collection and deployment.

## 3. Extract spaced frames

The utility names images `session01--00000000.jpg`, preserving the recording identity for splitting. Extract every second by default:

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/prepare.py extract /data/recordings/session01.mp4 /data/recordings/session02.mp4 /data/recordings/session03.mp4 \
  --every 1 --output /data/frames --roi 0,0,1,1
```

Repeat with additional uniquely named recordings. To train on a room crop with Left=10%, Top=20%, Width=80%, Height=60%, use `--roi 0.1,0.2,0.8,0.6`. This crop is applied before annotation. In production the same crop is applied to the live source before inference.

Inspect extracted images and remove near duplicates from the labeling selection. Do not rename away the `session--frame` prefix. Re-extraction into an existing session prefix is rejected to avoid silently overwriting prior data.

## 4. Label locally with CVAT

[CVAT Community](https://github.com/cvat-ai/cvat) is open source and can be self-hosted with its own Docker Compose stack. Follow its [installation guide](https://docs.cvat.ai/docs/administration/basics/installation/) for your host; keep the annotation stack separate from the game deployment.

Create a CVAT object-detection task containing these exact labels:

| Label | Meaning |
| --- | --- |
| `kara` | Coin with a clearly readable José Rizal face |
| `krus` | Coin with a clearly readable Waling-waling/BSP face |
| `unreadable_coin` | A visible coin whose upward face cannot be determined: blurred, occluded, edge-standing, or cropped |

Draw a tight rectangle around every visible coin. Label partially hidden coins as unreadable when their face cannot be established. Do not guess labels from what you remember of the toss. If a coin is completely hidden, do not invent a visible object box. Include images with no coins as empty annotations; do not label hands or arbitrary objects as coins.

Export **COCO 1.0** annotations with bounding boxes. Save the JSON as `infra/vision/data/labels.json`, keeping image filenames matched to `infra/vision/data/frames/`. All three categories must exist in the COCO export. The utility maps category names to the fixed model class order; CVAT's numeric category IDs need not start at zero.

## 5. Split by recording session

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/prepare.py split --annotations /data/labels.json --images /data/frames --output /data/dataset
```

The output is:

```text
data/dataset/
  images/
  annotations/train.json
  annotations/val.json
  annotations/test.json
  splits.json
```

The seeded split assigns roughly 70%/15%/15% of recording sessions to training/validation/testing, with at least one validation and one test session. Three sessions is the minimum; ten or more gives a more useful split. Frame counts can differ from these percentages because sessions have different lengths.

Adjacent frames from a toss must never be split between training and testing. Keep `splits.json` with the experiment. Do not tune against the test split; use validation data for model/threshold choices. A populated output directory is rejected; use a new directory for a new split.

## 6. Train on CPU

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/train.py --data /data/dataset --output /output/run1 \
  --epochs 50 --batch-size 2 --workers 0 --threads 2
```

This works from random initialization. For transfer learning, optionally download the **official YOLOX-Nano** checkpoint from the [upstream releases](https://github.com/Megvii-BaseDetection/YOLOX/releases), record its checksum/source/license, save it under `data/`, and add `--weights /data/yolox_nano.pth`. The loader reuses shape-compatible weights and initializes the new three-class head. A generic pretrained model cannot identify your coin faces before fine-tuning.

Training includes quarter-turn rotation and brightness/color augmentation; image mirroring is disabled to preserve coin lettering. Collect other physical rotations in your footage. Validation loss is measured with batch-normalization statistics frozen. The trainer selects the lowest-validation-loss checkpoint; held-out detection and round evaluation are still required.

Outputs:

- `last.pth`: latest model, optimizer state, epoch, and best validation loss.
- `best.pth`: checkpoint with the lowest validation loss.
- `run.json`: training options, annotation hashes, upstream revision, and smoke-test marker.

Resume an interrupted run, increasing the total epoch count if needed:

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/train.py --data /data/dataset --output /output/run1 \
  --resume /output/run1/last.pth --epochs 100 --batch-size 2 --workers 0 --threads 2
```

Use only trusted checkpoints. `--resume` accepts this trainer's checkpoints; `--weights` is for initial transfer learning. `--max-batches 1` exists only for toolchain smoke checks and must not be used to produce a production model.

If the process runs out of memory, reduce CPU threads/workers and increase Docker RAM. Batch size must remain at least two. Run inference and training on separate CPU capacity during actual games; training can starve the live detector.

## 7. Export and verify ONNX

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/export.py --checkpoint /output/run1/best.pth --output /output/export
```

The exporter checks ONNX validity and compares decoded outputs against PyTorch using numerical tolerances. It produces:

- `coins.onnx`: fixed `[1,3,640,640]` FP32 input and decoded YOLOX predictions.
- `manifest.json`: class order, input size, BGR/114 preprocessing, SHA-256, checkpoint checksum, upstream provenance, and export architecture.

The runtime uses BGR pixels in the 0–255 range, aspect-preserving top-left resizing, 114 padding, and class-agnostic NMS. Do not substitute RGB/0–1 preprocessing, another input size, or an undecoded model without updating the exporter and runtime together.

## 8. Evaluate images and complete tosses

First inspect validation performance and adjust the collection/training process using validation data:

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/evaluate.py --model /output/export --data /data/dataset --split val --output /output/validation.json
```

When the approach is fixed, run the held-out test split:

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/evaluate.py --model /output/export --data /data/dataset --split test --output /output/test.json
```

The report includes per-class precision/recall at IoU 0.5, a confusion matrix, static readable-frame winner accuracy, unsafe acceptances on invalid scenes, rejection rate, and mean inference time. Detection precision uses predictions retained at score 0.25; winner acceptance uses the stricter 0.90 threshold and three-coin checks. A confidence of 0.90 is a model score, not a proven 90% correctness probability.

Static images cannot establish the toss/readiness and motion rules. Collect separate test clips that start **before movement** and continue at least ten seconds after the coins settle. Put them under `data/test-clips/` and create `data/test-clips/clips.json`:

```json
[
  { "file": "two-kara.mp4", "winner": "kara", "roi": [0, 0, 1, 1] },
  { "file": "two-krus.mp4", "winner": "krus", "roi": [0, 0, 1, 1] },
  { "file": "overlap.mp4", "winner": null, "roi": [0, 0, 1, 1] }
]
```

Use `null` for scenes that must not auto-settle. Paths are relative to the manifest. Omit `roi` for a full-frame crop or already-cropped recordings.

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer \
  python tools/evaluate.py --model /output/export --data /data/dataset --split test \
  --clips /data/test-clips/clips.json --output /output/test-with-clips.json
```

Clip evaluation samples about five frames per second, requires post-readiness motion and stable coin faces, and checks that the proposal survives five seconds. It does not reproduce network outages, camera replay, or server scheduling. Test those against the live stack too.

Review wrong winners, rejected valid tosses, and accepted invalid scenes separately. Add difficult examples to a **new training session**, preserve the held-out test set, retrain, and compare reports. Do not claim accuracy from the training loss or synthetic tests. No accuracy target has been established for your physical setup.

## 9. Install and trial

Follow the model installation commands in [coin-detection.md](coin-detection.md#7-evidence-api-and-upgrades). Retain a copy of the deployed model pair, training configuration, dataset split, evaluation reports, and their checksums.

Begin in staff-confirmation mode. Check every detected face against the real camera image across all eight outcomes and difficult conditions. Only enable automatic mode after reviewing held-out results and live trials. Revalidate after moving the camera, changing the crop/lighting, changing capture settings, or replacing the coins.

## 10. Toolchain smoke check

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer python tests/smoke_training.py
```

This creates disposable synthetic images inside the container, trains one batch, resumes, exports ONNX, checks numerical agreement, and runs image evaluation. It verifies CPU compatibility. It does not recognize Philippine coins, demonstrate production accuracy, or install a model into `models/`.

The frame-preparation check can also be run independently:

```sh
docker compose -f infra/vision/compose.yaml --profile training run --rm trainer python tests/check_preparation.py
```

It verifies crop dimensions, extraction spacing, session separation, and protection against overwriting an existing dataset.
