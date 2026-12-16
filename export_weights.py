"""Export checkpoints/gpt.pt for the browser: run this after retraining the model.

    .venv\\Scripts\\python.exe export_weights.py

Writes frontend/public/model/gpt.bin (float32 weights, little-endian, concatenated)
and frontend/public/model/gpt.json (config, vocabulary, and each tensor's shape and offset).
The frontend runs the model in the browser from these files (frontend/lib/gpt.ts).

With --reference FILE it also writes the PyTorch logits for a few prompts as JSON,
which frontend/scripts/check-gpt.mts compares against the TypeScript port.
"""
import argparse
import json
import os

import numpy as np
import torch

from main import CKPT_PATH
from model.gpt import GPT

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "frontend", "public", "model")
REFERENCE_PROMPTS = ["ROMEO:", "\n", "First Citizen:\nBefore we proceed any further, hear me speak.\n\nAll:\nSpeak, speak."]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--checkpoint", default=CKPT_PATH)
    p.add_argument("--reference", help="also write PyTorch logits for test prompts to this JSON file")
    args = p.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu")
    config = ckpt["config"]
    itos = ckpt["itos"]
    vocab = [itos[i] for i in range(config["vocab_size"])]

    tensors = []
    offset = 0
    blobs = []
    for name, t in ckpt["model"].items():
        arr = t.detach().to(torch.float32).contiguous().numpy().astype("<f4")
        tensors.append({"name": name, "shape": list(arr.shape), "offset": offset})
        offset += arr.size
        blobs.append(arr.tobytes())

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "gpt.bin"), "wb") as f:
        for b in blobs:
            f.write(b)
    manifest = {"config": config, "vocab": vocab, "parameters": offset, "tensors": tensors}
    with open(os.path.join(OUT_DIR, "gpt.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print(f"Wrote {offset:,} parameters ({offset * 4 / 1e6:.1f} MB) to {OUT_DIR}")

    if args.reference:
        model = GPT(**config)
        model.load_state_dict(ckpt["model"])
        model.eval()
        stoi = ckpt["stoi"]
        cases = []
        with torch.no_grad():
            for prompt in REFERENCE_PROMPTS:
                tokens = [stoi[c] for c in prompt][-config["context_length"]:]
                logits = model(torch.tensor([tokens]))[0, -1]
                cases.append({"prompt": prompt, "logits": logits.tolist()})
        with open(args.reference, "w", encoding="utf-8") as f:
            json.dump(cases, f)
        print(f"Wrote reference logits for {len(cases)} prompts to {args.reference}")


if __name__ == "__main__":
    main()
