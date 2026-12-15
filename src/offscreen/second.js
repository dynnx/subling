/* Subling — the second pass over subtitles made from the sound (docs/MADE-SUBTITLES.md): while a
 * light engine writes the lines live, the AI model hears each finished stretch again, calmly, and
 * what it corrects is sent to the page as a `fix`. It never gets in the way: one stretch at a time,
 * the old ones dropped when it falls behind, nothing while the computer runs on its battery.
 *   judge        which of two versions of a stretch to believe, word by word (pure)
 *   Stretches    finished words → stretches worth hearing again (pure)
 *   SecondPass   the queue
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const RATE = 16000;

  const base = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
  const isDense = (lang) => /^(ja|zh|yue|th)/.test(base(lang));
  const norm = (s) => s.normalize('NFC').toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}']+/gu, '').replace(/^'+|'+$/g, '');
  // The writing each language uses, of those the model knows (all others: Latin letters).
  const SCRIPT = { ru: /\p{Script=Cyrillic}/u, ar: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u, ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u, ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u };

  /** Pieces as an engine gives them ([text, start, end]) → units to compare: [text, start, end, key]. */
  function units(words, dense) {
    const out = [];
    for (const [t, s, e] of words) {
      const parts = dense ? t.match(/[\p{L}\p{N}][^\p{L}\p{N}]*|[^\p{L}\p{N}]+/gu) || [] : t.match(/\s*\S+/g) || [];
      parts.forEach((p, i) => {
        const a = s + ((e - s) * i) / parts.length;
        const b = s + ((e - s) * (i + 1)) / parts.length;
        const last = out[out.length - 1];
        // A mark on its own, or the rest of a word, goes with the piece before it.
        if (last && (!norm(p) || (!dense && i === 0 && !/^\s/.test(p) && !/\s$/.test(last[0])))) {
          last[0] += p;
          last[2] = Math.max(last[2], b);
          last[3] = norm(last[0]);
        } else out.push([p, a, b, norm(p)]);
      });
    }
    return out.filter((u) => u[3]);
  }

  /** How much two words look alike, 0 to 1 (letters in common, in order). */
  function alike(a, b) {
    if (a === b) return 1;
    let row = new Array(b.length + 1).fill(0);
    for (const x of a) {
      const next = [0];
      for (let j = 1; j <= b.length; j++) next[j] = x === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
      row = next;
    }
    return (2 * row[b.length]) / (a.length + b.length);
  }

  /** The two versions side by side: [[i or -1, j or -1, likeness], …]. */
  function align(A, B) {
    const n = A.length;
    const m = B.length;
    const D = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
    const like = (i, j) => alike(A[i][3], B[j][3]);
    for (let i = 1; i <= n; i++) D[i][0] = i;
    for (let j = 1; j <= m; j++) D[0][j] = j;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + 1.4 * (1 - like(i - 1, j - 1)));
    }
    const out = [];
    for (let i = n, j = m; i || j; ) {
      const k = i && j ? like(i - 1, j - 1) : 0;
      if (i && j && Math.abs(D[i][j] - (D[i - 1][j - 1] + 1.4 * (1 - k))) < 1e-3) out.push([--i, --j, k]);
      else if (i && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-3) out.push([--i, -1, 0]);
      else out.push([-1, --j, 0]);
    }
    return out.reverse();
  }

  const SENTENCE = /[.!?…。！？]/u;

  /**
   * live: the stretch as it was written ([[text, start, end], …]); again: what the second hearing
   * made of it. Returns { words, text, start, end } when there is something worth changing, else
   * { no: why } (empty, language, loop, far, same). A correction has to agree with most of what was
   * there: a wild guess never replaces a line, and a piece the second hearing left out stays.
   * hints: names the page knows (the game, people in the chat): one the first hearing got stays too.
   */
  function judge({ live, again, lang, hints = [] }) {
    const dense = isDense(lang);
    const names = new Set(dense ? [] : hints.flatMap((h) => h.split(/\s+/).map(norm)).filter((w) => w.length > 2));
    const A = units(live, dense);
    if (!A.length) return { no: 'empty' };
    const start = A[0][1];
    const end = A[A.length - 1][2];
    let B = units(again, dense).filter((u) => u[2] > start - 1.5 && u[1] < end + 1.5);
    if (!B.length) return { no: 'empty' };
    const script = SCRIPT[base(lang)] || /\p{Script=Latin}/u;
    const letters = [...B.map((u) => u[3]).join('')].filter((c) => /\p{L}/u.test(c));
    if (letters.filter((c) => script.test(c)).length < letters.length * (base(lang) === 'zh' || base(lang) === 'ja' ? 0.5 : 0.8)) return { no: 'language' };
    // A model that is stuck says the same thing over and over.
    for (let w = 1; w <= 6; w++) {
      let run = 0;
      for (let i = w; i < B.length; i++) {
        run = B[i][3] === B[i - w][3] ? run + 1 : 0;
        if (run >= Math.max(4, w * 3)) return { no: 'loop' };
      }
    }
    let pairs = align(A, B);
    // The second hearing got a little more sound on both sides: the neighbours' words don't count.
    const edge = (p) => p[0] < 0;
    const before = pairs.findIndex((p) => !edge(p));
    pairs.splice(0, before);
    while (pairs.length && edge(pairs[pairs.length - 1])) pairs.pop();
    const used = pairs.filter((p) => p[1] >= 0);
    const same = pairs.reduce((s, p) => s + (p[2] >= 0.5 ? p[2] : 0), 0);
    const score = same / Math.max(A.length, used.length);
    if (score < (A.length < 4 ? 0.6 : 0.45)) return { no: 'far', score };
    // It heard nothing of what came before: its first words are a guess, the first hearing's stay
    // up to the first one they agree on.
    if (!before) {
      const i = pairs.findIndex((p) => p[2] === 1);
      pairs = A.slice(0, pairs[i] ? pairs[i][0] : 0).map((_, n) => [n, -2, 0]).concat(pairs.slice(Math.max(0, i)));
    }
    // Put together: the second hearing's words, and the first one's where the second has a hole.
    const out = [];
    let changed = false;
    for (let i = 0; i < pairs.length; ) {
      let n = i;
      if (pairs[i][1] === -2) {
        out.push(A[pairs[i++][0]]);
        continue;
      }
      while (n < pairs.length && pairs[n][1] < 0) n++;
      const hole = pairs.slice(i, n).map((p) => A[p[0]]);
      if (hole.length) {
        // A word or two less is a correction (“euh”, a word heard twice); more is a hole.
        if (hole.length >= (dense ? 5 : 3)) out.push(...hole);
        else changed = true;
        i = n;
        continue;
      }
      const [a, b] = pairs[i++];
      if (a >= 0 && names.has(A[a][3]) && !names.has(B[b][3])) {
        out.push(A[a]);
        continue;
      }
      if (a < 0 || A[a][3] !== B[b][3]) changed = true;
      out.push(B[b]);
    }
    const textOf = (us) => us.map((u) => u[0]).join('').replace(/\s+/g, ' ').trim();
    // Marks alone are worth it only where they were missing (Chrome's recognizer has few).
    const marks = (us) => (textOf(us).match(/[.!?…。！？]+/gu) || []).length;
    if (!changed && marks(out) < marks(A) + (marks(A) ? 2 : 1)) return { no: 'same', score };
    let t = start;
    const words = out.map(([x, s, e], i) => {
      x = x.replace(/([^.。])([.。])\2(\s*)$/, '$1$2$3').replace(/([!?！？])[.。](\s*)$/, '$1$2'); // the silence after the end gets a full stop too
      const from = Math.min(end, Math.max(t, s));
      t = Math.min(end, Math.max(from, e));
      const spaced = !dense && i && !/^\s/.test(x) && !/\s$/.test(out[i - 1][0]) ? ' ' + x : x;
      return [i ? spaced : spaced.trimStart(), +from.toFixed(2), +t.toFixed(2)];
    });
    return { words, text: textOf(words), start, end, score };
  }

  /** Finished words → stretches of 5 to 20 seconds, cut where the speaker paused. */
  class Stretches {
    constructor() {
      this.words = [];
    }
    /** More words that won't change. Returns the stretches that are complete. */
    add(words, job) {
      const out = [];
      if (!words.length) return out;
      if (this.words.length && (job !== this.job || words[0][1] - this.words[this.words.length - 1][2] > 3)) out.push(...this.take());
      this.job = job;
      this.words.push(...words);
      if (this.length() >= 5) out.push(...this.take());
      return out;
    }
    length() {
      return this.words.length ? this.words[this.words.length - 1][2] - this.words[0][1] : 0;
    }
    end() {
      return this.words.length ? this.words[this.words.length - 1][2] : 0;
    }
    take() {
      const out = [];
      let w = this.words;
      this.words = [];
      while (w.length) {
        let n = w.length;
        if (w[n - 1][2] - w[0][1] > 20) {
          // Too long to hear in one go: cut at the longest pause between 8 and 18 seconds.
          let gap = -1;
          n = 1;
          for (let i = 1; i < w.length && w[i][1] - w[0][1] <= 18; i++) {
            const d = w[i][1] - w[i - 1][2] + (SENTENCE.test(w[i - 1][0]) ? 0.3 : 0);
            if (w[i][1] - w[0][1] >= 8 ? d >= gap : gap < 0) {
              if (w[i][1] - w[0][1] >= 8) gap = d;
              n = i;
            }
          }
        }
        const part = w.slice(0, n);
        w = w.slice(n);
        const s = { words: part, start: part[0][1], end: part[n - 1][2], job: this.job };
        if (s.end - s.start >= 1) out.push(s);
      }
      return out;
    }
  }

  const BEFORE = 2.5; // seconds of sound before the stretch: the model hears better once it has heard a little
  const AFTER = 0.8; // and after it, so the last word is whole
  const LATE = 60; // a stretch this old isn't worth it any more

  class SecondPass {
    /** lang; sound(a, b): int16 sound or null; now(): seconds of sound so far; can(): may it run now;
     *  hear(pcm): the second hearing's words, from 0; hints(): names the page knows; post(fix). */
    constructor(o) {
      Object.assign(this, o);
      // The model writes one kind of Chinese; a learner of the other kind keeps what there is.
      this.off = /^zh[-_](tw|hk|hant)/i.test(this.lang) || base(this.lang) === 'yue';
      this.stretches = new Stretches();
      this.queue = [];
      this.stats = { heard: 0, fixed: 0, dropped: 0, seconds: 0, took: 0 };
      this.failed = 0;
      this.timer = this.off ? 0 : setInterval(() => this.look(), 1000);
    }
    add(words, job) {
      if (this.off) return;
      this.queue.push(...this.stretches.add(words, job));
      // Behind: the oldest go.
      while (this.queue.length > 3) {
        this.queue.shift();
        this.stats.dropped++;
      }
    }
    async look() {
      if (this.busy || this.off) return;
      // Slower than the sound comes, again and again: this computer has no strength to spare.
      if (this.stats.heard > 3 && this.stats.took > this.stats.seconds * 0.8) return void (this.off = true);
      if (this.stretches.words.length && this.now() - this.stretches.end() > 5) this.queue.push(...this.stretches.take());
      if (!this.queue.length || Date.now() < (this.rest || 0)) return;
      this.busy = true;
      try {
        if (!(await this.can())) return;
        const s = this.queue[0];
        if (!s || this.off || this.now() < s.end + AFTER) return;
        this.queue.shift();
        const a = Math.max(0, s.start - BEFORE);
        const pcm = this.now() - s.end < LATE ? this.sound(a, s.end + AFTER) : null;
        if (!pcm || pcm.length < RATE) return void this.stats.dropped++;
        const t = Date.now();
        const words = await this.hear(pcm);
        const took = Date.now() - t;
        this.failed = 0;
        this.stats.heard++;
        if (this.stats.heard > 1) {
          // (The first one waited for the model to load.)
          this.stats.seconds += pcm.length / RATE;
          this.stats.took += took / 1000;
        }
        this.rest = Date.now() + took / 2; // the graphics card has a video to show too
        if (this.off) return;
        const r = judge({ live: s.words, again: words.map(([x, b, e]) => [x, b + a, e + a]), lang: this.lang, hints: this.hints ? this.hints() : [] });
        if (this.seen) this.seen(s, words, r);
        if (r.no) return;
        this.stats.fixed++;
        this.post({ start: r.start, end: r.end, text: r.text, words: r.words, job: s.job });
      } catch (e) {
        // Busy with another video: later. Anything else, twice in a row: not on this computer.
        if (!e || e.code !== 'busy') this.off = ++this.failed >= 2;
        this.rest = Date.now() + 5000;
      } finally {
        this.busy = false;
      }
    }
    stop() {
      this.off = true;
      clearInterval(this.timer);
      this.queue = [];
    }
  }

  SL.Second = { judge, units, align, Stretches };
  SL.SecondPass = SecondPass;
})(typeof globalThis !== 'undefined' ? globalThis : self);
