/* Subling — small parts of the listening (ears.js) that need no browser: the last seconds of sound,
 * what to keep and where to go on when another engine takes over, and which engines to try. Pure.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const RATE = 16000;

  /** The last `keep` seconds of 16 kHz sound. Times are seconds since the first sound. */
  class Recent {
    constructor(keep = 90) {
      this.keep = keep;
      this.parts = []; // { at: sample number, pcm, rms }
      this.end = 0;
    }
    get now() {
      return this.end / RATE;
    }
    get from() {
      return this.parts.length ? this.parts[0].at / RATE : this.now;
    }
    push(pcm) {
      let sum = 0;
      for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
      this.parts.push({ at: this.end, pcm, rms: Math.sqrt(sum / (pcm.length || 1)) / 32768 });
      this.end += pcm.length;
      let n = 0;
      while (n < this.parts.length && this.parts[n].at + this.parts[n].pcm.length < this.end - this.keep * RATE) n++;
      if (n) this.parts.splice(0, n);
    }
    /** The sound from a to b, or as much of it as is still here. */
    slice(a, b) {
      const s = Math.max(Math.round(a * RATE), this.parts.length ? this.parts[0].at : this.end);
      const e = Math.min(Math.round(b * RATE), this.end);
      const out = new Int16Array(Math.max(0, e - s));
      for (const p of this.parts) {
        const x = Math.max(s, p.at);
        const y = Math.min(e, p.at + p.pcm.length);
        if (y > x) out.set(p.pcm.subarray(x - p.at, y - p.at), x - s);
      }
      return out;
    }
    /** Is nobody speaking just now? Much less sound than the loud moments of the last 20 seconds. */
    quiet(len = 0.4) {
      const last = this.parts.filter((p) => p.at >= this.end - len * RATE);
      if (!last.length) return false;
      const top = Math.max(...last.map((p) => p.rms));
      const some = this.parts.filter((p) => p.at >= this.end - 20 * RATE).map((p) => p.rms).sort((a, b) => a - b);
      return top < Math.max(0.0015, some[Math.floor(some.length * 0.8)] * 0.25);
    }
  }

  const SENTENCE = /[.!?…。！？]["'”’»)\]」』]*\s*$/u;
  /**
   * An engine stopped in the middle: what it last wrote (draft: words not final yet, [] when there
   * are none) is kept, and the next engine starts right after it.
   * finalTo: the end of its last finished stretch; now: the sound so far; reach: how many seconds
   * the next engine can catch up. Returns { words: to finish with, from: where the next one starts }.
   */
  function handover({ draft = [], finalTo = 0, now, reach = 15, dense = false }) {
    let words = draft.slice();
    let from = words.length ? words[words.length - 1][2] : finalTo;
    const last = words[words.length - 1];
    // Its last word may have been half heard: the next engine hears it again. Not when it has been
    // there for a while: the page may have a line with it already.
    if (words.length > 1 && !SENTENCE.test(last[0]) && now - last[2] < 1.9) {
      const cut = dense && words.length > 2 ? 2 : 1;
      from = words[words.length - cut][1];
      words = words.slice(0, -cut);
    }
    return { words, from: Math.min(now, Math.max(0, from, now - reach)) };
  }

  /** The engines that can listen to this language now, best first.
   *  f: { mac: the app's answer or null, ai: ready or not, chrome: Chrome's word for its pack }.
   *  ready: only those that can go on at once (nothing to download). */
  function rank(f, lang, ready) {
    const b = String(lang || '').toLowerCase().split(/[-_]/)[0];
    const out = [];
    if (f.mac && f.mac.ok && (f.mac.langs || []).includes(b)) out.push('mac');
    if (f.ai) out.push('ai');
    if (f.chrome === 'available' || (!ready && f.chrome && f.chrome !== 'unavailable')) out.push('chrome');
    return out;
  }

  /** Words a recognizer should expect, from a page: short texts only, 100 at most. */
  function hints(list) {
    const out = new Set();
    for (const x of Array.isArray(list) ? list : []) {
      if (typeof x !== 'string') continue;
      const t = x.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
      if (t && t.length <= 60) out.add(t);
      if (out.size >= 100) break;
    }
    return [...out];
  }

  /** The AI model writes Chinese the way the speaker's accent suggests. For simplified Chinese, make
   *  it that (hans.js has the pairs). Every other language: as it is. */
  let simple = null;
  function simplified(words, lang) {
    if (!/^zh([-_](cn|sg|hans))?$/i.test(lang)) return words;
    if (!simple) {
      simple = new Map();
      const p = [...(SL.HANS || '')];
      for (let i = 0; i + 1 < p.length; i += 2) simple.set(p[i], p[i + 1]);
    }
    return words.map(([t, a, b]) => [[...t].map((c) => simple.get(c) || c).join(''), a, b]);
  }

  /** The AI model ends with a full stop in the silence after the last word, whatever is there already. */
  function oneStop(words) {
    const out = words.slice();
    const last = out.pop();
    if (!last) return out;
    const prev = /^\s*[.。]+\s*$/.test(last[0]) ? out.pop() : null;
    const t = ((prev ? prev[0] : '') + last[0])
      .replace(/([^.])\.\.\s*$/, '$1.')
      .replace(/(\.{3}|…)\.\s*$/, '$1')
      .replace(/([!?！？。])[.。]\s*$/, '$1')
      .replace(/[,，]([.。])\s*$/, '$1');
    out.push([t, prev ? prev[1] : last[1], last[2]]);
    return out;
  }

  SL.EarsParts = { Recent, handover, rank, hints, simplified, oneStop };
})(typeof globalThis !== 'undefined' ? globalThis : self);
