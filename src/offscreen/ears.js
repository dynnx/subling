/* Subling — listens to a video and writes its subtitles (docs/MADE-SUBTITLES.md), in the offscreen
 * document (Chrome only). A content script opens a port, sends the video's sound, and gets words back
 * with their times. Three engines, all free and all on this computer:
 *   mac     the Subling app on this Mac (Apple's speech recognition), over a local WebSocket
 *   chrome  Chrome's own on-device speech recognition (a small language pack, downloaded once)
 *   ai      a speech model (Voxtral Realtime) run on the graphics card by ears-ai.js (2.8 GB, downloaded once)
 *
 * Port 'subling-ears', from a page with a video:
 *   → start { lang, engine: auto|mac|chrome|ai, vod?: { id, at }, hints?: [words to expect], second?: bool,
 *     voices?: bool }, pcm { d: base64 16 kHz mono int16 }, at { t } (where a past broadcast is playing),
 *     hints { hints }, stop, and for a live stream held back (twitch-live.js): start's livehead { channel },
 *     probe { v, m, d } (what the video plays), rest
 *   ← state { phase: starting|loading|listening|waiting|done, engine, settle, ahead, progress?, switched?,
 *     code?, message? }, note { code: pair|behind, message } (said, the subtitles go on), text { words: [[text, start, end]], final, heard, job }, error { code, message },
 *     fix { start, end, text, words, job } (a finished stretch, heard again by the AI model: second.js),
 *     voice { start, end, id } (who is speaking: voices.js)
 *   Times are seconds of sound since the first pcm, or the broadcast's own time (state's ahead).
 *   switched: 'mac': the Subling app went away and this engine goes on; waiting, code 'mac': nothing
 *   else can, it starts as soon as the app is open.
 * From Subling's own pages only: status, mac, ai.download, ai.delete ← status { … }, mac { … }
 */
