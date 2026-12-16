"use client";

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type GenerationSettings, type Thread } from "@/lib/api";
import { generate, loadModel, type ModelInfo } from "@/lib/model-client";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
  status: "running" | "complete" | "cancelled";
};

type ChatStore = {
  threads: Thread[];
  activeThreadId: string | null;
  isRunning: boolean;
  error: string | null;
  info: ModelInfo | null;
  settings: GenerationSettings;
  setSettings: (s: GenerationSettings) => void;
  selectThread: (id: string) => void;
  newThread: () => void;
  renameThread: (id: string, title: string) => Promise<void>;
  deleteThread: (id: string) => Promise<void>;
  dismissError: () => void;
};

const ChatContext = createContext<ChatStore | null>(null);

export function useChatStore(): ChatStore {
  const store = useContext(ChatContext);
  if (!store) throw new Error("useChatStore must be used inside <ChatProvider>");
  return store;
}

export const DEFAULT_SETTINGS: GenerationSettings = { chars: 300, temperature: 0.8 };
const SETTINGS_KEY = "shakespeare-gpt-settings";

function loadSettings(): GenerationSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (saved && typeof saved.chars === "number" && typeof saved.temperature === "number") {
      return saved;
    }
  } catch {}
  return DEFAULT_SETTINGS;
}

const convertMessage = (m: ChatMessage): ThreadMessageLike => ({
  id: m.id,
  role: m.role,
  content: [{ type: "text", text: m.content }],
  createdAt: m.createdAt,
  status:
    m.role === "user"
      ? undefined
      : m.status === "running"
        ? { type: "running" }
        : m.status === "cancelled"
          ? { type: "incomplete", reason: "cancelled" }
          : { type: "complete", reason: "stop" },
});

export function ChatProvider({ children }: { children: ReactNode }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [settings, setSettingsState] = useState<GenerationSettings>(loadSettings);
  const abortRef = useRef<AbortController | null>(null);

  const setSettings = useCallback((s: GenerationSettings) => {
    setSettingsState(s);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  }, []);

  const refreshThreads = useCallback(async () => {
    try {
      setThreads(await api.listThreads());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const fail = (e: unknown) => setError((e as Error).message);
    api.listThreads().then(setThreads, fail);
    loadModel().then(setInfo, (e) => fail(new Error(`Couldn't load the model: ${(e as Error).message}`)));
  }, []);

  const stopRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const selectThread = useCallback(
    async (id: string) => {
      stopRun();
      setActiveThreadId(id);
      setMessages([]);
      setError(null);
      try {
        const stored = await api.listMessages(id);
        setMessages(
          stored.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: new Date(m.created_at * 1000),
            status: "complete",
          })),
        );
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [stopRun],
  );

  const newThread = useCallback(() => {
    // The chat is created in the database when its first message is sent.
    stopRun();
    setActiveThreadId(null);
    setMessages([]);
    setError(null);
  }, [stopRun]);

  const renameThread = useCallback(
    async (id: string, title: string) => {
      try {
        await api.renameThread(id, title);
        await refreshThreads();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [refreshThreads],
  );

  const deleteThread = useCallback(
    async (id: string) => {
      try {
        await api.deleteThread(id);
        if (id === activeThreadId) newThread();
        await refreshThreads();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [activeThreadId, newThread, refreshThreads],
  );

  const onNew = useCallback(
    async (message: AppendMessage) => {
      const prompt = message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("");
      if (!prompt) return;

      if (info) {
        const unknown = [...new Set(prompt)].filter((c) => !info.vocab.includes(c));
        if (unknown.length) {
          setError(`The model never saw these characters: ${unknown.map((c) => JSON.stringify(c)).join(", ")}`);
          return;
        }
      }
      setError(null);

      const controller = new AbortController();
      abortRef.current = controller;
      setIsRunning(true);

      const userId = `local-user-${Date.now()}`;
      const replyId = `local-reply-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", content: prompt, createdAt: new Date(), status: "complete" },
        { id: replyId, role: "assistant", content: "", createdAt: new Date(), status: "running" },
      ]);
      const updateReply = (patch: Partial<ChatMessage>) =>
        setMessages((prev) => prev.map((m) => (m.id === replyId ? { ...m, ...patch } : m)));

      // 1. Save the prompt (creating the chat on its first message) while the reply is generated,
      //    so a slow or waking database doesn't delay the reply.
      const savePrompt = (async () => {
        let threadId = activeThreadId;
        if (!threadId) {
          threadId = (await api.createThread()).id;
          setActiveThreadId(threadId);
          refreshThreads();
        }
        await api.addMessage(threadId, "user", prompt);
        return threadId;
      })();
      savePrompt.catch(() => {}); // handled below, after generating

      // 2. Generate in the browser, then save the reply. A stopped reply keeps what was written so far.
      let reply = "";
      try {
        reply = await generate(prompt, settings, (text) => {
          reply = text;
          updateReply({ content: text });
        }, controller.signal);
        updateReply({ status: "complete" });
      } catch (e) {
        if (controller.signal.aborted) {
          updateReply({ status: "cancelled" });
        } else {
          setMessages((prev) => prev.filter((m) => m.id !== replyId));
          setError((e as Error).message);
          reply = "";
        }
      }
      try {
        const threadId = await savePrompt;
        if (reply) await api.addMessage(threadId, "assistant", reply);
      } catch (e) {
        setError(`This exchange wasn't saved to history: ${(e as Error).message}`);
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsRunning(false);
        refreshThreads();
      }
    },
    [activeThreadId, info, settings, refreshThreads],
  );

  const runtime = useExternalStoreRuntime<ChatMessage>({
    messages,
    isRunning,
    convertMessage,
    onNew,
    onCancel: async () => stopRun(),
  });

  const store: ChatStore = {
    threads,
    activeThreadId,
    isRunning,
    error,
    info,
    settings,
    setSettings,
    selectThread,
    newThread,
    renameThread,
    deleteThread,
    dismissError: () => setError(null),
  };

  return (
    <ChatContext.Provider value={store}>
      <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>
    </ChatContext.Provider>
  );
}
