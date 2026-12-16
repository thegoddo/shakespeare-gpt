// Checks the TypeScript model (lib/gpt.ts) against PyTorch, and measures its speed.
//
//   ..\.venv\Scripts\python.exe ..\export_weights.py --reference reference.json
//   node scripts/check-gpt.mts reference.json
import { readFileSync } from "node:fs";
import { GPT, type GPTManifest } from "../lib/gpt.ts";

const referencePath = process.argv[2];
if (!referencePath) {
  console.error("Usage: node scripts/check-gpt.mts <reference.json>");
  process.exit(2);
}

const manifest: GPTManifest = JSON.parse(readFileSync("public/model/gpt.json", "utf-8"));
const bin = readFileSync("public/model/gpt.bin");
const gpt = new GPT(manifest, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));

const cases: { prompt: string; logits: number[] }[] = JSON.parse(readFileSync(referencePath, "utf-8"));
let worst = 0;
for (const c of cases) {
  const ours = gpt.nextLogits(gpt.encode(c.prompt));
  let diff = 0;
  let argmaxOurs = 0;
  let argmaxRef = 0;
  for (let i = 0; i < ours.length; i++) {
    diff = Math.max(diff, Math.abs(ours[i] - c.logits[i]));
    if (ours[i] > ours[argmaxOurs]) argmaxOurs = i;
    if (c.logits[i] > c.logits[argmaxRef]) argmaxRef = i;
  }
  worst = Math.max(worst, diff);
  console.log(
    `${JSON.stringify(c.prompt.slice(0, 20))}: max |diff| ${diff.toExponential(2)}, ` +
      `top token ${JSON.stringify(gpt.vocab[argmaxOurs])} vs PyTorch ${JSON.stringify(gpt.vocab[argmaxRef])}`,
  );
}

const start = performance.now();
let text = "";
for (const ch of gpt.generate("ROMEO:", 500, 0.8)) text += ch;
const seconds = (performance.now() - start) / 1000;
console.log(`\nGenerated 500 characters in ${seconds.toFixed(2)} s (${(500 / seconds).toFixed(0)} chars/s):`);
console.log(text.slice(0, 200));

const ok = worst < 1e-3;
console.log(ok ? "\nPASS: matches PyTorch" : `\nFAIL: max difference ${worst}`);
process.exit(ok ? 0 : 1);