(function () {
  const api = globalThis.chrome;
  const RATE = 16000;
  const { Recent, handover, rank, simplified, oneStop, hints: cleanHints } = globalThis.SL.EarsParts;
  const AHEAD = 900; // seconds of a past broadcast written ahead of where it plays
  const LEAD = 3; // written seconds left when an engine that only listens along has to start
  // Milliseconds (shorter in the tests).
  const T = {
    back: 15000, // between two looks for the app while another engine does its work
    wait: 2500, // the same while nothing else can
    give: 600000, // how long to wait for it like that
    ping: 3000, // the app is asked for a sign of life this often; two without one: it is gone
    ready: 20000, // for the app to be ready to listen
    pause: 25000, // for a pause in speech, to go back to the app
    drain: 3000, // for the last words of the engine before it
  };
  // How many seconds of sound an engine that takes over can catch up (Chrome's listens at playing speed).
  const REACH = { mac: 30, ai: 25, chrome: 10 };
  /** The app's address. The tests put another one in this page's own storage (no web page can). */
  const macUrl = () => {
    try {
      const u = localStorage.getItem('ears.macUrl') || '';
      if (/^ws:\/\/127\.0\.0\.1:\d+$/.test(u)) return u;
    } catch {}
    return 'ws://127.0.0.1:47821';
  };
  /** The pairing key the Subling app gave this browser (EarsPairing.swift), kept in this page's own storage. */
  const PAIR = 'ears.token';
  const macToken = (t) => {
    try {
      if (t === undefined) return localStorage.getItem(PAIR) || '';
      if (t) localStorage.setItem(PAIR, t);
      else localStorage.removeItem(PAIR);
    } catch {}
    return t || '';
  };
  const PAIR_HELP = 'Pair this browser with Subling: in Subling’s menu on the Mac, choose “Pair a Browser…”, then try again.';
  const BEHIND = 'Your Mac fell behind the sound, so Subling started that part again. Closing busy apps can help.';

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
    constructor({ lang, live, hints = [], emit }) {
      Object.assign(this, { lang, live, emit });
      this.words = hints;
      this.settle = 1.2;
      this.queue = [];
      this.stamps = new Stamps(lang);
    }
    /** Is the app there, and which languages does it know? null: no app, or it can't.
     *  With no key yet, it asks to pair: the first browser pairs by itself, others after "Pair a Browser…".
     *  An older app takes no notice of either and answers as before. */
    static async hello() {
      const token = macToken();
      const m = await MacEngine.ask(token ? { type: 'hello', token } : { type: 'hello', pair: true });
      if (m && m.token) macToken(m.token);
      if (m && token && m.paired === false) {
        // The app forgot this browser ("Forget Browsers"): ask again, once.
        macToken('');
        const again = await MacEngine.ask({ type: 'hello', pair: true });
        if (again && again.token) macToken(again.token);
        return again;
      }
      return m;
    }
    static ask(msg) {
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
          ws = new WebSocket(macUrl());
        } catch {
          return end(null);
        }
        ws.onerror = () => end(null);
        ws.onopen = () => ws.send(JSON.stringify(msg));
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
        const ws = (this.ws = new WebSocket(macUrl()));
        ws.binaryType = 'arraybuffer';
        const gone = (message) => {
          const told = this.ended;
          this.stop();
          reject(fail('mac', message));
          if (!told) this.emit({ type: 'error', code: 'mac', message });
        };
        const token = macToken();
        ws.onopen = () => ws.send(JSON.stringify(Object.assign({ type: 'start', lang: this.lang, live: this.live, hints: this.words }, token ? { token } : {})));
        ws.onclose = ws.onerror = () => gone(this.ready ? 'The Subling app closed.' : 'The Subling app isn’t open on this Mac.');
        // An app that hangs keeps its connection: ask for a sign of life now and then. Counted in
        // turns, not by the clock, so a Mac that slept isn't taken for an app that hung.
        let still = 0;
        this.timer = setInterval(() => {
          if (++still > 2) return gone('The Subling app doesn’t answer.');
          if (ws.readyState === 1) ws.send('{"type":"hello"}');
        }, T.ping);
        let slow = setTimeout(() => gone('The Subling app doesn’t answer.'), T.ready);
        ws.onmessage = (e) => {
          still = 0;
          let m;
          try {
            m = JSON.parse(e.data);
          } catch {
            return;
          }
          if (m.type === 'ready' || m.type === 'loading' || m.type === 'error') clearTimeout(slow);
          if (m.type === 'ready') {
            this.ready = true;
            this.queue.splice(0).forEach((b) => ws.send(b));
            resolve();
          } else if (m.type === 'loading') this.emit({ type: 'loading' });
          else if (m.type === 'text') this.text(m);
          else if (m.type === 'done') {
            this.stop();
            this.emit({ type: 'done' });
          } else if (m.type === 'error') {
            if (m.code === 'pair') {
              if (token) macToken(''); // a key the app no longer knows
              m = Object.assign({}, m, { message: PAIR_HELP });
            } else if (m.code === 'behind') m = Object.assign({}, m, { message: BEHIND });
            this.stop();
            reject(fail(m.code, m.message));
            this.emit(m);
          }
        };
        this.clear = () => {
          clearInterval(this.timer);
          clearTimeout(slow);
        };
      });
    }
    /** Words to expect from now on (an older app takes no notice). */
    hints(words) {
      this.words = words;
      if (this.ready && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'hints', hints: words }));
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
      if (!this.ws) return;
      this.clear();
      this.ws.onclose = this.ws.onerror = null;
      this.ws.close();
    }
  }

  // ------------------------------------------------------------------ Chrome's own recognizer
  const Recognizer = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

  class ChromeEngine {
    constructor({ lang, hints = [], emit }) {
      Object.assign(this, { lang, emit });
      this.words = hints;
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
      if ('unspokenPunctuation' in r) r.unspokenPunctuation = true; // full stops and capitals, where Chrome can
      this.expect(r);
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
        if (e.error === 'no-speech' || e.error === 'aborted' || this.rec !== r) return;
        if (e.error === 'phrases-not-supported') {
          // This language's pack takes no hints: listen without them.
          ChromeEngine.deaf.add(r.lang);
          this.rec = null;
          setTimeout(() => !this.ended && !this.rec && this.listen(), 50);
          return;
        }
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
    /** Words to expect (Chrome 142 or later; French takes them without hearing any better for it, so far). */
    expect(r) {
      const P = globalThis.SpeechRecognitionPhrase;
      if (!this.words.length || !P || !('phrases' in r) || ChromeEngine.deaf.has(r.lang)) return;
      try {
        r.phrases = this.words.map((w) => new P(w, 2));
      } catch {}
    }
    hints(words) {
      this.words = words;
      if (this.rec) this.expect(this.rec); // where a running one doesn't take them, the next one does
    }
    /** Where the recognizer is in the sound it was given (seconds). */
    heard() {
      if (!this.spans || !this.spans.length) return 0;
      const now = this.ctx.currentTime;
      while (this.spans.length > 1 && this.spans[1].at <= now) this.spans.shift();
      const s = this.spans[0];
      return s.from + Math.max(0, Math.min(s.len, (now - s.at) * s.rate));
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
      const from = this.given || 0;
      this.given = from + b.duration;
      if (this.next < now) this.next = now + 0.1; // it ran dry (a pause): a small reserve again
      // Behind (it took over from another engine): a little faster, and without the silences.
      const late = this.next - now > 1;
      if (late && b.duration < 1 && !pcm.some((x) => x > 160 || x < -160)) return;
      const rate = (s.playbackRate.value = late ? 1.2 : 1);
      s.start(this.next);
      (this.spans = this.spans || []).push({ at: this.next, from, len: b.duration, rate });
      this.next += b.duration / rate;
    }
    finish() {
      this.stop();
      this.emit({ type: 'done' });
    }
    /** Some silence, so the last words come out (the same in every engine another one follows). */
    drain() {
      this.push(new Int16Array(1.5 * RATE));
    }
    stop() {
      this.ended = true;
      try {
        this.rec && this.rec.abort();
      } catch {}
      if (this.ctx) this.ctx.close().catch(() => {});
    }
  }

  ChromeEngine.deaf = new Set(); // locales whose pack takes no hints

  // ------------------------------------------------------------------ the AI model (ears-ai.js)
  let jobs = 0;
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
    /** One finished stretch of sound → its words, when nobody else needs the model (second.js). */
    once(pcm) {
      if (this.job || this.info.loading) return Promise.reject(fail('busy', 'The AI model is busy.'));
      return new Promise((resolve, reject) => {
        const id = ++jobs;
        const words = [];
        const end = (fn, v) => {
          clearTimeout(timer);
          if (this.job === job) this.job = null;
          this.rest();
          fn(v);
        };
        const job = (this.job = {
          id,
          second: true,
          emit() {},
          on: (m) => {
            if (m.type === 'text' && m.final) words.push(...oneStop(m.words));
            else if (m.type === 'done') end(resolve, words);
          },
          failed: (m) => end(reject, fail('ai', m.message)),
          stop: () => {
            if (this.worker) this.worker.postMessage({ type: 'stop', job: id });
            end(reject, fail('busy', 'The AI model is busy.'));
          },
        });
        const timer = setTimeout(() => job.stop(), 120000);
        const w = this.boot();
        w.postMessage({ type: 'start', job: id, live: false });
        const f = Float32Array.from(pcm, (x) => x / 32768);
        w.postMessage({ type: 'pcm', job: id, pcm: f }, [f.buffer]);
        w.postMessage({ type: 'finish', job: id });
      });
    },
  };

  /** The battery is left alone: the second pass waits for the charger. */
  let battery = null;
  async function charging() {
    try {
      if (!battery) battery = navigator.getBattery ? await navigator.getBattery() : { charging: true };
      return battery.charging;
    } catch {
      return true;
    }
  }

  class AiEngine {
    constructor({ lang, live, emit }) {
      Object.assign(this, { lang, live, emit });
      this.settle = 0.3; // it never takes a word back
      this.whole = true; // it has to know at once how much there is to catch up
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
      if (ai.job && ai.job.second) ai.job.stop(); // live subtitles go before corrections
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
      else this.emit(m.type === 'text' ? Object.assign(m, { words: simplified(m.final ? oneStop(m.words) : m.words, this.lang) }) : m);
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
    drain() {
      this.finish();
    }
    stop() {
      if (ai.job !== this) return;
      ai.job = null;
      if (ai.worker) ai.worker.postMessage({ type: 'stop', job: this.id });
      ai.rest();
    }
  }

  const ENGINES = { mac: MacEngine, chrome: ChromeEngine, ai: AiEngine };

  const onMac = () => {
    const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    return /mac/i.test(p);
  };
  /** What is there for this language: see EarsParts.rank. */
  async function look(lang, mac = true) {
    const [m, a, c] = await Promise.all([
      mac ? MacEngine.hello() : null,
      AI_LANGS.has(base(lang)) ? ai.downloaded().then((d) => d && AiEngine.gpu()) : false,
      ChromeEngine.status(lang),
    ]);
    // The languages the app knew: when it isn't open next time, it is worth opening.
    if (m && m.ok) {
      try {
        localStorage.setItem('ears.mac', (m.langs || []).join());
      } catch {}
    }
    return { mac: m, ai: a, chrome: c };
  }
  const macKnew = (lang) => {
    try {
      return onMac() && (localStorage.getItem('ears.mac') || '').split(',').includes(base(lang));
    } catch {
      return false;
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // What the tests replace.
  const X = { look, hello: () => MacEngine.hello(), onMac, macKnew };

  // ------------------------------------------------------------------ one video being listened to
  class Session {
    constructor(port) {
      this.port = port;
      this.turn = 0;
    }
    post(m) {
      try {
        this.port.postMessage(m);
      } catch {}
    }
    /** A new decision about what listens: whatever was being decided before is off. */
    fresh() {
      const turn = ++this.turn;
      return () => turn === this.turn;
    }
    async start(m) {
      this.stop();
      const live = this.fresh();
      this.lang = String(m.lang || '').slice(0, 12);
      this.dense = /^(ja|zh|yue|th)/.test(base(this.lang));
      this.wanted = ENGINES[m.engine] ? m.engine : 'auto';
      this.broadcast = m.vod ? { id: String(m.vod.id), open: null } : null;
      this.at = m.vod ? +m.vod.at || 0 : 0;
      this.hints = cleanHints(m.hints);
      this.recent = new Recent();
      this.resume = null; // where the next engine starts, when it takes over
      this.draft = null; // what the engine wrote last and may still change
      this.finalTo = 0; // the sound up to here is written for good
      this.covered = [];
      this.trouble = {}; // when each engine last stopped by itself
      this.back = setInterval(() => this.toMac(), T.back);
      if (m.second === true && globalThis.SL.SecondPass) this.second = this.pass();
      if (m.voices === true && globalThis.SL.Voices) this.voices = new globalThis.SL.Voices({ post: (v) => this.post(Object.assign({ type: 'voice' }, v)) });
      if (m.livehead && !m.vod) this.head = new globalThis.SL.TwitchLive.Head(this, String(m.livehead.channel)); // its sound is read ahead
      this.post({ type: 'state', phase: 'starting' });
      try {
        if (this.wanted === 'chrome' || this.wanted === 'ai') return await this.begin(this.wanted, live);
        const f = await X.look(this.lang);
        if (!live()) return;
        if (this.wanted === 'mac' && f.mac) {
          if (f.mac.why === 'macos') throw fail('macos', 'The Subling app needs macOS 26 or later to make subtitles.');
          if (!(f.mac.langs || []).includes(base(this.lang))) throw fail('language', 'Apple’s speech recognition doesn’t know this language.');
        }
        const list = rank(f, this.lang, this.wanted === 'mac');
        const why = this.wanted === 'mac' ? fail('mac', 'Open the Subling app on this Mac, then try again.') : fail('setup', 'Nothing on this computer can listen to this language yet.');
        await this.go(list, live, this.wanted === 'mac' && !f.mac, why);
      } catch (e) {
        this.give(e, live);
      }
    }
    /** Something to tell that doesn't stop the subtitles: not paired, or the app fell behind and started again. */
    note(e) {
      this.post({ type: 'note', code: e.code, message: e.message });
    }
    give(e, live) {
      if (!live()) return;
      this.post({ type: 'error', code: (e && e.code) || 'failed', message: (e && e.message) || String(e) });
      this.stop();
    }
    /** The first engine of the list that works. With none: wait for the app, if that can help. */
    async go(list, live, away, why) {
      for (const name of list) {
        try {
          await this.begin(name, live, away && name !== 'mac');
          return;
        } catch (e) {
          if (!live()) return;
          if (e.code === 'pair') this.note(e); // said even if another engine goes on
          why = e; // the next one may do
          if (name === 'mac' && e.code === 'mac') away = true;
        }
      }
      if (away || ((why.code === 'setup' || why.code === 'mac') && this.wanted === 'auto' && X.macKnew(this.lang))) return this.wait(live);
      throw why;
    }
    async begin(name, live, away) {
      const vod = this.broadcast && name !== 'chrome' ? await this.openVod() : null; // Chrome's only listens at playing speed
      if (!live()) return;
      try {
        if (vod) await this.ahead(name, vod, this.at, live, away);
        else await this.listen(name, live, away);
      } catch (e) {
        if (live()) this.quit();
        throw e;
      }
    }
    /** Nothing can listen before the app is open: keep looking for it. */
    async wait(live) {
      this.post({ type: 'state', phase: 'waiting', engine: 'mac', code: 'mac', message: 'Open the Subling app on this Mac. The subtitles start by themselves.' });
      for (const end = Date.now() + T.give; Date.now() < end; ) {
        await sleep(T.wait);
        if (!live()) return;
        const f = await X.look(this.lang);
        if (!live()) return;
        for (const name of rank(f, this.lang, true)) {
          try {
            return await this.begin(name, live, name !== 'mac');
          } catch {
            if (!live()) return;
          }
        }
      }
      throw fail('mac', 'Open the Subling app on this Mac, then try again.');
    }
    /** The engine at work stopped by itself: another one goes on where it was. */
    async lost(name, e) {
      const live = this.fresh();
      this.keep();
      this.quit();
      if (e.code === 'behind') this.note(e);
      const now = Date.now();
      const again = now - (this.trouble[name] || -1e9) < 60000;
      this.trouble[name] = now;
      if (this.wanted === 'chrome' || this.wanted === 'ai') return this.give(e, live);
      try {
        const gone = name === 'mac' && e.code === 'mac'; // no need to ask it: if it comes back, toMac() sees it
        let f = await X.look(this.lang, !gone);
        if (!live()) return;
        if (gone && this.vod && !f.ai) {
          // Lines are written well ahead: no need for anything that only listens along until they run out.
          if (await this.spare(live)) return void (await this.begin('mac', live));
          if (!live()) return;
          f = await X.look(this.lang, false);
          if (!live()) return;
        }
        // The same one again only if it is there after all, and hasn't just failed twice.
        const list = rank(f, this.lang, true).filter((n) => n !== name || !again);
        await this.go(list.filter((n) => n !== name).concat(list.filter((n) => n === name)), live, gone, e);
      } catch (x) {
        this.give(x, live);
      }
    }
    /** A past broadcast with lines ahead and the app gone: wait for it as long as they last. → true: it is back. */
    async spare(live) {
      const left = () => Math.max(0, ...this.covered.filter(([a, b]) => this.at >= a - 1 && this.at < b).map(([, b]) => b - this.at));
      for (let n = 0; live() && left() > LEAD; n++) {
        await sleep(Math.min(500, T.wait));
        if (n % 5 || !live()) continue;
        const m = await X.hello();
        if (live() && rank({ mac: m }, this.lang).length) return true;
      }
      return false;
    }
    /** What the engine at work wrote so far is kept, and the next one starts after it. */
    keep() {
      if (this.vod) {
        this.cover(this.from, this.finalTo);
        return this.uncover(this.finalTo);
      }
      const now = this.recent.now;
      const h = handover({ draft: this.draft || [], finalTo: this.finalTo, now, reach: 30, dense: this.dense });
      if (h.words.length) this.wrote({ words: h.words, final: true, loose: this.loose, heard: now });
      this.draft = null;
      this.resume = h.from;
    }
    quit() {
      if (this.engine) this.engine.stop();
      this.engine = null;
      this.onDone = null;
    }
    /** The app is there again: go back to it, at a pause in speech. */
    async toMac() {
      if (this.looking || !this.engine || !this.name || this.name === 'mac' || !(this.wanted === 'mac' || this.wanted === 'auto') || !X.onMac()) return;
      if (Date.now() - (this.trouble.mac || -1e9) < T.back * 0.8) return;
      const turn = this.turn;
      const same = () => turn === this.turn;
      this.looking = true;
      let next = null;
      try {
        const m = await X.hello();
        if (!same() || !rank({ mac: m }, this.lang).length) return;
        if (this.broadcast && (await this.openVod())) {
          if (!same()) return;
          // Read ahead again. Where the video is now, about: the page tells in a moment.
          if (!this.vod) this.at += this.recent.now - this.since;
          const live = this.fresh();
          this.keep();
          this.quit();
          return void (await this.begin('mac', live).catch((e) => live() && this.lost('mac', e)));
        }
        if (!same()) return;
        let gone = false;
        next = this.make('mac', true, 0, 0, () => (gone = true));
        await next.start();
        for (const end = Date.now() + T.pause; Date.now() < end && same() && !gone && !this.recent.quiet(); ) await sleep(120);
        if (!same() || gone) return;
        // The engine before it finishes its last words; the sound from here on is the app's.
        const old = this.engine;
        const pause = this.recent.quiet();
        const at = this.recent.now;
        old.fed = false;
        const final = new Promise((r) => (this.onFinal = r));
        old.drain();
        const ended = await Promise.race([final.then(() => true), sleep(T.drain)]);
        this.onFinal = null;
        if (!same()) return;
        if (gone) return void this.feed(old, at);
        this.fresh();
        this.keep();
        if (pause && ended) this.resume = Math.max(0, at - 0.25);
        this.quit();
        this.engine = next;
        next = null;
        this.take('mac');
      } catch {
        // Not yet, then.
      } finally {
        if (next) next.stop();
        this.looking = false;
      }
    }
    async openVod() {
      const b = this.broadcast;
      if (!b.open) b.open = globalThis.SL.TwitchVod.open(b.id).catch(() => null); // subscribers only, say: listen while it plays instead
      return b.open;
    }
    /** gone: what to do when it stops before it is the one at work. */
    make(name, isLive, job, at, gone) {
      const engine = new ENGINES[name]({
        lang: this.lang,
        live: isLive,
        hints: this.hints,
        emit: (x) => {
          if (this.engine !== engine) return x.type === 'error' && gone && gone();
          if (x.type === 'loading') return this.post({ type: 'state', phase: 'loading', engine: name, progress: x.progress });
          if (x.type === 'text') {
            const from = isLive ? engine.at || 0 : at;
            const words = from ? x.words.map(([t, a, b]) => [t, a + from, b + from]) : x.words;
            const heard = x.heard != null ? x.heard + from : isLive ? this.recent.now : (x.to || 0) + from;
            return this.wrote({ words, final: !!x.final, loose: !!x.loose, heard, job });
          }
          if (x.type === 'done') return this.onDone && this.onDone();
          if (x.type === 'error') return engine.up && this.lost(name, fail(x.code, x.message)); // before that, start() says so
          if (x.type === 'behind') this.post({ type: 'state', phase: 'listening', engine: name, settle: engine.settle, behind: true });
        },
      });
      return engine;
    }
    wrote({ words, final, loose, heard, job = 0 }) {
      this.doneTo = Math.max(this.doneTo || 0, heard);
      this.loose = loose;
      if (final) {
        if (words.length) this.finalTo = Math.max(this.finalTo, words[words.length - 1][2]);
        this.draft = null;
        if (this.second && !this.vod && this.name !== 'ai') this.second.add(words, job);
      } else this.draft = words;
      this.post({ type: 'text', words, final, loose, heard, job });
      if (this.voices) this.voices.words(words, heard, loose && !final);
      if (final && this.onFinal) this.onFinal();
    }
    /** Listen while the video plays. */
    async listen(name, live, away) {
      if (this.vod) {
        // It was read ahead: from here on the times are those of the sound the page sends.
        this.vod = this.resume = null;
        this.finalTo = this.recent.now;
      }
      const engine = (this.engine = this.make(name, true, 0, 0));
      await engine.start();
      if (!live()) return engine.stop();
      this.take(name, away);
    }
    /** this.engine is ready: it gets the sound from where the last one stopped. */
    take(name, away) {
      const engine = this.engine;
      const now = this.recent.now;
      this.name = name;
      this.since = now;
      engine.up = true;
      engine.at = this.resume == null ? now : Math.min(now, Math.max(this.resume, this.recent.from, now - REACH[name]));
      this.feed(engine, engine.at);
      this.post(Object.assign({ type: 'state', phase: 'listening', engine: name, settle: engine.settle, ahead: false }, this.head && this.head.place, away ? { switched: 'mac' } : {}));
    }
    /** The sound heard since `from`, then all that comes. */
    feed(engine, from) {
      const all = this.recent.slice(from, this.recent.now);
      const step = engine.whole ? all.length : 2048;
      for (let i = 0; i < all.length; i += step) engine.push(all.subarray(i, i + step));
      engine.fed = true;
    }
    pcm(d) {
      if (this.recent && !(this.head && this.head.ahead)) this.hear(pcmOf(d));
    }
    /**
     * Another sound from here on: the stream's own, read ahead (twitch-live.js), or the page's again.
     * Its clock begins at `from`; `pcm` is what there is of it already.
     */
    async change(from, pcm) {
      const name = this.name;
      const live = this.fresh();
      this.keep();
      this.quit();
      this.recent = new Recent();
      this.recent.end = Math.round(from * RATE);
      this.resume = this.finalTo = this.doneTo = from;
      if (this.second) {
        this.second.stop();
        this.second = this.pass();
      }
      if (pcm) this.hear(pcm);
      await this.listen(name, live).catch((e) => live() && this.lost(name, e));
    }
    hear(p) {
      const at = this.recent.now;
      this.recent.push(p); // counted whatever happens: the page counts too
      if (this.vod) return;
      if (this.voices) this.voices.sound(p, at);
      if (this.engine && this.engine.fed) this.engine.push(p);
    }
    expect(list) {
      this.hints = cleanHints(list);
      if (this.engine && this.engine.hints) this.engine.hints(this.hints);
    }
    /** The AI model hears finished stretches again (second.js), while nobody else needs it. */
    pass() {
      return new globalThis.SL.SecondPass({
        lang: this.lang,
        sound: (a, b) => (a >= this.recent.from - 0.01 ? this.recent.slice(a, b) : null),
        now: () => this.recent.now,
        can: async () => AI_LANGS.has(base(this.lang)) && this.name !== 'ai' && !ai.job && !ai.info.loading && (await ai.downloaded()) && (await AiEngine.gpu()) && charging(),
        hear: async (pcm) => simplified(await ai.once(pcm), this.lang),
        hints: () => this.hints || [],
        post: (m) => this.post(Object.assign({ type: 'fix' }, m)),
      });
    }

    /** A past broadcast: its sound is read from Twitch ahead of the video. */
    async ahead(name, vod, at, live, away) {
      this.vod = vod;
      this.name = name;
      this.at = at;
      await this.reach(at, live, away);
    }
    /** Start writing at `t` (or at the first moment after it that isn't written yet). */
    async reach(t, live, away) {
      const vod = this.vod;
      for (const [a, b] of this.covered) if (t >= a - 1 && t < b - 2) t = b;
      let i = vod.segments.findIndex((s) => s.t + s.d > t);
      if (i < 0) return this.post({ type: 'state', phase: 'done', engine: this.name, ahead: true });
      const from = vod.segments[i].t;
      if (this.engine) this.engine.stop();
      const job = ++jobs;
      this.doneTo = from;
      this.finalTo = from;
      this.draft = null;
      this.from = from;
      this.job = job;
      const engine = (this.engine = this.make(this.name, false, job, from));
      const mine = () => live() && this.engine === engine;
      this.onDone = () => {
        this.cover(from, this.sent);
        this.post({ type: 'state', phase: 'done', engine: this.name, ahead: true, settle: engine.settle });
      };
      await engine.start();
      if (!mine()) return;
      engine.up = true;
      this.post(Object.assign({ type: 'state', phase: 'listening', engine: this.name, settle: 0, ahead: true }, away ? { switched: 'mac' } : {}));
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
          if (this.voices) this.voices.sound(pcm, s.t);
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
    /** What was written after `t` in this stretch wasn't finished: it is written again. */
    uncover(t) {
      this.covered = this.covered.map(([a, b]) => (a <= t && t < b ? [a, t] : [a, b])).filter(([a, b]) => b - a > 0.5);
    }
    /** Where the past broadcast is playing now. */
    where(t) {
      if (!isFinite(t)) return;
      if (this.vod) this.at = t;
      if (!this.vod || !this.engine) return;
      const inside = this.engine && t >= this.from - 1 && t < (this.sent || 0) + 40;
      if (inside) return;
      // A stretch written before: carry on from its end in good time.
      const done = this.covered.find(([a, b]) => t >= a - 1 && t < b - 2);
      if (done && done[1] - t > 120) return;
      if (done) t = done[1];
      const live = this.fresh();
      this.reach(t, live).catch((e) => live() && this.lost(this.name, e));
    }
    stop() {
      this.turn++;
      clearInterval(this.back);
      if (this.head) this.head.stop();
      this.head = null;
      this.quit();
      if (this.second) this.second.stop();
      if (this.voices) this.voices.stop();
      this.second = this.voices = this.vod = this.name = this.recent = null;
    }
  }

  // ------------------------------------------------------------------ ports
  const own = api.runtime.getURL('');
  api.runtime.onConnect.addListener((port) => {
    if (port.name !== 'subling-ears' || !port.sender || port.sender.id !== api.runtime.id) return;
    const page = typeof port.sender.url === 'string' && port.sender.url.startsWith(own); // Subling's own page
    const s = new Session(port);
    let lang = '';
    const macStatus = async () => {
      const mac = await MacEngine.hello();
      return { here: onMac(), open: !!mac, ok: !!(mac && mac.ok), why: (mac && mac.why) || '', knows: !!(mac && (mac.langs || []).includes(base(lang))) };
    };
    const status = async () => {
      const [mac, chrome, gpu] = await Promise.all([macStatus(), ChromeEngine.status(lang || 'es'), AiEngine.gpu(), ai.downloaded()]);
      s.post({
        type: 'status',
        lang,
        chromeLang: locale(lang),
        mac,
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
      else if (m.type === 'hints') s.expect(m.hints);
      else if (m.type === 'probe' && typeof m.d === 'string') s.head && s.head.probe(+m.v, pcmOf(m.d), m.m);
      else if (m.type === 'rest') s.head && s.head.rest();
      else if (m.type === 'stop') s.stop();
      else if (!page) return; // a web page can't start a download or delete the model
      else if (m.type === 'status') {
        lang = m.lang;
        ai.watchers.add(watch);
        status();
      } else if (m.type === 'mac') macStatus().then((mac) => s.post({ type: 'mac', lang, mac }));
      else if (m.type === 'ai.download') ai.boot().postMessage({ type: 'download' });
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
  globalThis.SL.Ears = { Session, ENGINES, MacEngine, T, X };
})();
