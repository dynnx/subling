/* Subling — the AI speech model (Voxtral Mini 4B Realtime, Apache 2.0) on the graphics card, in a
 * worker of the offscreen document (ears.js talks to it). The code is packaged with Subling; only the
 * model's weights are downloaded, once, from huggingface.co, and kept in the browser's cache.
 * The model writes one token per 80 ms of sound and never takes one back.
 */
import { env, VoxtralRealtimeForConditionalGeneration, VoxtralRealtimeProcessor, BaseStreamer } from '../vendor/transformers.js';

const MODEL = 'onnx-community/Voxtral-Mini-4B-Realtime-2602-ONNX';
const REVISION = 'db34633130c460bd650644fc18dc90710d9f3e38';
const BIG = /(decoder_model_merged|audio_encoder|embed_tokens)_q4f16\.onnx_data$/;
const BYTES = 2.836e9;
const RATE = 16000;
const TOKEN = 0.08; // seconds of sound per token
const DELAY = 6; // tokens between a word being said and being written
const PAD = 32; // the token for “nothing new”
const WORD = 33; // the token before each word
const SOFT = 700; // tokens after which the next quiet moment starts afresh (each token takes a little longer than the last)
const HARD = 1300;

env.allowLocalModels = false;
env.useWasmCache = false; // it would load its code from a blob: address, which an extension may not
env.remotePathTemplate = `{model}/resolve/${REVISION}/`; // always this version of the model
let model = null;
let proc = null;
let loading = null;
let job = null;

const tell = (info) => postMessage({ type: 'info', info });

async function cached() {
  try {
    const c = await caches.open('transformers-cache');
    const keys = (await c.keys()).map((r) => r.url);
    return ['decoder_model_merged', 'audio_encoder', 'embed_tokens'].every((n) => keys.some((k) => k.includes('Voxtral-Mini-4B-Realtime') && k.includes(REVISION) && k.includes(n + '_q4f16.onnx_data')));
  } catch {
    return false;
  }
}

function load() {
  if (model) return Promise.resolve();
  if (loading) return loading;
  const got = new Map();
  let last = 0;
  tell({ loading: true, progress: 0, error: '' });
  const progress_callback = (p) => {
    if (p.status !== 'progress' || !BIG.test(p.file || '')) return;
    got.set(p.file, p.loaded || 0);
    const now = Date.now();
    if (now - last < 400) return;
    last = now;
    tell({ loading: true, progress: Math.min(0.99, [...got.values()].reduce((a, b) => a + b, 0) / BYTES) });
  };
  const opts = { revision: REVISION, progress_callback };
  loading = (async () => {
    proc = await VoxtralRealtimeProcessor.from_pretrained(MODEL, opts);
    model = await VoxtralRealtimeForConditionalGeneration.from_pretrained(MODEL, { ...opts, dtype: 'q4f16', device: 'webgpu' });
    tell({ loading: false, progress: 1, downloaded: await cached(), error: '' });
  })().finally(() => (loading = null));
  return loading;
}

/** The sound given so far, from `base` (a sample number) on. */
class Sound {
  constructor() {
    this.parts = [];
    this.base = 0;
    this.end = 0;
    this.closed = false;
    this.wake = null;
  }
  push(f) {
    this.parts.push({ at: this.end, f });
    this.end += f.length;
    if (this.wake) this.wake();
  }
  close() {
    this.closed = true;
    if (this.wake) this.wake();
  }
  more() {
    return new Promise((r) => (this.wake = r));
  }
  /** Samples a to b; silence where there is none (before the start, after the end). */
  slice(a, b) {
    const out = new Float32Array(b - a);
    for (const p of this.parts) {
      const s = Math.max(a, p.at);
      const e = Math.min(b, p.at + p.f.length);
      if (e > s) out.set(p.f.subarray(s - p.at, e - p.at), s - a);
    }
    return out;
  }
  forget(before) {
    while (this.parts.length && this.parts[0].at + this.parts[0].f.length < before) this.parts.shift();
  }
}

class Job {
  constructor(id, live) {
    this.id = id;
    this.live = live;
    this.sound = new Sound();
    this.stopped = false;
    this.far = 12; // seconds behind live sound at which it gives up and goes on from now
  }
  post(m) {
    if (!this.stopped) postMessage(Object.assign({ job: this.id }, m));
  }
  async run() {
    await load();
    this.post({ type: 'ready' });
    let at = 0;
    let first = true;
    while (!this.stopped) {
      const s = this.sound;
      while (!this.stopped && !s.closed && s.end - at < RATE) await s.more();
      if (this.stopped || s.end - at < RATE / 4) break;
      // Taking over from another engine it starts with some sound to catch up.
      if (first) this.far = Math.max(12, (s.end - at) / RATE + 8);
      first = false;
      at = await this.session(at);
      s.forget(at - RATE);
      if (this.live && s.end - at > (this.far - 2) * RATE) {
        // Too slow for live sound: go on from now rather than further and further behind.
        at = s.end - RATE;
        this.post({ type: 'behind' });
      }
    }
    this.post({ type: 'done' });
  }

