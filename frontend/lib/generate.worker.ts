// Runs the model off the main thread so the page stays responsive while it generates.
import { GPT, type GPTManifest } from "./gpt";
import type { WorkerRequest, WorkerResponse } from "./model-client";

const post = (msg: WorkerResponse) => self.postMessage(msg);

let gpt: GPT | null = null;
let activeRun: number | null = null;

// Yield to the event loop so a "stop" message can arrive between characters.
const channel = new MessageChannel();
const pending: (() => void)[] = [];
channel.port1.onmessage = () => pending.shift()?.();
const yieldToEvents = () =>
  new Promise<void>((resolve) => {
    pending.push(resolve);
    channel.port2.postMessage(null);
  });

async function load() {
  try {
    const [manifest, weights] = await Promise.all([
      fetch("/model/gpt.json").then((r) => {
        if (!r.ok) throw new Error(`Couldn't load model/gpt.json (${r.status})`);
        return r.json() as Promise<GPTManifest>;
      }),
      fetch("/model/gpt.bin").then((r) => {
        if (!r.ok) throw new Error(`Couldn't load model/gpt.bin (${r.status})`);
        return r.arrayBuffer();
      }),
    ]);
    gpt = new GPT(manifest, weights);
    post({ type: "ready", info: { config: gpt.config, parameters: gpt.parameters, vocab: gpt.vocab.join("") } });
  } catch (e) {
    post({ type: "error", message: (e as Error).message });
  }
}

async function generate(id: number, prompt: string, chars: number, temperature: number) {
  if (!gpt) {
    post({ type: "error", id, message: "The model hasn't finished loading." });
    return;
  }
  activeRun = id;
  try {
    let n = 0;
    for (const ch of gpt.generate(prompt, chars, temperature)) {
      post({ type: "text", id, text: ch });
      if (++n % 2 === 0) await yieldToEvents();
      if (activeRun !== id) return; // stopped
    }
    post({ type: "done", id });
  } catch (e) {
    post({ type: "error", id, message: (e as Error).message });
  } finally {
    if (activeRun === id) activeRun = null;
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (msg.type === "generate") generate(msg.id, msg.prompt, msg.chars, msg.temperature);
  if (msg.type === "stop" && activeRun === msg.id) activeRun = null;
};

load();
