/* Subling — tells the voices in a video's sound apart (docs/MADE-SUBTITLES.md): each stretch of
 * speech gets a number, the same one whenever the same person speaks again. A small model
 * (voices-ai.js, in a worker) turns a second and a half of sound into a list of numbers that is close
 * to itself for one voice and far from it for another; the grouping is done here, as the sound comes.
 *   SL.VoiceBook  the grouping (pure)
 *   SL.Voices     one video's voices: sound and words in, { start, end, id } out
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const RATE = 16000;
  const WIN = 1.5; // seconds of sound looked at
  const HOP = 0.75;

  const dot = (a, b) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  const unit = (a) => {
    const n = Math.sqrt(dot(a, a)) || 1;
    return Float32Array.from(a, (x) => x / n);
  };

  /** Voices as they are met. Numbers are given in the order people first speak, and never reused. */
  class VoiceBook {
    constructor(opts = {}) {
      Object.assign(this, { same: 0.32, learn: 0.36, pair: 0.35, stay: 0.05, merge: 0.6, few: 3, most: 8, keep: 400 }, opts);
      this.voices = []; // { id, sum, n, c: what it sounds like, last: when it was last heard }
      this.parts = []; // the last stretches: { start, end, e, id, sure }
      this.next = 0;
      this.now = null; // who spoke last
    }
    score(v, e) {
      return dot(v.c, e);
    }
    add(v, e, w = 1) {
      for (let i = 0; i < e.length; i++) v.sum[i] += e[i] * w;
      v.n += w;
      v.c = unit(v.sum);
    }
    /** The voice most like e: { v, s } (the one speaking gets the benefit of the doubt). */
    best(e, stay = 0) {
      let v = null;
      let s = -2;
      for (const x of this.voices) {
        const k = this.score(x, e) + (x.id === this.now ? stay : 0);
        if (k > s) {
          s = k;
          v = x;
        }
      }
      return { v, s };
    }
    /**
     * A piece of speech and what it sounds like. Returns the pieces whose voice is now known or
     * has changed: [{ start, end, id }].
     */
    hear({ start, end, e }) {
      e = unit(e);
      const p = { start, end, e, id: null, sure: false };
      const { v, s } = this.best(e, this.stay);
      const out = [p];
      if (v && s >= this.same) {
        p.id = v.id;
        p.sure = true;
        if (s >= this.learn) this.add(v, e);
      } else {
        // Like nobody so far. One odd piece (a shout, a laugh, two people at once) is not a new
        // person: a few that sound like each other are.
        const kin = this.parts.filter((x) => !x.sure && start - x.start < 30 && dot(x.e, e) >= this.pair);
        if (kin.length >= (this.voices.length ? this.few : 1) && this.voices.length < this.most) {
          const n = { id: this.next++, sum: new Float32Array(e.length), n: 0, c: null };
          for (const x of kin.concat(p)) {
            this.add(n, x.e);
            x.id = n.id;
            x.sure = true;
          }
          this.voices.push(n);
          out.unshift(...kin);
        } else if (v) p.id = s >= this.same - 0.15 || this.now == null ? v.id : this.now;
      }
      if (p.sure) this.now = p.id;
      this.parts.push(p);
      // One piece of another voice between two of the same: a shout or a laugh, not an answer.
      const [a, b] = this.parts.slice(-3);
      if (this.parts.length > 2 && a.id === p.id && b.id !== p.id && p.id != null && p.start - b.end < 0.2 && b.start - a.end < 0.2) {
        b.id = p.id;
        out.push(b);
      }
      if (this.parts.length > this.keep) this.parts.splice(0, 100);
      out.push(...this.join());
      return out.filter((x) => x.id != null).map((x) => ({ start: x.start, end: x.end, id: x.id }));
    }
    /** Two voices that turn out to be one: the later number goes. Returns the pieces renumbered. */
    join() {
      for (let i = 0; i < this.voices.length; i++) {
        for (let j = i + 1; j < this.voices.length; j++) {
          const a = this.voices[i];
          const b = this.voices[j];
          if (dot(a.c, b.c) < this.merge) continue;
          for (let k = 0; k < a.sum.length; k++) a.sum[k] += b.sum[k];
          a.n += b.n;
          a.c = unit(a.sum);
          this.voices.splice(j, 1);
          if (this.now === b.id) this.now = a.id;
          const changed = this.parts.filter((p) => p.id === b.id);
          changed.forEach((p) => (p.id = a.id));
          return changed;
        }
      }
      return [];
    }
  }

  // ------------------------------------------------------------------ the model's worker
  // One for all videos; its memory is given back a minute after the last use.
  const model = {
    worker: null,
    wait: new Map(),
    n: 0,
    boot() {
      if (this.worker) return this.worker;
      const rt = g.chrome.runtime;
      const w = (this.worker = new Worker(rt.getURL('offscreen/voices-ai.js'), { type: 'module' }));
      w.postMessage({ type: 'init', mjs: rt.getURL('vendor/ort/ort-asyncify.js'), wasm: rt.getURL('vendor/ort/ort-asyncify.wasm'), model: rt.getURL('vendor/voice/voice.onnx') });
      w.onmessage = (e) => {
        const r = this.wait.get(e.data.id);
        this.wait.delete(e.data.id);
        if (r) e.data.voice ? r.resolve(e.data.voice) : r.reject(new Error(e.data.error));
      };
      w.onerror = (e) => this.drop(e.message);
      return w;
    },
    drop(why) {
      if (this.worker) this.worker.terminate();
      this.worker = null;
      for (const r of this.wait.values()) r.reject(new Error(why || 'stopped'));
      this.wait.clear();
    },
    /** A second and a half of sound → what its voice is like. */
    voice(pcm) {
      clearTimeout(this.idle);
      this.idle = setTimeout(() => this.drop(), 60000);
      return new Promise((resolve, reject) => {
        const id = ++this.n;
        this.wait.set(id, { resolve, reject });
        this.boot().postMessage({ type: 'voice', id, pcm }, [pcm.buffer]);
      });
    },
  };

  /** One video. post({ start, end, id }); listen(pcm as floats) → a voice (the model, by default). */
  class Voices {
    constructor({ post, listen = (pcm) => model.voice(pcm) }) {
      Object.assign(this, { post, listen });
      this.book = new VoiceBook();
      this.parts = []; // sound not looked at yet: { at: seconds, pcm }
      this.spoken = []; // [start, end] of words
      this.at = null; // looked at up to here
      this.to = 0; // the sound so far
      this.heard = 0; // the words so far
      this.stats = { looked: 0, took: 0 };
    }
    /** 16 kHz sound from second `at` on. */
    sound(pcm, at) {
      // A jump (a past broadcast opened somewhere else): go on from there.
      if (this.at == null || Math.abs(at - this.to) > 0.1) {
        this.parts = [];
        this.at = at;
      }
      this.parts.push({ at, pcm });
      this.to = at + pcm.length / RATE;
      if (this.to - this.at > 1200) this.at = this.to - 1200;
      this.look();
    }
    /** Words were heard there: only speech has a voice. loose: those times are late and not exact. */
    words(words, heard, loose) {
      const by = loose ? 0.4 : 0;
      const from = words.length ? words[0][1] - by : heard;
      this.spoken = this.spoken.filter((s) => s[0] < from && s[1] > this.at - 2);
      for (const [, a, b] of words) {
        if (b + 2 < this.at) continue;
        const l = this.spoken[this.spoken.length - 1];
        if (l && a - by - l[1] < 0.25) l[1] = Math.max(l[1], b);
        else this.spoken.push([a - by, b]);
      }
      this.heard = Math.max(heard, this.heard > heard + 30 ? 0 : this.heard);
      this.look();
    }
    speech(a, b) {
      let n = 0;
      for (const [s, e] of this.spoken) n += Math.max(0, Math.min(b, e) - Math.max(a, s));
      return n;
    }
    cut(a, b) {
      const out = new Float32Array(Math.round((b - a) * RATE));
      let sum = 0;
      for (const p of this.parts) {
        const o = Math.round((p.at - a) * RATE);
        for (let i = Math.max(0, -o); i < p.pcm.length && o + i < out.length; i++) {
          const x = p.pcm[i] / 32768;
          out[o + i] = x;
          sum += x * x;
        }
      }
      // The model wants every voice about as loud.
      const k = 0.05 / Math.max(1e-4, Math.sqrt(sum / out.length));
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * k));
      return out;
    }
    async look() {
      if (this.busy || this.off) return;
      this.busy = true;
      try {
        // Words come after the sound (a second or two, live): wait for them, but not for ever.
        while (!this.off && this.at + WIN <= this.to && (this.spoken.some((s) => s[1] > this.at + WIN) || this.heard >= this.at + WIN + 1.5 || this.to > this.at + 200)) {
          const a = this.at;
          const mid = a + WIN / 2;
          const cell = { start: mid - HOP / 2, end: mid + HOP / 2 };
          if (this.speech(a, a + WIN) >= 0.6 && this.speech(cell.start, cell.end) >= 0.2) {
            const t = performance.now();
            const e = await this.listen(this.cut(a, a + WIN));
            this.stats.looked++;
            this.stats.took += performance.now() - t;
            if (this.off) return;
            if (this.at === a) this.tell(this.book.hear(Object.assign(cell, { e })));
          }
          if (this.at === a) this.at = a + HOP;
          while (this.parts.length && this.parts[0].at + this.parts[0].pcm.length / RATE < this.at) this.parts.shift();
        }
      } catch {
        this.off = true; // no voices, then: the subtitles don't need them
      } finally {
        this.busy = false;
      }
    }
    /** Neighbours with the same voice go as one. */
    tell(list) {
      const out = [];
      for (const x of list.sort((a, b) => a.start - b.start)) {
        const l = out[out.length - 1];
        if (l && l.id === x.id && x.start - l.end < 0.05) l.end = Math.max(l.end, x.end);
        else out.push({ ...x });
      }
      for (const x of out) this.post({ start: +x.start.toFixed(2), end: +x.end.toFixed(2), id: x.id });
    }
    stop() {
      this.off = true;
      this.parts = [];
    }
  }

  SL.VoiceBook = VoiceBook;
  SL.Voices = Voices;
})(typeof globalThis !== 'undefined' ? globalThis : self);
