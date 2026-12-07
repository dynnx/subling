/* Subling — network helpers for the background context. */
(function (g) {
  const SL = (g.SL = g.SL || {});

  async function fetchT(url, opts = {}, ms = 12000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, Object.assign({ signal: ctl.signal }, opts));
      return res;
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('Timed out: ' + new URL(url).host);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getJSON(url, opts, ms) {
    const res = await fetchT(url, opts, ms);
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res.json();
  }

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }

  async function blobToB64(blob) {
    return bufToB64(await blob.arrayBuffer());
  }

  // Tiny LRU cache with TTL, kept in memory for the life of the worker.
  class LRU {
    constructor(max = 500, ttl = 6 * 3600 * 1000) {
      this.max = max;
      this.ttl = ttl;
      this.m = new Map();
    }
    get(k) {
      const v = this.m.get(k);
      if (!v) return undefined;
      if (Date.now() - v.t > this.ttl) {
        this.m.delete(k);
        return undefined;
      }
      this.m.delete(k);
      this.m.set(k, v);
      return v.v;
    }
    set(k, v) {
      this.m.set(k, { v, t: Date.now() });
      if (this.m.size > this.max) this.m.delete(this.m.keys().next().value);
      return v;
    }
  }

  function stripHtml(html) {
    return String(html || '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  SL.net = { fetchT, getJSON, bufToB64, blobToB64, LRU, stripHtml };
})(typeof globalThis !== 'undefined' ? globalThis : self);