  /** Writes from sample `at` until a good moment to start afresh; returns where to go on. */
  async session(at) {
    const self = this;
    const s = this.sound;
    const hop = proc.feature_extractor.config.hop_length;
    const half = Math.floor(proc.feature_extractor.config.n_fft / 2);
    const firstLen = proc.num_samples_first_audio_chunk;
    const per = proc.audio_length_per_tok;
    while (!this.stopped && !s.closed && s.end - at < firstLen) await s.more();
    const first = await proc(s.slice(at, at + firstLen), { is_streaming: true, is_first_audio_chunk: true });
    let tokens = 0;
    let quiet = 0;
    let upto = at + firstLen;

    async function* features() {
      yield first.input_features;
      let mel = proc.num_mel_frames_first_audio_chunk;
      let tail = 0;
      for (;;) {
        if (self.stopped) return;
        const start = at + mel * hop - half;
        const have = Math.floor((s.end - start - 2 * half) / (per * hop));
        const behind = s.end - start;
        if (behind < 6 * RATE) self.far = 12;
        const late = self.live && behind > self.far * RATE;
        if ((tokens > SOFT && quiet > 8) || tokens > HARD || late) return;
        let n = Math.min(25, have);
        if (n < 4) {
          if (!s.closed) {
            await s.more();
            continue;
          }
          // The end: some silence, so the last words come out.
          if (tail >= DELAY + 11) return;
          n = Math.max(1, have) + 4;
          tail += 4;
        }
        const r = await proc(s.slice(start, start + n * per * hop + 2 * half), { is_streaming: true, is_first_audio_chunk: false });
        yield r.input_features;
        mel += n * per;
        upto = Math.min(s.end, at + mel * hop);
      }
    }

    const tok = proc.tokenizer;
    const words = [];
    let ids = [];
    let wordAt = 0;
    let lastPost = 0;
    const t0 = at / RATE;
    const when = (k) => t0 + Math.max(0, k) * TOKEN;
    const close = () => {
      if (!ids.length) return;
      const text = tok.decode(ids, { skip_special_tokens: true });
      // Japanese or Chinese: a group may hold a whole phrase; each sign is a unit of its own.
      const dense = /[぀-ヿ㐀-鿿]/.test(text) ? [...text] : [text];
      const end = when(tokens);
      dense.forEach((t, i) => words.push([t, wordAt + ((end - wordAt) * i) / dense.length, wordAt + ((end - wordAt) * (i + 1)) / dense.length]));
      ids = [];
    };
    const post = (final) => {
      lastPost = performance.now();
      this.post({ type: 'text', words: words.slice(-160), final, heard: when(tokens) });
    };
    let skip = true; // the first call repeats the prompt
    class Out extends BaseStreamer {
      put(v) {
        if (skip) return void (skip = false);
        for (const x of v[0]) {
          const id = Number(x);
          tokens++;
          if (id === PAD || id === WORD) {
            const had = ids.length;
            close();
            quiet = id === PAD ? quiet + 1 : 0;
            if (id === WORD) wordAt = when(tokens - 1);
            if (had || performance.now() - lastPost > 400) post(false);
          } else {
            quiet = 0;
            ids.push(id);
          }
        }
      }
      end() {}
    }
    await model.generate({ input_ids: first.input_ids, input_features: features(), max_new_tokens: HARD + 400, streamer: new Out(), do_sample: false });
    close();
    post(true);
    if (s.closed) return s.end;
    return Math.max(at + RATE / 4, Math.round(upto - (DELAY + 1) * TOKEN * RATE));
  }
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') env.backends.onnx.wasm.wasmPaths = { mjs: m.mjs, wasm: m.wasm };
    else if (m.type === 'info') tell({ downloaded: await cached() });
    else if (m.type === 'download') await load();
    else if (m.type === 'delete') {
      await caches.delete('transformers-cache');
      tell({ downloaded: false, loading: false, progress: 0, error: '' });
    } else if (m.type === 'start') {
      if (job) {
        job.stopped = true;
        job.sound.close();
      }
      const prev = job && job.over;
      const j = (job = new Job(m.job, m.live));
      j.over = Promise.resolve(prev).then(() => j.run());
      await j.over;
    } else if (job && m.job === job.id) {
      if (m.type === 'pcm') job.sound.push(m.pcm);
      else if (m.type === 'finish') job.sound.close();
      else if (m.type === 'stop') {
        job.stopped = true;
        job.sound.close();
      }
    }
  } catch (err) {
    const text = String((err && err.message) || err);
    const have = await cached();
    tell({ loading: false, downloaded: have });
    postMessage({
      type: 'failed',
      message: /quota|storage/i.test(text) ? 'Not enough free disk space for the model (2.8 GB).' : !have && /fetch|network|load/i.test(text) ? 'The download stopped. Check the connection and try again.' : `The AI model failed: ${text.slice(0, 160)}`,
    });
  }
};
