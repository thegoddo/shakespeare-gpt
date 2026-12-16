// TypeScript port of model/gpt.py, for running the model in the browser.
// Weights come from public/model/gpt.{json,bin}, written by export_weights.py.
// Only inference (eval mode, so dropout is off). No framework imports, so it also runs in Node.

export type GPTConfig = {
  vocab_size: number;
  context_length: number;
  model_dim: number;
  num_blocks: number;
  num_heads: number;
};

export type GPTManifest = {
  config: GPTConfig;
  vocab: string[];
  parameters: number;
  tensors: { name: string; shape: number[]; offset: number }[];
};

type Block = {
  ln1w: Float64Array; ln1b: Float64Array;
  wq: Float64Array; wk: Float64Array; wv: Float64Array; wo: Float64Array;
  ln2w: Float64Array; ln2b: Float64Array;
  up: Float64Array; upb: Float64Array;
  down: Float64Array; downb: Float64Array;
};

const LN_EPS = 1e-5; // PyTorch nn.LayerNorm default

export class GPT {
  readonly config: GPTConfig;
  readonly vocab: string[];
  readonly parameters: number;
  private readonly stoi: Map<string, number>;
  private readonly tokEmb: Float64Array;
  private readonly posEmb: Float64Array;
  private readonly blocks: Block[];
  private readonly lnfw: Float64Array;
  private readonly lnfb: Float64Array;
  private readonly head: Float64Array;
  private readonly headb: Float64Array;

  constructor(manifest: GPTManifest, weights: ArrayBuffer) {
    this.config = manifest.config;
    this.vocab = manifest.vocab;
    this.parameters = manifest.parameters;
    this.stoi = new Map(manifest.vocab.map((c, i) => [c, i]));

    // Stored as float32; held as float64 because JS arithmetic is float64 (about 25% faster).
    const all = Float64Array.from(new Float32Array(weights));
    const byName = new Map(manifest.tensors.map((t) => [t.name, t]));
    const get = (name: string): Float64Array => {
      const t = byName.get(name);
      if (!t) throw new Error(`Missing tensor ${name} in model weights`);
      const size = t.shape.reduce((a, b) => a * b, 1);
      return all.subarray(t.offset, t.offset + size);
    };

    this.tokEmb = get("word_embeddings.weight");
    this.posEmb = get("position_embeddings.weight");
    this.blocks = [];
    for (let i = 0; i < this.config.num_blocks; i++) {
      const p = `transformer_blocks.${i}.`;
      this.blocks.push({
        ln1w: get(p + "first_norm.weight"), ln1b: get(p + "first_norm.bias"),
        wq: get(p + "attention.query_gen.weight"),
        wk: get(p + "attention.key_gen.weight"),
        wv: get(p + "attention.value_gen.weight"),
        wo: get(p + "attention.output_proj.weight"),
        ln2w: get(p + "second_norm.weight"), ln2b: get(p + "second_norm.bias"),
        up: get(p + "linear_network.up_projection.weight"),
        upb: get(p + "linear_network.up_projection.bias"),
        down: get(p + "linear_network.down_projection.weight"),
        downb: get(p + "linear_network.down_projection.bias"),
      });
    }
    this.lnfw = get("final_norm.weight");
    this.lnfb = get("final_norm.bias");
    this.head = get("vocab_projection.weight");
    this.headb = get("vocab_projection.bias");
  }

  /** Characters in `text` that the model has no token for. */
  unknownChars(text: string): string[] {
    return [...new Set(text)].filter((c) => !this.stoi.has(c));
  }

  encode(text: string): number[] {
    return [...text].map((c) => {
      const id = this.stoi.get(c);
      if (id === undefined) throw new Error(`The model never saw the character ${JSON.stringify(c)}`);
      return id;
    });
  }

  /** Logits for the token after `tokens` (only the last context_length tokens are used). */
  nextLogits(tokens: number[]): Float64Array {
    const { model_dim: D, num_heads: H, context_length } = this.config;
    const ctx = tokens.slice(-context_length);
    const T = ctx.length;
    if (T === 0) throw new Error("Need at least one token");

    // Token + position embeddings: x is (T, D)
    let x = new Float64Array(T * D);
    for (let t = 0; t < T; t++) {
      const tok = ctx[t] * D;
      const pos = t * D;
      for (let d = 0; d < D; d++) x[t * D + d] = this.tokEmb[tok + d] + this.posEmb[pos + d];
    }

    for (let b = 0; b < this.blocks.length; b++) {
      const blk = this.blocks[b];
      // The last block only needs the final position: logits are read from it alone.
      const rows = b === this.blocks.length - 1 ? 1 : T;
      const first = T - rows;

      // Attention (pre-norm): x = x + Wo · softmax(QKᵀ/√hs, causal) V
      const h = layerNorm(x, T, D, blk.ln1w, blk.ln1b);
      const k = linear(h, T, D, blk.wk, D);
      const v = linear(h, T, D, blk.wv, D);
      const q = linear(h.subarray(first * D), rows, D, blk.wq, D);
      const att = attention(q, k, v, first, rows, T, D, H);
      const attOut = linear(att, rows, D, blk.wo, D);

      const y = new Float64Array(rows * D);
      for (let i = 0; i < rows * D; i++) y[i] = x[first * D + i] + attOut[i];

      // Feed-forward (pre-norm): y = y + down(relu(up(LN(y))))
      const h2 = layerNorm(y, rows, D, blk.ln2w, blk.ln2b);
      const hidden = linear(h2, rows, D, blk.up, 4 * D, blk.upb);
      for (let i = 0; i < hidden.length; i++) if (hidden[i] < 0) hidden[i] = 0;
      const ff = linear(hidden, rows, 4 * D, blk.down, D, blk.downb);
      for (let i = 0; i < rows * D; i++) y[i] += ff[i];
      x = y;
    }

    // x is now just the last position (1, D)
    const last = layerNorm(x, 1, D, this.lnfw, this.lnfb);
    return linear(last, 1, D, this.head, this.config.vocab_size, this.headb);
  }

