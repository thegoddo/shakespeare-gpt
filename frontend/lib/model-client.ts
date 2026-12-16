// Main-thread side of the model worker (generate.worker.ts).
import type { GenerationSettings } from "./api";

export type ModelInfo = {
  config: Record<string, number>;
  parameters: number;
  vocab: string;
};

export type WorkerRequest =
  | { type: "generate"; id: number; prompt: string; chars: number; temperature: number }
  | { type: "stop"; id: number };

export type WorkerResponse =
  | { type: "ready"; info: ModelInfo }
  | { type: "text"; id: number; text: string }
  | { type: "done"; id: number }
  | { type: "error"; id?: number; message: string };

let worker: Worker | null = null;
let ready: Promise<ModelInfo> | null = null;
let nextId = 1;
const runs = new Map<number, (msg: WorkerResponse) => void>();

function start(): Promise<ModelInfo> {
  if (ready) return ready;
  ready = new Promise<ModelInfo>((resolve, reject) => {
    worker = new Worker(new URL("./generate.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "ready") resolve(msg.info);
      else if (msg.type === "error" && msg.id === undefined) reject(new Error(msg.message));
      else if ("id" in msg && msg.id !== undefined) runs.get(msg.id)?.(msg);
    };
    worker.onerror = (e) => reject(new Error(e.message || "The model worker failed to start."));
  });
  ready.catch(() => {
    // Allow a retry on the next call.
    worker?.terminate();
    worker = null;
    ready = null;
  });
  return ready;
}

/** Loads the model (once) and returns its details. */
export const loadModel = start;

/** Streams a reply, calling onText with everything generated so far. Resolves with the full text. */
export async function generate(
  prompt: string,
  settings: GenerationSettings,
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<string> {
  await start();
  const id = nextId++;
  let text = "";
  return new Promise<string>((resolve, reject) => {
    const finish = () => {
      runs.delete(id);
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      worker?.postMessage({ type: "stop", id } satisfies WorkerRequest);
      finish();
      reject(new DOMException("Stopped", "AbortError"));
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort);
    runs.set(id, (msg) => {
      if (msg.type === "text") {
        text += msg.text;
        onText(text);
      } else if (msg.type === "done") {
        finish();
        resolve(text);
      } else if (msg.type === "error") {
        finish();
        reject(new Error(msg.message));
      }
    });
    worker!.postMessage({ type: "generate", id, prompt, ...settings } satisfies WorkerRequest);
  });
}
