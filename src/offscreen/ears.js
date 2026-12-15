/* Subling — listens to a video and writes its subtitles (docs/MADE-SUBTITLES.md), in the offscreen
 * document (Chrome only). A content script opens a port, sends the video's sound, and gets words back
 * with their times. Three engines, all free and all on this computer:
 *   mac     the Subling app on this Mac (Apple's speech recognition), over a local WebSocket
 *   chrome  Chrome's own on-device speech recognition (a small language pack, downloaded once)
 *   ai      a speech model (Voxtral Realtime) run on the graphics card by ears-ai.js (2.8 GB, downloaded once)
 *
 * Port 'subling-ears', from a page with a video:
 *   → start { lang, engine: auto|mac|chrome|ai, vod?: { id, at } }, pcm { d: base64 16 kHz mono int16 },
 *     at { t } (where a past broadcast is playing), stop,
 *     and for a live stream held back: start's livehead: { channel }, probe (twitch-live.js)
 *   ← state { phase: starting|loading|listening|done, engine, settle, ahead, progress? },
 *     text { words: [[text, start, end]], final, heard, job }, error { code, message }
 * From Subling's own pages only: status, ai.download, ai.delete ← status { … }
 */
(function () {
  const api = globalThis.chrome;
  const RATE = 16000;
  const MAC_URL = 'ws://127.0.0.1:47821';
  const AHEAD = 900; // seconds of a past broadcast written ahead of where it plays

  const base = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
  // Chrome's recognizer wants a region with the language.
  const REGION = {
    en: 'en-US', es: 'es-ES', pt: 'pt-BR', 'pt-pt': 'pt-PT', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', zh: 'cmn-Hans-CN', 'zh-cn': 'cmn-Hans-CN',
    'zh-tw': 'cmn-Hant-TW', ru: 'ru-RU', nl: 'nl-NL', tr: 'tr-TR', pl: 'pl-PL', sv: 'sv-SE', vi: 'vi-VN', th: 'th-TH', id: 'id-ID', hi: 'hi-IN', da: 'da-DK', no: 'nb-NO', nb: 'nb-NO',
  };
  const locale = (l) => REGION[String(l).toLowerCase()] || REGION[base(l)] || l;
  // What Voxtral Realtime was trained on.
  const AI_LANGS = new Set(['en', 'fr', 'es', 'de', 'ru', 'zh', 'ja', 'it', 'pt', 'nl', 'ar', 'hi', 'ko']);

  const fail = (code, message) => Object.assign(new Error(message), { code });

  function pcmOf(b64) {
    const bin = atob(b64);
    const n = bin.length >> 1;
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    return out;
  }

  /** Words without times (a recognizer still making up its mind): each gets the moment it was first heard. */
  class Stamps {
    constructor(lang) {
      this.dense = /^(ja|zh|yue|th)/.test(base(lang));
      this.words = [];
    }
    /** text: all of the current stretch; now: where the listening is; from: where the stretch began. */
    of(text, now, from = 0) {
      const parts = this.dense ? [...text] : text.match(/\s*\S+/g) || [];
      const old = this.words;
      const out = parts.slice(0, old.length).map((p, i) => [p, old[i][1], old[i][2]]);
      const fresh = parts.slice(old.length);
      const each = this.dense ? 0.15 : 0.4;
      const a = Math.max(out.length ? out[out.length - 1][2] : from, now - fresh.length * each, 0);
      const step = Math.max(0.02, (now - a) / (fresh.length || 1));
      fresh.forEach((p, i) => out.push([p, a + i * step, a + (i + 1) * step]));
      return (this.words = out);
    }
    clear() {
      this.words = [];
    }
  }

  // ------------------------------------------------------------------ the Subling app on this Mac
  class MacEngine {
    constructor({ lang, live, emit }) {
      Object.assign(this, { lang, live, emit });
      this.settle = 1.2;
      this.queue = [];
      this.stamps = new Stamps(lang);
    }
    /** Is the app there, and which languages does it know? null: no app, or it can't. */
    static hello() {
      return new Promise((resolve) => {
        let ws;
        const end = (v) => {
          clearTimeout(timer);
          try {
            ws.close();
          } catch {}
          resolve(v);
        };
        const timer = setTimeout(() => end(null), 3000);
        try {
          ws = new WebSocket(MAC_URL);
        } catch {
          return end(null);
        }
        ws.onerror = () => end(null);
        ws.onopen = () => ws.send('{"type":"hello"}');
        ws.onmessage = (e) => {
          try {
            end(JSON.parse(e.data));
          } catch {
            end(null);
          }
        };
      });
    }
    start() {
      return new Promise((resolve, reject) => {
        const ws = (this.ws = new WebSocket(MAC_URL));
        ws.binaryType = 'arraybuffer';
        ws.onopen = () => ws.send(JSON.stringify({ type: 'start', lang: this.lang, live: this.live }));
        ws.onerror = () => reject(fail('mac', 'The Subling app isn’t open on this Mac.'));
        ws.onclose = () => {
          reject(fail('mac', 'The Subling app isn’t open on this Mac.'));
          if (!this.ended) this.emit({ type: 'error', code: 'mac', message: 'The Subling app closed.' });
        };
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === 'ready') {
            this.ready = true;
            this.queue.splice(0).forEach((b) => ws.send(b));
            resolve();
          } else if (m.type === 'loading') this.emit({ type: 'loading' });
          else if (m.type === 'text') this.text(m);
          else if (m.type === 'done') {
            this.ended = true;
            this.emit({ type: 'done' });
            ws.close();
          } else if (m.type === 'error') {
            this.ended = true;
            reject(fail(m.code, m.message));
            this.emit(m);
            ws.close();
          }
        };
      });
    }
    /** Apple's drafts have no times inside, and come a word at a time in a burst: the last of it is used. */
    text(m) {
      clearTimeout(this.draft);
      if (!this.live) return this.emit(m);
      if (m.final) {
        this.stamps.clear();
        return this.emit(Object.assign(m, { loose: true }));
      }
      this.draft = setTimeout(() => {
        const words = this.stamps.of(m.words.map((w) => w[0]).join(''), m.to, m.from);
        this.emit({ type: 'text', words, final: false, loose: true });
      }, 60);
    }
    push(pcm) {
      const b = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
      if (this.ready) this.ws.readyState === 1 && this.ws.send(b);
      else this.queue.push(b);
    }
    finish() {
      if (this.ws.readyState === 1) this.ws.send('{"type":"stop"}');
    }
    stop() {
      this.ended = true;
      clearTimeout(this.draft);
      this.ws && this.ws.close();
    }
  }

  // ------------------------------------------------------------------ Chrome's own recognizer
  const Recognizer = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

  class ChromeEngine {
    constructor({ lang, emit }) {
      Object.assign(this, { lang, emit });
      this.settle = 1.2;
      this.stamps = new Stamps(lang);
    }
    /** available | downloadable | downloading | unavailable */
    static async status(lang) {
      const R = Recognizer();
      if (!R || typeof R.available !== 'function') return 'unavailable';
      try {
        return await R.available({ langs: [locale(lang)], processLocally: true });
      } catch {
        return 'unavailable';
      }
    }
    async start() {
      const R = Recognizer();
      const st = R ? await ChromeEngine.status(this.lang) : 'unavailable';
      if (st === 'unavailable') throw fail('language', 'Chrome’s speech recognition doesn’t know this language.');
      // Chrome downloads it only from a click on a page of ours (ui/made-setup.js).
      if (st === 'downloading') throw fail('wait', 'Chrome is still downloading its speech pack for this language. Try again in a minute.');
      if (st !== 'available') throw fail('setup', 'Chrome needs a small speech pack for this language first.');
      if (this.ended) return;
      // The sound goes through a track of our own: one steady stream, whatever the video does.
      this.ctx = new AudioContext({ sampleRate: RATE });
      await this.ctx.resume();
      this.out = this.ctx.createMediaStreamDestination();
      this.out.channelCount = 1;
      this.next = 0;
      this.listen();
    }
    listen() {
      const R = Recognizer();
      const r = (this.rec = new R());
      r.lang = locale(this.lang);
      r.continuous = true;
      r.interimResults = true;
      r.processLocally = true;
      const began = Date.now();
      r.onresult = (e) => {
        let open = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const x = e.results[i];
          if (x.isFinal) this.text(x[0].transcript, true);
          else open += x[0].transcript;
        }
        if (open) this.text(open, false);
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        this.ended = true;
        this.emit({ type: 'error', code: e.error, message: e.error === 'language-not-supported' ? 'Chrome’s speech recognition doesn’t know this language.' : `Chrome’s speech recognition stopped (${e.error}).` });
      };
      // It ends by itself now and then: go on with a new one.
      r.onend = () => {
        if (this.rec !== r || this.ended) return;
        if (this.stamps.words.length) this.text(this.stamps.words.map((w) => w[0]).join(''), true);
        setTimeout(() => !this.ended && this.rec === r && this.listen(), Date.now() - began < 2000 ? 1500 : 50);
      };
      r.start(this.out.stream.getAudioTracks()[0]);
    }
    /** Where the recognizer is in the sound it was given (seconds). */
    heard() {
      if (!this.spans || !this.spans.length) return 0;
      const now = this.ctx.currentTime;
      while (this.spans.length > 1 && this.spans[1].at <= now) this.spans.shift();
      const s = this.spans[0];
      return s.from + Math.max(0, Math.min(s.len, now - s.at));
    }
    text(str, final) {
      const heard = this.heard();
      const words = this.stamps.of(str, Math.max(0, heard - 0.35));
      if (final) this.stamps.clear();
      this.emit({ type: 'text', words, final, heard, loose: true });
    }
    push(pcm) {
      if (!this.out) return;
      const b = this.ctx.createBuffer(1, pcm.length, RATE);
      const ch = b.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.out);
      const now = this.ctx.currentTime;
      if (this.next < now) this.next = now + 0.1; // it ran dry (a pause): a small reserve again
      s.start(this.next);
      (this.spans = this.spans || []).push({ at: this.next, from: this.given || 0, len: b.duration });
      this.given = (this.given || 0) + b.duration;
      this.next += b.duration;
    }
    finish() {
      this.stop();
      this.emit({ type: 'done' });
    }
    stop() {
      this.ended = true;
      try {
        this.rec && this.rec.abort();
      } catch {}
      if (this.ctx) this.ctx.close().catch(() => {});
    }
  }

  // ------------------------------------------------------------------ the AI model (ears-ai.js)
  const ai = {
    worker: null,
    job: null, // the engine using it: one at a time
    idle: 0,
    info: { downloaded: null, loading: false, progress: 0, error: '' },
    watchers: new Set(),
    boot() {
      clearTimeout(this.idle);
      if (this.worker) return this.worker;
      const w = (this.worker = new Worker(api.runtime.getURL('offscreen/ears-ai.js'), { type: 'module' }));
      w.postMessage({ type: 'init', mjs: api.runtime.getURL('vendor/ort/ort-asyncify.js'), wasm: api.runtime.getURL('vendor/ort/ort-asyncify.wasm') });
      w.onmessage = (e) => this.on(e.data);
      w.onerror = (e) => {
        this.on({ type: 'failed', message: e.message || 'The speech model stopped.' });
        this.drop();
      };
      return w;
    },
    on(m) {
      if (m.type === 'info') {
        Object.assign(this.info, m.info);
        this.watchers.forEach((fn) => fn());
        if (this.job && this.info.loading) this.job.emit({ type: 'loading', progress: this.info.progress });
        if (!this.job && !this.info.loading) this.rest();
      } else if (m.type === 'failed') {
        Object.assign(this.info, { loading: false, error: m.message });
        this.watchers.forEach((fn) => fn());
        if (this.job) this.job.failed(m);
      } else if (this.job && m.job === this.job.id) this.job.on(m);
    },
    /** Its memory (about 3 GB) is given back a minute after the last use. */
    rest() {
      clearTimeout(this.idle);
      this.idle = setTimeout(() => !this.job && !this.info.loading && this.drop(), 60000);
    },
    drop() {
      if (this.worker) this.worker.terminate();
      this.worker = null;
      this.info.loading = false;
    },
    async downloaded() {
      if (this.info.downloaded == null) {
        this.info.downloaded = await new Promise((r) => {
          const fn = () => this.info.downloaded != null && (this.watchers.delete(fn), r(this.info.downloaded));
          this.watchers.add(fn);
          this.boot().postMessage({ type: 'info' });
          setTimeout(() => (this.watchers.delete(fn), r(false)), 5000);
        });
        this.rest();
      }
      return this.info.downloaded;
    },
  };

  let jobs = 0;
  class AiEngine {
    constructor({ live, emit }) {
      Object.assign(this, { live, emit });
      this.settle = 0.3; // it never takes a word back
      this.id = ++jobs;
    }
    static async gpu() {
      try {
        const a = navigator.gpu && (await navigator.gpu.requestAdapter());
        return !!a && a.features.has('shader-f16');
      } catch {
        return false;
      }
    }
    async start() {
      if (!(await AiEngine.gpu())) throw fail('gpu', 'The AI model needs a graphics card Chrome can use (WebGPU).');
      if (!(await ai.downloaded())) throw fail('setup', 'The AI model isn’t downloaded yet.');
      if (ai.job) throw fail('busy', 'The AI model is already writing subtitles in another tab.');
      ai.job = this;
      return new Promise((resolve, reject) => {
        this.resolve = resolve;
        this.reject = reject;
        ai.boot().postMessage({ type: 'start', job: this.id, live: this.live });
      });
    }
    on(m) {
      if (m.type === 'ready') this.resolve();
      else this.emit(m);
    }
    failed(m) {
      this.reject(fail('ai', m.message));
      this.emit({ type: 'error', code: 'ai', message: m.message });
    }
    push(pcm) {
      const f = new Float32Array(pcm.length);
      for (let i = 0; i < f.length; i++) f[i] = pcm[i] / 32768;
      if (ai.worker) ai.worker.postMessage({ type: 'pcm', job: this.id, pcm: f }, [f.buffer]);
    }
    finish() {
      if (ai.worker) ai.worker.postMessage({ type: 'finish', job: this.id });
    }
    stop() {
      if (ai.job !== this) return;
      ai.job = null;
      if (ai.worker) ai.worker.postMessage({ type: 'stop', job: this.id });
      ai.rest();
    }
  }

  const ENGINES = { mac: MacEngine, chrome: ChromeEngine, ai: AiEngine };

  /** The engines that can do this language here, best first. */
  async function choose(lang, wanted) {
    const out = [];
    const mac = wanted === 'auto' || wanted === 'mac' ? await MacEngine.hello() : null;
    if (wanted === 'mac') {
      if (!mac) throw fail('mac', 'Open the Subling app on this Mac, then try again.');
      if (mac.why === 'macos') throw fail('macos', 'The Subling app needs macOS 26 or later to make subtitles.');
      if (!(mac.langs || []).includes(base(lang))) throw fail('language', 'Apple’s speech recognition doesn’t know this language.');
      return ['mac'];
    }
    if (wanted === 'chrome' || wanted === 'ai') return [wanted];
    if (mac && mac.ok && (mac.langs || []).includes(base(lang))) out.push('mac');
    if (AI_LANGS.has(base(lang)) && (await ai.downloaded()) && (await AiEngine.gpu())) out.push('ai');
    if ((await ChromeEngine.status(lang)) !== 'unavailable') out.push('chrome');
    if (!out.length) throw fail('setup', 'Nothing on this computer can listen to this language yet.');
    return out;
  }

  // ------------------------------------------------------------------ one video being listened to
  class Session {
    constructor(port) {
      this.port = port;
      this.run = 0;
    }
    post(m) {
      try {
        this.port.postMessage(m);
      } catch {}
    }
    async start(m) {
      this.stop();
      const run = ++this.run;
      const live = () => run === this.run;
      this.lang = String(m.lang || '').slice(0, 12);
      const wanted = ENGINES[m.engine] ? m.engine : 'auto';
      this.post({ type: 'state', phase: 'starting' });
      let last = null;
      try {
        const list = await choose(this.lang, wanted);
        for (const name of list) {
          if (!live()) return;
          try {
            const vod = m.vod && name !== 'chrome' ? await this.openVod(m.vod) : null; // Chrome's only listens at playing speed
            if (!live()) return;
            if (vod) await this.ahead(name, vod, +m.vod.at || 0, live);
            else {
              await this.listen(name, live);
              if (m.livehead && live()) this.head = new globalThis.SL.TwitchLive.Head(this, name, String(m.livehead.channel), live); // twitch-live.js
            }
            return;
          } catch (e) {
            last = e; // the next one may do
            if (this.engine) this.engine.stop();
            this.engine = null;
          }
        }
        throw last;
      } catch (e) {
        if (live()) this.post({ type: 'error', code: (e && e.code) || 'failed', message: (e && e.message) || String(e) });
      }
    }
    async openVod(v) {
      try {
        return await globalThis.SL.TwitchVod.open(String(v.id));
      } catch {
        return null; // subscribers only, say: listen while it plays instead
      }
    }
    make(name, live, isLive, job, at) {
      const engine = new ENGINES[name]({
        lang: this.lang,
        live: isLive,
        emit: (x) => {
          if (!live() || this.engine !== engine) return;
          if (x.type === 'loading') return this.post({ type: 'state', phase: 'loading', engine: name, progress: x.progress });
          if (x.type === 'text') {
            const words = at ? x.words.map(([t, a, b]) => [t, a + at, b + at]) : x.words;
            const heard = (x.heard != null ? x.heard : isLive ? this.given : x.to || 0) + at;
            this.doneTo = Math.max(this.doneTo || 0, heard);
            return this.post({ type: 'text', words, final: !!x.final, loose: !!x.loose, heard, job });
          }
          if (x.type === 'done') return this.onDone && this.onDone();
          if (x.type === 'error') {
            this.post({ type: 'error', code: x.code, message: x.message });
            this.stop();
          }
          if (x.type === 'behind') this.post({ type: 'state', phase: 'listening', engine: name, settle: engine.settle, behind: true });
        },
      });
      this.engine = engine;
      return engine;
    }
    async listen(name, live) {
      this.given = 0;
      this.vod = null;
      const engine = this.make(name, live, true, 0, 0);
      await engine.start();
      if (live()) this.post({ type: 'state', phase: 'listening', engine: name, settle: engine.settle, ahead: false });
    }
    /** d: the page's sound (base64), or with `ahead` what twitch-live.js read (samples). */
    pcm(d, ahead) {
      if (!this.engine || this.vod || (!ahead && this.head && this.head.ahead)) return;
      const p = ahead ? d : pcmOf(d);
      this.given += p.length / RATE;
      this.engine.push(p);
    }

    /** A past broadcast: its sound is read from Twitch ahead of the video. */
    async ahead(name, vod, at, live) {
      this.vod = vod;
      this.name = name;
      this.at = at;
      this.covered = this.covered && this.coveredId === vod.id ? this.covered : [];
      this.coveredId = vod.id;
      await this.reach(at, live);
    }
    /** Start writing at `t` (or at the first moment after it that isn't written yet). */
    async reach(t, live) {
      const vod = this.vod;
      for (const [a, b] of this.covered) if (t >= a - 1 && t < b - 2) t = b;
      let i = vod.segments.findIndex((s) => s.t + s.d > t);
      if (i < 0) return this.post({ type: 'state', phase: 'done', engine: this.name, ahead: true });
      const from = vod.segments[i].t;
      if (this.engine) this.engine.stop();
      const job = ++jobs;
      this.doneTo = from;
      this.from = from;
      this.job = job;
      const engine = this.make(this.name, live, false, job, from);
      const mine = () => live() && this.engine === engine;
      this.onDone = () => {
        this.cover(from, this.sent);
        this.post({ type: 'state', phase: 'done', engine: this.name, ahead: true, settle: engine.settle });
      };
      await engine.start();
      if (!mine()) return;
      this.post({ type: 'state', phase: 'listening', engine: this.name, settle: 0, ahead: true });
      this.sent = from;
      (async () => {
        // A stretch written before ends this one (a jump back, say).
        const end = Math.min(...this.covered.filter(([a]) => a > from).map(([a]) => a), Infinity);
        for (; i < vod.segments.length && mine(); i++) {
          const s = vod.segments[i];
          if (s.t >= end) break;
          while (mine() && (s.t > this.at + AHEAD || s.t > this.doneTo + 120)) await new Promise((r) => setTimeout(r, 500));
          if (!mine()) return;
          const pcm = await vod.pcm(s);
          if (!mine()) return;
          engine.push(pcm);
          this.sent = s.t + s.d;
          this.cover(from, this.doneTo);
        }
        if (mine()) engine.finish();
      })().catch((e) => mine() && (this.post({ type: 'error', code: 'sound', message: 'Twitch stopped sending this broadcast’s sound.' }), this.stop(), e));
    }
    cover(a, b) {
      if (!(b > a)) return;
      const all = this.covered.concat([[a, b]]).sort((x, y) => x[0] - y[0]);
      this.covered = all.reduce((o, r) => {
        const l = o[o.length - 1];
        if (l && r[0] <= l[1] + 1) l[1] = Math.max(l[1], r[1]);
        else o.push(r.slice());
        return o;
      }, []);
    }
    /** Where the past broadcast is playing now. */
    where(t) {
      if (!this.vod || !isFinite(t)) return;
      this.at = t;
      const inside = this.engine && t >= this.from - 1 && t < (this.sent || 0) + 40;
      if (inside) return;
      // A stretch written before: carry on from its end in good time.
      const done = this.covered.find(([a, b]) => t >= a - 1 && t < b - 2);
      if (done && done[1] - t > 120) return;
      if (done) t = done[1];
      const run = this.run;
      this.reach(t, () => run === this.run).catch((e) => run === this.run && this.post({ type: 'error', code: e.code || 'failed', message: e.message }));
    }
    stop() {
      this.run++;
      if (this.head) this.head.stop();
      this.head = null;
      if (this.engine) this.engine.stop();
      this.engine = null;
      this.onDone = null;
    }
  }

  // ------------------------------------------------------------------ ports
  const own = api.runtime.getURL('');
  api.runtime.onConnect.addListener((port) => {
    if (port.name !== 'subling-ears' || !port.sender || port.sender.id !== api.runtime.id) return;
    const page = typeof port.sender.url === 'string' && port.sender.url.startsWith(own); // Subling's own page
    const s = new Session(port);
    let lang = '';
    const status = async () => {
      const [mac, chrome, gpu] = await Promise.all([MacEngine.hello(), ChromeEngine.status(lang || 'es'), AiEngine.gpu(), ai.downloaded()]);
      s.post({
        type: 'status',
        lang,
        chromeLang: locale(lang),
        mac: { open: !!mac, ok: !!(mac && mac.ok), why: (mac && mac.why) || '', knows: !!(mac && (mac.langs || []).includes(base(lang))) },
        chrome,
        ai: Object.assign({ gpu, knows: AI_LANGS.has(base(lang)) }, ai.info),
      });
    };
    const watch = () => s.post({ type: 'ai', ai: ai.info });
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (m.type === 'start') s.start(m);
      else if (m.type === 'pcm' && typeof m.d === 'string') s.pcm(m.d);
      else if (m.type === 'at') s.where(+m.t);
      else if (m.type === 'probe' && typeof m.d === 'string') s.head && s.head.probe(+m.v, pcmOf(m.d), m.m);
      else if (m.type === 'rest') s.head && s.head.rest();
      else if (m.type === 'stop') s.stop();
      else if (!page) return; // a web page can't start a download or delete the model
      else if (m.type === 'status') {
        lang = m.lang;
        ai.watchers.add(watch);
        status();
      } else if (m.type === 'ai.download') ai.boot().postMessage({ type: 'download' });
      else if (m.type === 'ai.cancel' || m.type === 'ai.delete') {
        ai.drop();
        ai.boot().postMessage({ type: m.type === 'ai.delete' ? 'delete' : 'info' });
        ai.rest();
      }
    });
    port.onDisconnect.addListener(() => {
      s.stop();
      ai.watchers.delete(watch);
    });
  });
})();
