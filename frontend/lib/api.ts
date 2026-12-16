// Client for the chat history API (app/api/threads). The model itself runs in the browser (model-client.ts).
const BASE = "/api";

export type Thread = {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
};

export type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: number;
};

export type GenerationSettings = {
  chars: number;
  temperature: number;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json() as Promise<T>;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
  } catch {}
  return res.status >= 500 ? "Chat history isn't available right now." : `Request failed (${res.status})`;
}

export const api = {
  listThreads: () => request<Thread[]>("/threads"),
  createThread: () => request<Thread>("/threads", { method: "POST", body: "{}" }),
  renameThread: (id: string, title: string) =>
    request<Thread>(`/threads/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  deleteThread: (id: string) => request<unknown>(`/threads/${id}`, { method: "DELETE" }),
  listMessages: (id: string) => request<StoredMessage[]>(`/threads/${id}/messages`),
  addMessage: (id: string, role: StoredMessage["role"], content: string) =>
    request<StoredMessage>(`/threads/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ role, content }),
    }),
};
