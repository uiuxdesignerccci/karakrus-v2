"""CPU-only YOLOX fine-tuning; intentionally avoids the upstream CUDA Trainer."""
import argparse
import json
import os
from pathlib import Path
import random
import time

import numpy as np
import torch
from torch.utils.data import DataLoader

from common import Coins, coin_model, load_weights, sha256


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", default="/data/dataset")
    p.add_argument("--output", default="/output/run1")
    p.add_argument("--weights", help="Optional compatible YOLOX-Nano checkpoint for transfer learning")
    p.add_argument("--resume", help="Resume a checkpoint produced by this trainer")
    p.add_argument("--epochs", type=int, default=50)
    p.add_argument("--batch-size", type=int, default=2)
    p.add_argument("--workers", type=int, default=0)
    p.add_argument("--threads", type=int, default=int(os.getenv("OMP_NUM_THREADS", "2")))
    p.add_argument("--lr", type=float, default=0.001)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--max-batches", type=int, help="Limit batches per epoch for a smoke test only")
    args = p.parse_args()
    if args.batch_size < 2 or args.epochs < 1 or args.threads < 1:
        p.error("Use batch size >= 2, epochs >= 1, threads >= 1.")
    if args.resume and args.weights:
        p.error("Choose --resume or --weights.")
    torch.set_num_threads(args.threads)
    random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)
    train = Coins(args.data, "train", augment=True)
    validation = Coins(args.data, "val")
    if len(train) < args.batch_size:
        p.error("Training split needs at least one full batch.")
    loader = DataLoader(train, batch_size=args.batch_size, shuffle=True, num_workers=args.workers, drop_last=True)
    val_loader = DataLoader(validation, batch_size=args.batch_size, num_workers=args.workers)
    model = coin_model()
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=5e-4)
    start, best = 0, float("inf")
    if args.weights:
        load_weights(model, args.weights)
    if args.resume:
        checkpoint = load_weights(model, args.resume)
        if checkpoint.get("trainer") != "coins-cpu-v1":
            raise ValueError("Resume requires a checkpoint from this CPU trainer.")
        optimizer.load_state_dict(checkpoint["optimizer"])
        start, best = checkpoint["epoch"]+1, checkpoint["best_loss"]
    output = Path(args.output); output.mkdir(parents=True, exist_ok=True)
    provenance = {"config": vars(args), "train_annotations": sha256(Path(args.data)/"annotations/train.json"), "val_annotations": sha256(Path(args.data)/"annotations/val.json"), "yolox_revision": Path("/opt/yolox-revision").read_text().strip(), "smoke_only": bool(args.max_batches)}
    (output/"run.json").write_text(json.dumps(provenance, indent=2))
    for epoch in range(start, args.epochs):
        started = time.monotonic()
        model.train()
        losses = []
        for index, (images, targets) in enumerate(loader):
            optimizer.zero_grad(set_to_none=True)
            loss = model(images.float(), targets.float())["total_loss"]
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss; inspect labels and learning rate.")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 10.)
            optimizer.step()
            losses.append(loss.item())
            if args.max_batches and index+1 >= args.max_batches:
                break
        # YOLOX returns losses only in train mode. Freeze batch-norm during validation.
        for module in model.modules():
            if isinstance(module, torch.nn.modules.batchnorm._BatchNorm):
                module.eval()
        validation_losses = []
        with torch.no_grad():
            for index, (images, targets) in enumerate(val_loader):
                value = model(images.float(), targets.float())["total_loss"].item()
                if not np.isfinite(value):
                    raise ValueError("Non-finite validation loss.")
                validation_losses.append(value)
                if args.max_batches and index+1 >= args.max_batches:
                    break
        score = float(np.mean(validation_losses))
        improved = score < best
        best = min(best, score)
        checkpoint = {"trainer": "coins-cpu-v1", "model": model.state_dict(), "optimizer": optimizer.state_dict(), "epoch": epoch, "best_loss": best, "provenance": provenance}
        torch.save(checkpoint, output/"last.pth")
        if improved:
            torch.save(checkpoint, output/"best.pth")
        print(json.dumps({"epoch": epoch+1, "train_loss": float(np.mean(losses)), "val_loss": score, "seconds": round(time.monotonic()-started, 1)}), flush=True)
    print(f"Saved checkpoints to {output}. Evaluate held-out rounds before deployment.")


if __name__ == "__main__":
    main()