  /** Samples the next token with the given temperature. `random` returns a number in [0, 1). */
  sample(tokens: number[], temperature: number, random: () => number = Math.random): number {
    const logits = this.nextLogits(tokens);
    let max = -Infinity;
    for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i] / temperature);
    let sum = 0;
    const probs = new Float64Array(logits.length);
    for (let i = 0; i < logits.length; i++) {
      probs[i] = Math.exp(logits[i] / temperature - max);
      sum += probs[i];
    }
    let r = random() * sum;
    for (let i = 0; i < probs.length; i++) {
      r -= probs[i];
      if (r <= 0) return i;
    }
    return probs.length - 1;
  }

  /** Yields generated characters one at a time. */
  *generate(prompt: string, chars: number, temperature: number): Generator<string> {
    const tokens = this.encode(prompt || "\n");
    for (let n = 0; n < chars; n++) {
      const next = this.sample(tokens, temperature);
      tokens.push(next);
      if (tokens.length > this.config.context_length) tokens.shift();
      yield this.vocab[next];
    }
  }
}

/** y = x Wᵀ + b, with x (rows, inDim) and W (outDim, inDim) as in nn.Linear. */
function linear(
  x: Float64Array, rows: number, inDim: number,
  w: Float64Array, outDim: number, bias?: Float64Array,
): Float64Array {
  // Four output rows at a time: each x value is loaded once for four weight rows.
  // inDim and outDim are multiples of 4 for this model (128, 512); a tail loop covers the rest.
  const out = new Float64Array(rows * outDim);
  for (let r = 0; r < rows; r++) {
    const xo = r * inDim;
    const oo = r * outDim;
    let o = 0;
    for (; o + 3 < outDim; o += 4) {
      const w0 = o * inDim, w1 = w0 + inDim, w2 = w1 + inDim, w3 = w2 + inDim;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let i = 0; i < inDim; i++) {
        const xi = x[xo + i];
        s0 += xi * w[w0 + i];
        s1 += xi * w[w1 + i];
        s2 += xi * w[w2 + i];
        s3 += xi * w[w3 + i];
      }
      out[oo + o] = s0;
      out[oo + o + 1] = s1;
      out[oo + o + 2] = s2;
      out[oo + o + 3] = s3;
    }
    for (; o < outDim; o++) {
      const wo = o * inDim;
      let s = 0;
      for (let i = 0; i < inDim; i++) s += x[xo + i] * w[wo + i];
      out[oo + o] = s;
    }
    if (bias) for (let j = 0; j < outDim; j++) out[oo + j] += bias[j];
  }
  return out;
}

function layerNorm(x: Float64Array, rows: number, D: number, w: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(rows * D);
  for (let r = 0; r < rows; r++) {
    const o = r * D;
    let mean = 0;
    for (let d = 0; d < D; d++) mean += x[o + d];
    mean /= D;
    let variance = 0;
    for (let d = 0; d < D; d++) variance += (x[o + d] - mean) ** 2;
    const inv = 1 / Math.sqrt(variance / D + LN_EPS);
    for (let d = 0; d < D; d++) out[o + d] = (x[o + d] - mean) * inv * w[d] + b[d];
  }
  return out;
}

/**
 * Causal multi-head attention for query rows first..first+rows-1 over keys 0..T-1.
 * q is (rows, D); k and v are (T, D); heads are contiguous slices of D, as in .view(B, T, H, hs).
 */
function attention(
  q: Float64Array, k: Float64Array, v: Float64Array,
  first: number, rows: number, T: number, D: number, H: number,
): Float64Array {
  const hs = D / H;
  const scale = 1 / Math.sqrt(hs);
  const out = new Float64Array(rows * D);
  const scores = new Float64Array(T);
  for (let r = 0; r < rows; r++) {
    const pos = first + r; // may attend to keys 0..pos
    for (let h = 0; h < H; h++) {
      const qo = r * D + h * hs;
      let max = -Infinity;
      for (let j = 0; j <= pos; j++) {
        const ko = j * D + h * hs;
        let s = 0;
        for (let i = 0; i < hs; i++) s += q[qo + i] * k[ko + i];
        s *= scale;
        scores[j] = s;
        if (s > max) max = s;
      }
      let sum = 0;
      for (let j = 0; j <= pos; j++) {
        scores[j] = Math.exp(scores[j] - max);
        sum += scores[j];
      }
      const oo = r * D + h * hs;
      for (let j = 0; j <= pos; j++) {
        const p = scores[j] / sum;
        const vo = j * D + h * hs;
        for (let i = 0; i < hs; i++) out[oo + i] += p * v[vo + i];
      }
    }
  }
  return out;
}
