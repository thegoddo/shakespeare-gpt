"""HTTP server for the Shakespeare GPT, used by the Next.js frontend.

    uv run uvicorn server:app --port 8000

Chat history is stored in SQLite (chat_history.db next to this file).

GET    /info                       model config and vocabulary
POST   /generate                   {"prompt", "chars", "temperature"} -> streamed text, not saved
GET    /threads                    all chats, newest first
POST   /threads                    {"title"?} -> new chat
PATCH  /threads/{id}               {"title"} -> rename
DELETE /threads/{id}               delete a chat and its messages
GET    /threads/{id}/messages      messages of a chat, oldest first
POST   /threads/{id}/chat          {"prompt", "chars", "temperature"} -> streamed reply;
                                   the user message and the reply are saved
"""
import os
import sqlite3
import time
import uuid
from contextlib import closing
from typing import Iterator, Optional

import torch
import torch.nn.functional as F
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from main import CKPT_PATH
from model.gpt import GPT

CHECKPOINT = os.environ.get("GPT_CHECKPOINT", CKPT_PATH)
DB_PATH = os.environ.get(
    "CHAT_DB", os.path.join(os.path.dirname(os.path.abspath(__file__)), "chat_history.db")
)

# ---------------------------------------------------------------- model

ckpt = torch.load(CHECKPOINT, map_location="cpu")
stoi: dict[str, int] = ckpt["stoi"]
itos: dict[int, str] = ckpt["itos"]
config: dict = ckpt["config"]
model = GPT(**config)
model.load_state_dict(ckpt["model"])
model.eval()


def check_prompt(prompt: str) -> None:
    unknown = sorted(set(prompt) - set(stoi))
    if unknown:
        raise HTTPException(400, f"The model never saw these characters: {unknown}")


def stream_chars(prompt: str, chars: int, temperature: float) -> Iterator[str]:
    context = torch.tensor([[stoi[c] for c in prompt]], dtype=torch.long)
    context_length = config["context_length"]
    with torch.no_grad():
        for _ in range(chars):
            logits = model(context[:, -context_length:])[:, -1, :] / temperature
            next_token = torch.multinomial(F.softmax(logits, dim=-1), 1)
            context = torch.cat((context, next_token), dim=1)
            yield itos[next_token.item()]


# ---------------------------------------------------------------- database

def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


with closing(db()) as conn, conn:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS threads (
            id         TEXT PRIMARY KEY,
            title      TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id         TEXT PRIMARY KEY,
            thread_id  TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
            role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
            content    TEXT NOT NULL,
            created_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, created_at);
        """
    )


def get_thread(conn: sqlite3.Connection, thread_id: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM threads WHERE id = ?", (thread_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Chat not found")
    return row


def add_message(conn: sqlite3.Connection, thread_id: str, role: str, content: str) -> None:
    now = time.time()
    conn.execute(
        "INSERT INTO messages (id, thread_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)",
        (uuid.uuid4().hex, thread_id, role, content, now),
    )
    conn.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))


# ---------------------------------------------------------------- API

app = FastAPI(title="Shakespeare GPT")


class GenerateRequest(BaseModel):
    prompt: str = "\n"
    chars: int = Field(500, ge=1, le=5000)
    temperature: float = Field(1.0, gt=0, le=2.0)


class ThreadCreate(BaseModel):
    title: Optional[str] = None


class ThreadRename(BaseModel):
    title: str = Field(min_length=1, max_length=200)


@app.get("/info")
def info():
    return {
        "checkpoint": os.path.abspath(CHECKPOINT),
        "database": DB_PATH,
        "config": config,
        "parameters": sum(p.numel() for p in model.parameters()),
        "vocab": "".join(itos[i] for i in sorted(itos)),
    }


@app.post("/generate")
def generate(req: GenerateRequest):
    prompt = req.prompt or "\n"
    check_prompt(prompt)
    return StreamingResponse(
        stream_chars(prompt, req.chars, req.temperature),
        media_type="text/plain; charset=utf-8",
    )


@app.get("/threads")
def list_threads():
    with closing(db()) as conn:
        rows = conn.execute("SELECT * FROM threads ORDER BY updated_at DESC").fetchall()
    return [dict(r) for r in rows]


@app.post("/threads")
def create_thread(req: ThreadCreate):
    now = time.time()
    thread = {"id": uuid.uuid4().hex, "title": req.title or "New chat",
              "created_at": now, "updated_at": now}
    with closing(db()) as conn, conn:
        conn.execute(
            "INSERT INTO threads (id, title, created_at, updated_at) VALUES (:id, :title, :created_at, :updated_at)",
            thread,
        )
    return thread


@app.patch("/threads/{thread_id}")
def rename_thread(thread_id: str, req: ThreadRename):
    with closing(db()) as conn, conn:
        get_thread(conn, thread_id)
        conn.execute("UPDATE threads SET title = ? WHERE id = ?", (req.title, thread_id))
        return dict(get_thread(conn, thread_id))


@app.delete("/threads/{thread_id}")
def delete_thread(thread_id: str):
    with closing(db()) as conn, conn:
        get_thread(conn, thread_id)
        conn.execute("DELETE FROM threads WHERE id = ?", (thread_id,))
    return {"deleted": thread_id}


@app.get("/threads/{thread_id}/messages")
def list_messages(thread_id: str):
    with closing(db()) as conn:
        get_thread(conn, thread_id)
        rows = conn.execute(
            "SELECT id, role, content, created_at FROM messages WHERE thread_id = ? ORDER BY created_at",
            (thread_id,),
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/threads/{thread_id}/chat")
def chat(thread_id: str, req: GenerateRequest):
    prompt = req.prompt or "\n"
    check_prompt(prompt)
    with closing(db()) as conn, conn:
        thread = get_thread(conn, thread_id)
        add_message(conn, thread_id, "user", prompt)
        if thread["title"] == "New chat":
            title = " ".join(prompt.split())[:40] or "New chat"
            conn.execute("UPDATE threads SET title = ? WHERE id = ?", (title, thread_id))

    def reply() -> Iterator[str]:
        parts: list[str] = []
        try:
            for ch in stream_chars(prompt, req.chars, req.temperature):
                parts.append(ch)
                yield ch
        finally:
            # Runs on completion and when the client stops the stream: keep what was generated.
            if parts:
                with closing(db()) as conn, conn:
                    add_message(conn, thread_id, "assistant", "".join(parts))

    return StreamingResponse(reply(), media_type="text/plain; charset=utf-8")
