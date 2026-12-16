"""Generate text from a model saved by main.py.

    uv run python sample.py
    uv run python sample.py --prompt "ROMEO:" --chars 1000
"""
import argparse
import os

import torch

from main import CKPT_PATH, generate
from model.gpt import GPT


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--prompt", default="\n")
    p.add_argument("--chars", type=int, default=500)
    p.add_argument("--checkpoint", default=CKPT_PATH)
    args = p.parse_args()

    if not os.path.exists(args.checkpoint):
        raise SystemExit(f"No checkpoint at {args.checkpoint}; run main.py first.")

    ckpt = torch.load(args.checkpoint, map_location="cpu")
    stoi, itos = ckpt["stoi"], ckpt["itos"]
    model = GPT(**ckpt["config"])
    model.load_state_dict(ckpt["model"])

    unknown = set(args.prompt) - set(stoi)
    if unknown:
        raise SystemExit(f"Prompt has characters the model never saw: {sorted(unknown)}")

    context = torch.tensor([[stoi[c] for c in args.prompt]], dtype=torch.long)
    out = generate(model, context, args.chars, ckpt["config"]["context_length"])
    print("".join(itos[i] for i in out[0].tolist()))


if __name__ == "__main__":
    main()
