"use client";

import { useState } from "react";
import { useChatStore } from "@/components/chat-store";

export function HistoryPanel() {
  const { threads, activeThreadId, selectThread, newThread } = useChatStore();

  return (
    <div className="flex h-full flex-col bg-neutral-950 text-neutral-200">
      <div className="p-2">
        <button
          onClick={newThread}
          className="w-full rounded-md border border-neutral-700 px-3 py-1.5 text-left text-sm hover:bg-neutral-800"
        >
          + New chat
        </button>
      </div>
      <ul className="flex-1 overflow-y-auto px-2 pb-2">
        {threads.length === 0 && (
          <li className="px-2 py-4 text-sm text-neutral-500">No saved chats yet.</li>
        )}
        {threads.map((t) => (
          <ThreadRow
            key={t.id}
            id={t.id}
            title={t.title}
            updatedAt={t.updated_at}
            active={t.id === activeThreadId}
            onSelect={() => selectThread(t.id)}
          />
        ))}
      </ul>
    </div>
  );
}

function ThreadRow(props: {
  id: string;
  title: string;
  updatedAt: number;
  active: boolean;
  onSelect: () => void;
}) {
  const { renameThread, deleteThread } = useChatStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(props.title);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    setEditing(false);
    const title = draft.trim();
    if (title && title !== props.title) renameThread(props.id, title);
    else setDraft(props.title);
  };

  return (
    <li
      className={`group mb-0.5 flex items-center gap-1 rounded-md px-2 py-1.5 text-sm ${
        props.active ? "bg-neutral-800 text-white" : "hover:bg-neutral-900"
      }`}
      onMouseLeave={() => setConfirmDelete(false)}
    >
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setDraft(props.title);
              setEditing(false);
            }
          }}
          className="min-w-0 flex-1 rounded bg-neutral-900 px-1 outline-none ring-1 ring-neutral-600"
        />
      ) : (
        <button
          onClick={props.onSelect}
          onDoubleClick={() => setEditing(true)}
          title={`${props.title}\n${new Date(props.updatedAt * 1000).toLocaleString()}\nDouble-click to rename`}
          className="min-w-0 flex-1 truncate text-left"
        >
          {props.title}
        </button>
      )}
      {!editing && (
        <span className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            onClick={() => setEditing(true)}
            className="rounded px-1 text-xs text-neutral-400 hover:text-white"
          >
            Rename
          </button>
          <button
            onClick={() => (confirmDelete ? deleteThread(props.id) : setConfirmDelete(true))}
            className={`rounded px-1 text-xs ${confirmDelete ? "text-red-400" : "text-neutral-400 hover:text-white"}`}
          >
            {confirmDelete ? "Confirm" : "Delete"}
          </button>
        </span>
      )}
    </li>
  );
}
