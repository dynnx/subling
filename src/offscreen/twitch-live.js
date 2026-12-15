/* Subling — reads a live Twitch stream's sound a few seconds before the (held back) player gets to it,
 * so its subtitles are written by the time they are said (content/delay.js, ears.js). It takes
 * Twitch's own audio-only version, as twitch-vod.js does for past broadcasts. Nothing is kept but the
 * last minute, in memory.
 *
 * Two clocks: “p”, seconds of the programme (Twitch dates every piece of the stream; 0 is where the
 * reading began), and the video's own. The page sends now and then a few seconds of what it hears
 * with the video's time; the same sound is looked for in what was read, which gives the difference.
 * On the port: → probe { v, d, m: v again as measured at each block of it }  ← sync { v, p, score } or { miss: 'quiet' | 'none' | 'ads' }
 *   ← state { phase: listening, ahead: true, live: true, v, p } once lines come from here,
 *     and the usual state with ahead: false when they come from the page's own sound again.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko'; // the public id twitch.tv itself uses
  const RATE = 16000;
  const KEEP = 60; // seconds of sound kept to find a probe in
  const LOW = 4000; // probes are compared at this rate
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ------------------------------------------------------------------ pure parts
  /** A live playlist → { segments: [{ seq, url, at, d, ad }], map, ended }. `at`: programme date in
   *  seconds. The pieces still being made (Twitch's prefetch lines) are in it too, dated by the last. */
  function parseLive(text, base) {
    const out = [];
    let seq = 0;
    let at = null;
    let d = 0;
    let title = '';
    let map = '';
    let ended = false;
    const add = (url, ad) => {
      out.push({ seq: seq++, url: new URL(url, base).href, at, d, ad });
      if (at != null) at += d;
    };
    for (const raw of String(text).split('\n')) {
      const l = raw.trim();
      if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = parseInt(l.slice(22), 10) || 0;
      else if (l.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) at = Date.parse(l.slice(25)) / 1000;
      else if (l.startsWith('#EXT-X-MAP:')) map = new URL((l.match(/URI="([^"]+)"/) || [])[1] || '', base).href;
      else if (l === '#EXT-X-ENDLIST') ended = true;
      else if (l.startsWith('#EXTINF:')) {
        d = parseFloat(l.slice(8)) || 0;
        title = l.slice(l.indexOf(',') + 1);
      } else if (l.startsWith('#EXT-X-TWITCH-PREFETCH:')) {
        // While an ad runs these are the stream's own pieces, kept until it ends: not to be read early.
        const last = out[out.length - 1];
        if (last && !last.ad) add(l.slice(23), false);
      } else if (l && !l.startsWith('#')) add(l, title !== 'live' && title !== '');
    }
    return { segments: out, map, ended };
  }

  /** MPEG transport stream in pieces of any size → its AAC sound (ADTS bytes). */
  class Demux {
    constructor() {
      this.rest = new Uint8Array(0);
      this.pmt = this.pid = -1;
    }
    push(chunk) {
      const ts = join(this.rest, chunk);
      const parts = [];
      let p = 0;
      for (; p + 188 <= ts.length; p += 188) {
        if (ts[p] !== 0x47) {
          while (p < ts.length && ts[p] !== 0x47) p++; // out of step: to the next packet
          if (p + 188 > ts.length) break;
        }
        const start = ts[p + 1] & 0x40;
        const id = ((ts[p + 1] & 0x1f) << 8) | ts[p + 2];
        const ctl = (ts[p + 3] >> 4) & 3;
        if (!(ctl & 1)) continue;
        let o = p + 4 + (ctl & 2 ? ts[p + 4] + 1 : 0);
        const end = p + 188;
        if (id === 0 && start) {
          o += ts[o] + 1;
          this.pmt = ((ts[o + 10] & 0x1f) << 8) | ts[o + 11];
        } else if (id === this.pmt && start) {
          o += ts[o] + 1;
          const stop = Math.min(end, o + 3 + (((ts[o + 1] & 0x0f) << 8) | ts[o + 2]) - 4);
          for (let q = o + 12 + (((ts[o + 10] & 0x0f) << 8) | ts[o + 11]); q + 4 < stop; q += 5 + (((ts[q + 3] & 0x0f) << 8) | ts[q + 4])) {
            if (ts[q] === 0x0f) this.pid = ((ts[q + 1] & 0x1f) << 8) | ts[q + 2];
          }
        } else if (id === this.pid && this.pid > 0) {
          if (start) o += 9 + ts[o + 8]; // the PES header
          if (o < end) parts.push(ts.slice(o, end));
        }
      }
      this.rest = ts.slice(p);
      return join(...parts);
    }
  }

  /** ADTS bytes in pieces of any size → whole AAC frames. */
  class Frames {
    constructor() {
      this.rest = new Uint8Array(0);
    }
    push(chunk) {
      const b = join(this.rest, chunk);
      const out = [];
      let p = 0;
      while (p + 7 <= b.length) {
        if (b[p] !== 0xff || (b[p + 1] & 0xf6) !== 0xf0) {
          p++;
          continue;
        }
        const len = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5);
        if (len < 8) {
          p++;
          continue;
        }
        if (p + len > b.length) break;
        out.push(b.slice(p, p + len));
        p += len;
      }
      this.rest = b.slice(p);
      return out;
    }
  }
  const HZ = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const header = (f) => ({ sampleRate: HZ[(f[2] >> 2) & 15] || 48000, numberOfChannels: Math.min(2, ((f[2] & 1) << 2) | (f[3] >> 6)) || 2 });

  function join(...parts) {
    if (parts.length === 1) return parts[0];
    if (parts.length === 2 && !parts[0].length) return parts[1];
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of parts) {
      out.set(x, at);
      at += x.length;
    }
    return out;
  }

  /** Mono sound at any rate, in pieces → 16 kHz, 16 bit. */
  class Resample {
    constructor(from) {
      this.step = from / RATE;
      const half = (this.half = Math.ceil(12 * Math.max(1, this.step)));
      const cut = 0.94 / Math.max(1, this.step);
      // A windowed sinc, 32 places between two samples.
      this.taps = [];
      for (let k = 0; k < 32; k++) {
        const t = new Float32Array(2 * half);
        let sum = 0;
        for (let i = 0; i < t.length; i++) {
          const x = i - half + 1 - k / 32;
          const y = Math.PI * x * cut;
          sum += t[i] = (Math.abs(y) < 1e-6 ? 1 : Math.sin(y) / y) * (0.5 + 0.5 * Math.cos((Math.PI * x) / half)) * (Math.abs(x) <= half ? 1 : 0);
        }
        for (let i = 0; i < t.length; i++) t[i] /= sum;
        this.taps.push(t);
      }
      this.buf = new Float32Array(half - 1);
      this.at = half - 1;
    }
    push(x) {
      const b = new Float32Array(this.buf.length + x.length);
      b.set(this.buf);
      b.set(x, this.buf.length);
      const { half, step } = this;
      const out = [];
      let at = this.at;
      for (; at + half + 1 < b.length; at += step) {
        let i = Math.floor(at);
        let k = Math.round((at - i) * 32);
        if (k === 32) {
          k = 0;
          i++;
        }
        const t = this.taps[k];
        let s = 0;
        for (let j = 0, q = i - half + 1; j < t.length; j++, q++) s += b[q] * t[j];
        out.push(s);
      }
      const drop = Math.max(0, Math.floor(at) - half);
      this.buf = b.slice(drop);
      this.at = at - drop;
      const pcm = new Int16Array(out.length);
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, out[i])) * 0x7fff;
      return pcm;
    }
  }

  function fft(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = ((inverse ? 2 : -2) * Math.PI) / len;
      const h = len >> 1;
      const cos = new Float64Array(h);
      const sin = new Float64Array(h);
      for (let k = 0; k < h; k++) {
        cos[k] = Math.cos(a * k);
        sin[k] = Math.sin(a * k);
      }
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < h; k++) {
          const u = i + k;
          const w = u + h;
          const xr = re[w] * cos[k] - im[w] * sin[k];
          const xi = re[w] * sin[k] + im[w] * cos[k];
          re[w] = re[u] - xr;
          im[w] = im[u] - xi;
          re[u] += xr;
          im[u] += xi;
        }
      }
    }
  }

  /** 16 kHz → 4 kHz, without its slowest part (a hum or an offset says nothing about the place). */
  function low(pcm) {
    const n = Math.floor(pcm.length / (RATE / LOW));
    const out = new Float32Array(n);
    const k = RATE / LOW;
    let mean = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < k; j++) s += pcm[i * k + j];
      s /= k * 32768;
      mean += (s - mean) * 0.05;
      out[i] = s - mean;
    }
    return out;
  }

  /**
   * Where `probe` is in `hay` (both 16 kHz): { at: seconds from its start, score: 0 to 1 (how alike),
   * next: the best score anywhere else }, or null when the probe is silent or doesn't fit.
   */
  function align(hay, probe) {
    const a = low(hay);
    const b = low(probe);
    const m = b.length;
    if (m < LOW / 2 || a.length < m) return null;
    let eb = 0;
    for (const x of b) eb += x * x;
    if (eb / m < 1e-7) return null; // silence is everywhere
    let n = 1;
    while (n < a.length + m) n <<= 1;
    const ar = new Float64Array(n);
    const ai = new Float64Array(n);
    ar.set(a);
    // Both at once: one is real, the other goes in the imaginary half.
    ai.set(b);
    fft(ar, ai);
    const cr = new Float64Array(n);
    const ci = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const j = (n - i) & (n - 1);
      const xr = (ar[i] + ar[j]) / 2;
      const xi = (ai[i] - ai[j]) / 2;
      const yr = (ai[i] + ai[j]) / 2;
      const yi = (ar[j] - ar[i]) / 2;
      cr[i] = xr * yr + xi * yi; // a × conj(b)
      ci[i] = xi * yr - xr * yi;
    }
    fft(cr, ci, true);
    const last = a.length - m;
    const score = new Float32Array(last + 1);
    let ea = 0;
    for (let i = 0; i < m; i++) ea += a[i] * a[i];
    let best = 0;
    for (let i = 0; i <= last; i++) {
      score[i] = ea / m > 1e-8 ? cr[i] / n / Math.sqrt(ea * eb) : 0;
      if (score[i] > score[best]) best = i;
      if (i < last) ea = Math.max(0, ea + a[i + m] * a[i + m] - a[i] * a[i]);
    }
    let next = 0;
    for (let i = 0; i <= last; i++) if (Math.abs(i - best) > LOW * 0.03 && score[i] > next) next = score[i];
    return { at: best / LOW, score: score[best], next };
  }
  /** Good enough to go by: alike, and nowhere else as much (a loop of music). */
  const sure = (r) => !!r && r.score > 0.45 && r.score > r.next * 1.25;

  /**
   * Where a probe is: { p, v } in seconds, or null. The tap of a busy page loses a few milliseconds
   * here and there, after which the rest no longer lies in step with the start: when the whole
   * doesn't fit well, its thirds are tried one by one. v: the probe's start in video time; m: the
   * same as measured at each of its blocks.
   */
  function locate(hay, probe, v, m) {
    const whole = align(hay, probe);
    if (!whole) return null;
    let best = { at: whole.at, v, score: whole.score, next: whole.next };
    if (whole.score < 0.85) {
      const n = Math.floor(probe.length / 3);
      for (let i = 0; i < 3; i++) {
        const a = align(hay, probe.subarray(i * n, (i + 1) * n));
        if (!a || a.score <= best.score || !sure(a)) continue;
        const own = Array.isArray(m) ? m.slice(Math.floor((i * m.length) / 3), Math.ceil(((i + 1) * m.length) / 3)).filter(isFinite).sort((x, y) => x - y) : [];
        best = { at: a.at, v: (own.length ? own[own.length >> 1] : v) + (i * n) / RATE, score: a.score, next: a.next };
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ Twitch
  async function address(channel) {
    if (!/^\w{2,25}$/.test(channel)) throw new Error('not a channel');
    const r = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Client-ID': CLIENT, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query($l:String!){streamPlaybackAccessToken(channelName:$l,params:{platform:"web",playerBackend:"mediaplayer",playerType:"site"}){value signature}}',
        variables: { l: channel.toLowerCase() },
      }),
    });
    const t = (await r.json()).data.streamPlaybackAccessToken;
    const q = new URLSearchParams({ allow_source: 'true', allow_audio_only: 'true', fast_bread: 'true', player: 'twitchweb', sig: t.signature, token: t.value });
    const m = await fetch(`https://usher.ttvnw.net/api/channel/hls/${channel.toLowerCase()}.m3u8?${q}`, { credentials: 'omit' });
    if (!m.ok) throw new Error('HTTP ' + m.status);
    const lines = (await m.text()).split('\n');
    const i = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF') && /audio_only/.test(l));
    if (i < 0) throw new Error('no audio-only version');
    return lines[i + 1].trim();
  }

  /** The stream's sound as it is made: onSound(Int16Array) in one unbroken row, kept in a ring. */
  class Reader {
    constructor(channel) {
      this.channel = channel;
      this.ring = new Int16Array(KEEP * RATE);
      this.end = 0; // samples read (p × RATE)
      this.from = 0; // the first one of the unbroken row
      this.zero = null; // programme date of p = 0
      this.ad = false;
      this.dead = false;
      this.onSound = this.onAd = this.onEnd = null;
      this.stopper = new AbortController();
      this.run().catch((e) => this.over(e));
    }
    over(e) {
      if (this.dead) return;
      this.stop();
      if (this.onEnd) this.onEnd(e);
    }
    stop() {
      this.dead = true;
      this.stopper.abort();
      this.closeDecoder();
    }
    async run() {
      let url = await address(this.channel);
      let next = -1;
      let fails = 0;
      let moved = Date.now();
      while (!this.dead) {
        let list = null;
        try {
          const r = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: this.stopper.signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          list = parseLive(await r.text(), url);
          fails = 0;
        } catch (e) {
          if (this.dead) return;
          if (++fails > 4) throw e;
          await wait(700 * fails);
          if (fails === 3) {
            // The address may have run out.
            url = await address(this.channel).catch(() => url);
            next = -1;
          }
          continue;
        }
        if (list.ended) throw new Error('the stream ended');
        const ss = list.segments;
        const last = ss[ss.length - 1];
        const ad = !last || last.ad;
        if (ad !== this.ad) {
          this.ad = ad;
          this.closeDecoder();
          if (this.onAd) this.onAd(ad);
        }
        if (Date.now() - moved > 30000) throw new Error('the stream stands still');
        if (ad) {
          moved = Date.now();
          await wait(1500);
          continue;
        }
        // At first from a few seconds back: what is playing now has to be in it.
        if (next < 0 || next < ss[0].seq || next > last.seq + 3) next = Math.max(ss[0].seq, last.seq - 6);
        let s = ss.find((x) => x.seq >= next);
        while (s && s.ad) s = ss.find((x) => x.seq > s.seq);
        if (!s) {
          await wait(400);
          continue;
        }
        next = s.seq + 1;
        moved = Date.now();
        await this.piece(s, list.map);
      }
    }
    /** One piece, handed on as its bytes come in. */
    async piece(s, map) {
      let r = null;
      try {
        r = await fetch(s.url, { credentials: 'omit', signal: this.stopper.signal });
      } catch (e) {
        if (this.dead) throw e;
      }
      if (!r || !r.ok || !r.body) return; // the gap is filled when the next one comes
      if (this.zero == null) this.zero = s.at;
      this.place(s.at);
      const cut = setTimeout(() => r.body && !this.dead && rd.cancel().catch(() => {}), 12000);
      const rd = r.body.getReader();
      const whole = [];
      try {
        for (;;) {
          const { done, value } = await rd.read();
          if (done || this.dead) break;
          if (map) whole.push(value);
          else for (const f of this.frames.push(this.demux.push(value))) this.decode(f);
        }
      } catch (e) {
        if (this.dead) throw e;
      } finally {
        clearTimeout(cut);
      }
      if (map && !this.dead) await this.decodeWhole(whole, map);
    }
    /** The next sound belongs at this date: a hole is filled with silence, a long one starts afresh. */
    place(at) {
      if (!this.decoder && !this.demux) this.open();
      if (at == null) return;
      const have = this.zero + (this.end + (this.inside || 0) * RATE) / RATE;
      const hole = at - have;
      if (Math.abs(hole) < 0.25) return;
      if (hole > 0 && hole < 4) return this.put(new Int16Array(Math.round(hole * RATE)));
      if (hole < 0 && hole > -1) return; // a little overlap: the next probe puts it right
      this.end = this.from = Math.max(0, Math.round((at - this.zero) * RATE));
      this.ring.fill(0);
      if (this.onBreak) this.onBreak();
    }
    open() {
      this.demux = new Demux();
      this.frames = new Frames();
      this.inside = 0; // seconds given to the decoder and not out yet
    }
    closeDecoder() {
      try {
        if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
      } catch {}
      this.decoder = this.demux = this.frames = this.resample = null;
      this.inside = 0;
    }
    decode(f) {
      const h = header(f);
      if (!this.decoder || this.decoder.state === 'closed') {
        this.resample = null;
        this.ts = 0;
        const d = (this.decoder = new g.AudioDecoder({
          output: (a) => {
            if (this.decoder === d) this.sound(a);
            a.close();
          },
          error: () => {}, // closed by itself: the next frame opens a new one
        }));
        d.configure({ codec: 'mp4a.40.2', sampleRate: h.sampleRate, numberOfChannels: h.numberOfChannels });
      }
      const dur = 1024 / h.sampleRate;
      this.inside += dur;
      this.decoder.decode(new g.EncodedAudioChunk({ type: 'key', timestamp: Math.round((this.ts += dur) * 1e6), data: f }));
    }
    sound(a) {
      const n = a.numberOfFrames;
      const mono = new Float32Array(n);
      const ch = new Float32Array(n);
      for (let c = 0; c < a.numberOfChannels; c++) {
        a.copyTo(ch, { planeIndex: c, format: 'f32-planar' });
        for (let i = 0; i < n; i++) mono[i] += ch[i] / a.numberOfChannels;
      }
      this.inside = Math.max(0, this.inside - n / a.sampleRate);
      if (!this.resample || this.hz !== a.sampleRate) this.resample = new Resample((this.hz = a.sampleRate));
      this.put(this.resample.push(mono));
    }
    /** The newer kind of piece (fMP4) is decoded in one go. */
    async decodeWhole(parts, map) {
      if (this.mapUrl !== map) {
        this.head = new Uint8Array(await (await fetch(map, { credentials: 'omit' })).arrayBuffer());
        this.mapUrl = map;
      }
      const b = join(this.head, ...parts);
      const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).catch(() => null);
      if (!a) return;
      const out = new Int16Array(a.length);
      const l = a.getChannelData(0);
      const r = a.numberOfChannels > 1 ? a.getChannelData(1) : l;
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, (l[i] + r[i]) / 2)) * 0x7fff;
      this.put(out);
    }
    put(pcm) {
      if (!pcm.length) return;
      const R = this.ring.length;
      for (let i = 0; i < pcm.length; i++) this.ring[(this.end + i) % R] = pcm[i];
      this.end += pcm.length;
      if (this.onSound) this.onSound(pcm);
    }
    /** From p (seconds) on, what is still kept. */
    since(p, to = this.end / RATE) {
      const a = Math.max(this.from, this.end - this.ring.length, Math.round(p * RATE));
      const b = Math.min(this.end, Math.round(to * RATE));
      const out = new Int16Array(Math.max(0, b - a));
      for (let i = 0; i < out.length; i++) out[i] = this.ring[(a + i) % this.ring.length];
      return { p: a / RATE, pcm: out };
    }
  }

  // ------------------------------------------------------------------ in a listening session (ears.js)
  /**
   * Alongside a session that listens to the page's own sound: once the stream is being read and a
   * probe was found in it, the engine is started again on the sound read ahead; when the reading
   * stops (or Twitch puts an ad in it), back to the page's.
   */
  class Head {
    constructor(session, name, channel, live) {
      Object.assign(this, { s: session, name, channel, live, ahead: false });
      this.open();
    }
    open() {
      const r = (this.reader = new Reader(this.channel));
      r.onAd = (ad) => ad && this.back('ads');
      r.onBreak = () => this.back('break');
      r.onEnd = (e) => {
        if (!this.live()) return;
        this.back('end');
        this.s.post({ type: 'sync', miss: 'end', why: String((e && e.message) || e).slice(0, 80) });
      };
    }
    stop() {
      if (this.reader) this.reader.stop();
      if (this.reader) this.reader.onSound = null;
    }
    /** Paused for long, say: nothing is read until the next probe. */
    rest() {
      this.stop();
      this.back('rest');
      this.reader = null;
    }
    probe(v, pcm, marks) {
      if (!this.live()) return this.stop();
      if (!this.reader) this.open();
      const r = this.reader;
      const say = (m) => this.s.post(Object.assign({ type: 'sync' }, m));
      if (r.dead) return say({ miss: 'end' });
      if (r.ad || r.zero == null) return say({ miss: r.ad ? 'ads' : 'wait' });
      const hay = r.since(0);
      const a = locate(hay.pcm, pcm, v, marks);
      if (!a) return say({ miss: hay.pcm.length < pcm.length ? 'wait' : 'quiet' });
      const score = +a.score.toFixed(2);
      if (!sure(a)) return say({ miss: 'none', score });
      const p = hay.p + a.at;
      say({ v: a.v, p, score, edge: r.end / RATE });
      if (!this.ahead) this.go(a.v, p, p + pcm.length / RATE).catch((e) => this.live() && this.back('engine', e));
    }
    /** The engine again, on the sound read ahead, from just before what is playing. */
    async go(v, p, now) {
      this.ahead = true;
      const s = this.s;
      if (s.engine) s.engine.stop();
      // Chrome's recognizer listens at playing speed: it would stay behind by whatever it starts behind.
      const { p: from } = this.reader.since(this.name === 'chrome' ? this.reader.end / RATE - 0.5 : now - 2);
      const engine = s.make(this.name, this.live, true, 0, from);
      const mine = () => this.live() && this.ahead && s.engine === engine;
      await engine.start();
      if (!mine()) return;
      s.given = 0;
      s.pcm(this.reader.since(from).pcm, true);
      this.reader.onSound = (pcm) => mine() && s.pcm(pcm, true);
      s.post({ type: 'state', phase: 'listening', engine: this.name, settle: engine.settle, ahead: true, live: true, v, p, from });
    }
    back(why) {
      this.reader.onSound = null;
      if (!this.ahead || !this.live()) return;
      this.ahead = false;
      if (this.s.engine) this.s.engine.stop();
      this.s.listen(this.name, this.live).catch((e) => this.live() && this.s.post({ type: 'error', code: e.code || 'failed', message: e.message }));
      this.s.post({ type: 'sync', miss: why });
    }
  }

  SL.TwitchLive = { parseLive, Demux, Frames, Resample, align, sure, locate, Reader, Head, RATE };
})(typeof globalThis !== 'undefined' ? globalThis : self);
