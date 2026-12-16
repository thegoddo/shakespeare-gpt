"""Train the from-scratch GPT on Tiny Shakespeare and sample text from it.

    uv run python main.py                 # default: 3000 steps
    uv run python main.py --steps 500     # quick smoke run
"""
import argparse
import os
import time
import urllib.request

import torch
import torch.nn.functional as F

from data.vocab import Solution as Vocab
from model.gpt import GPT

DATA_URL = "https://raw.githubusercontent.com/karpathy/char-rnn/master/data/tinyshakespeare/input.txt"
DATA_PATH = os.path.join(os.path.dirname(__file__), "data", "input.txt")
CKPT_PATH = os.path.join(os.path.dirname(__file__), "checkpoints", "gpt.pt")


def load_text() -> str:
    if not os.path.exists(DATA_PATH):
        print(f"Downloading Tiny Shakespeare to {DATA_PATH} ...")
        urllib.request.urlretrieve(DATA_URL, DATA_PATH)
    with open(DATA_PATH, encoding="utf-8") as f:
        return f.read()


def get_batch(data: torch.Tensor, context_length: int, batch_size: int, device: str):
    # Same idea as data/loader.py, but with fresh random offsets every call
    ix = torch.randint(len(data) - context_length, (batch_size,))
    x = torch.stack([data[i:i + context_length] for i in ix])
    y = torch.stack([data[i + 1:i + 1 + context_length] for i in ix])
    return x.to(device), y.to(device)


def loss_fn(logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
    B, T, C = logits.shape
    return F.cross_entropy(logits.view(B * T, C), targets.view(B * T))


@torch.no_grad()
def estimate_loss(model, splits, args, device, iters=50):
    model.eval()
    out = {}
    for name, data in splits.items():
        losses = [loss_fn(model(x), y).item()
                  for x, y in (get_batch(data, args.context_length, args.batch_size, device) for _ in range(iters))]
        out[name] = sum(losses) / len(losses)
    model.train()
    return out


@torch.no_grad()
def generate(model, context: torch.Tensor, new_tokens: int, context_length: int) -> torch.Tensor:
    model.eval()
    for _ in range(new_tokens):
        logits = model(context[:, -context_length:])[:, -1, :]
        next_token = torch.multinomial(F.softmax(logits, dim=-1), 1)
        context = torch.cat((context, next_token), dim=1)
    model.train()
    return context


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--steps", type=int, default=3000)
    p.add_argument("--batch-size", type=int, default=32)
    p.add_argument("--context-length", type=int, default=64)
    p.add_argument("--model-dim", type=int, default=128)
    p.add_argument("--num-blocks", type=int, default=4)
    p.add_argument("--num-heads", type=int, default=4)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--eval-every", type=int, default=250)
    p.add_argument("--sample-chars", type=int, default=500)
    args = p.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(1337)

    text = load_text()
    vocab = Vocab()
    stoi, itos = vocab.build_vocab(text)
    data = torch.tensor(vocab.encode(text, stoi), dtype=torch.long)
    split = int(0.9 * len(data))
    splits = {"train": data[:split], "val": data[split:]}

    model = GPT(len(stoi), args.context_length, args.model_dim, args.num_blocks, args.num_heads).to(device)
    print(f"device={device}  vocab={len(stoi)}  params={sum(p.numel() for p in model.parameters()) / 1e6:.2f}M")

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr)
    start = time.time()
    for step in range(args.steps + 1):
        if step % args.eval_every == 0 or step == args.steps:
            losses = estimate_loss(model, splits, args, device)
            print(f"step {step:5d}  train {losses['train']:.4f}  val {losses['val']:.4f}  ({time.time() - start:.0f}s)")
        if step == args.steps:
            break
        x, y = get_batch(splits["train"], args.context_length, args.batch_size, device)
        loss = loss_fn(model(x), y)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        optimizer.step()

    os.makedirs(os.path.dirname(CKPT_PATH), exist_ok=True)
    torch.save({
        "model": model.state_dict(),
        "config": {"vocab_size": len(stoi), "context_length": args.context_length, "model_dim": args.model_dim,
                   "num_blocks": args.num_blocks, "num_heads": args.num_heads},
        "stoi": stoi,
        "itos": itos,
    }, CKPT_PATH)
    print(f"Saved model to {CKPT_PATH}")

    prompt = torch.tensor([vocab.encode("\n", stoi)], dtype=torch.long, device=device)
    out = generate(model, prompt, args.sample_chars, args.context_length)
    print("\n--- sample ---")
    print(vocab.decode(out[0].tolist(), itos))


if __name__ == "__main__":
    main()
