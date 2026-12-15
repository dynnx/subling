/* Subling — subtitles made from the sound, for a video that has none (docs/MADE-SUBTITLES.md):
 * taps the video's sound, sends it to offscreen/ears.js, and turns the words that come back into a
 * subtitle track like any other. Chrome only (the listening needs its offscreen page).
 * On a past Twitch broadcast the sound is read ahead of the video instead, and nothing is tapped.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const RATE = 16000;
  const BLOCK = 2048; // samples a message (0.13 s)

  const ENGINE_NAME = { mac: 'the Subling app', chrome: 'Chrome', ai: 'the AI model' };

  const b64 = (i16) => {
    const b = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength);
    return btoa(String.fromCharCode.apply(null, b));
  };

  /** Sound time (seconds sent) ↔ video time: the video may pause, jump or play at another speed. */
  class Clock {
    constructor() {
      this.marks = []; // { s: seconds of sound at the block's start, v: video time there, rate }
    }
    mark(s, v, rate) {
      const l = this.marks[this.marks.length - 1];
      if (l && Math.abs(l.v + (s - l.s) * l.rate - v) < 0.25 && l.rate === rate) return;
      this.marks.push({ s, v, rate });
      if (this.marks.length > 400) this.marks.splice(0, 100);
    }
    video(s) {
      let i = this.marks.length - 1;
      while (i > 0 && this.marks[i].s > s) i--;
      const m = this.marks[i];
      return m ? m.v + (s - m.s) * m.rate : 0;
    }
  }

  /** The video's sound as 16 kHz mono blocks, while it plays. */
  class Tap {
    constructor(video, onBlock) {
      this.v = video;
      this.onBlock = onBlock;
    }
    /** true when the sound is coming; throws when this video can't be listened to. */
    async start() {
      let stream;
      try {
        stream = this.v.captureStream();
      } catch {
        throw Object.assign(new Error('This site doesn’t let its sound be read.'), { code: 'sound' });
      }
      const tracks = stream.getAudioTracks();
      if (!tracks.length) {
        stream.getTracks().forEach((t) => t.stop());
        return false; // not loaded yet
      }
      stream.getVideoTracks().forEach((t) => t.stop());
      const ctx = (this.ctx = new AudioContext({ sampleRate: RATE }));
      this.stream = stream;
      this.src = ctx.createMediaStreamSource(new MediaStream(tracks));
      const node = (this.node = ctx.createScriptProcessor(BLOCK, 2, 1));
      node.onaudioprocess = (e) => {
        const b = e.inputBuffer;
        const l = b.getChannelData(0);
        const r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
        const out = new Int16Array(l.length);
        let peak = 0;
        for (let i = 0; i < out.length; i++) {
          const x = Math.max(-1, Math.min(1, (l[i] + r[i]) / 2));
          if (x > peak) peak = x;
          out[i] = x * 0x7fff;
        }
        this.onBlock(out, peak);
      };
      this.src.connect(node);
      node.connect(ctx.destination); // silence out; it only runs when connected
      // A new source in the same element (the next stream, an ad ending): its tracks change.
      this.onTrack = () => this.onLost && this.onLost();
      tracks.forEach((t) => t.addEventListener('ended', this.onTrack));
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return true;
    }
    wake() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }
    stop() {
      try {
        if (this.node) this.node.onaudioprocess = null;
        if (this.src) this.src.disconnect();
        if (this.node) this.node.disconnect();
        if (this.stream) this.stream.getTracks().forEach((t) => (t.removeEventListener('ended', this.onTrack), t.stop()));
        if (this.ctx) this.ctx.close().catch(() => {});
      } catch {}
      this.ctx = this.node = this.src = this.stream = null;
    }
  }

  /** How long a line stays up after it was written: time to read it. */
  const readTime = (text) => 2.4 + text.length * (/[\u3040-\u9fff\uac00-\ud7af]/.test(text) ? 0.15 : 0.055);

  const Made = {
    ENGINE_NAME,
    state: { on: false, phase: 'off' },
    supported() {
      if (this.can == null) {
        try {
          // Only Chrome has the page that listens (offscreen/ears.js).
          this.can = !g.__SL_CTX && (SL.api.runtime.getManifest().permissions || []).includes('offscreen') && !!HTMLMediaElement.prototype.captureStream;
        } catch {
          this.can = false;
        }
      }
      return this.can;
    },
    set(p) {
      Object.assign(this.state, p);
      if (this.onState) this.onState(this.state);
    },

    /** video: the element; key: what identifies it (the page); vod: a past Twitch broadcast's id. */
    async start({ video, key, lang, vod, onTrack }) {
      this.stop();
      const run = (this.run = {});
      const live = () => this.run === run;
      Object.assign(run, { video, key, lang, onTrack, clock: new Clock(), sent: 0, peak: 0, quiet: 0, heard: [], cues: new WeakMap() });
      for (const t of SL.Tracks.list()) if (t.made && t.id !== `made:${key}:${lang}`) SL.Tracks.remove(t.id); // another language's
      this.state = { on: true, phase: 'starting', lang, error: '' };
      this.set({});
      try {
        const r = await SL.send('ears.open');
        if (!r || !r.ok) throw new Error('This browser can’t do it.');
        if (!live()) return;
        const port = (run.port = SL.api.runtime.connect({ name: 'subling-ears' }));
        port.onMessage.addListener((m) => live() && this.on(run, m));
        port.onDisconnect.addListener(() => live() && this.fail(run, 'The listening stopped. Start it again.'));
        run.onPause = () => this.gap(run);
        run.onSeek = () => {
          this.gap(run);
          this.restart(run);
          run.at = null; // what is heard from here on is a new stretch
          if (run.ahead) this.where(run);
        };
        // A new source in the same element (Twitch after a pause, an ad): the old tap stays silent.
        run.onLoad = () => run.tap && run.tap.onLost();
        run.onWake = () => run.tap && run.tap.wake();
        video.addEventListener('pause', run.onPause);
        video.addEventListener('seeked', run.onSeek);
        video.addEventListener('loadeddata', run.onLoad);
        document.addEventListener('pointerdown', run.onWake, true);
        document.addEventListener('keydown', run.onWake, true);
        run.timer = setInterval(() => (run.ahead ? this.where(run) : this.watch(run)), 1000);
        port.postMessage({ type: 'start', lang, engine: SL.S.madeEngine || 'auto', vod: vod ? { id: vod, at: video.currentTime } : null, livehead: vod ? null : SL.Delay.livehead() });
        if (!vod) SL.Delay.attach(run); // held back, its sound read ahead (delay.js)
      } catch (e) {
        if (live()) this.fail(run, (e && e.message) || String(e));
      }
    },

    stop() {
      const run = this.run;
      this.run = null;
      if (!run) return;
      clearInterval(run.timer);
      SL.Delay.detach(run);
      if (run.tap) run.tap.stop();
      run.video.removeEventListener('pause', run.onPause);
      run.video.removeEventListener('seeked', run.onSeek);
      run.video.removeEventListener('loadeddata', run.onLoad);
      document.removeEventListener('pointerdown', run.onWake, true);
      document.removeEventListener('keydown', run.onWake, true);
      this.closeOpen(run);
      try {
        run.port && run.port.disconnect();
      } catch {}
      this.state = { on: false, phase: 'off' };
      this.set({});
    },

    fail(run, message, code) {
      this.stop();
      this.set({ phase: 'error', error: message, code: code || '' });
    },

    on(run, m) {
      if (SL.Delay.message(run, m)) return;
      if (m.type === 'error') return this.fail(run, m.message, m.code);
      if (m.type === 'state') {
        if (m.engine) run.engine = m.engine;
        if (m.settle != null) run.settle = m.settle;
        if (m.phase === 'listening') {
          run.ahead = !!m.ahead;
          if (!run.ahead && !run.tap) this.listen(run);
        }
        return this.set({ phase: m.phase, engine: run.engine, ahead: run.ahead, progress: m.progress, behind: !!m.behind });
      }
      if (m.type === 'text') this.text(run, m);
    },

    /** Tap the sound (tried again until the video has some). */
    async listen(run) {
      const tap = new Tap(run.video, (pcm, peak) => this.block(run, pcm, peak));
      run.tap = tap;
      tap.onLost = () => {
        if (this.run !== run || run.tap !== tap) return;
        tap.stop();
        run.tap = null;
        this.gap(run);
        setTimeout(() => this.run === run && !run.tap && this.listen(run), 200);
      };
      try {
        if (await tap.start()) return;
        if (this.run !== run) return tap.stop();
        run.tap = null;
        setTimeout(() => this.run === run && !run.tap && this.listen(run), 1000);
      } catch (e) {
        if (this.run === run) this.fail(run, e.message, e.code);
      }
    },

    /** Twitch's ads play in the stream itself: not worth subtitles. */
    ad() {
      return !!document.querySelector('[data-a-target="video-ad-label"],[data-a-target="video-ad-countdown"],.ad-showing');
    },

    block(run, pcm, peak) {
      const v = run.video;
      if (v.paused || v.seeking || v.ended || v.readyState < 3 || run.adNow) return;
      const len = pcm.length / RATE;
      // The block ended about now.
      const rate = v.playbackRate || 1;
      run.clock.mark(run.sent, v.currentTime - len * rate, rate);
      run.sent += len;
      run.fresh = true;
      if (!run.at) run.heard.push((run.at = [v.currentTime, v.currentTime]));
      run.at[1] = Math.max(run.at[1], v.currentTime);
      run.peak = Math.max(run.peak, peak);
      this.post(run, { type: 'pcm', d: b64(pcm) });
      SL.Delay.hear(run, pcm);
    },

    /** The video stopped or jumped: a line may not go across, and some silence lets the last words out. */
    gap(run) {
      if (!run.fresh || run.ahead) return;
      run.fresh = false;
      run.lines && run.lines.breakAt(run.sent);
      const s = 1.5;
      run.clock.mark(run.sent, run.clock.video(run.sent), 0);
      for (let i = 0; i < Math.round((s * RATE) / BLOCK); i++) {
        run.sent += BLOCK / RATE;
        this.post(run, { type: 'pcm', d: b64(new Int16Array(BLOCK)) });
      }
    },

    post(run, m) {
      try {
        run.port.postMessage(m);
      } catch {}
    },

    /** Once a second while listening: is there any sound at all, is an ad playing? */
    watch(run) {
      const v = run.video;
      const ad = this.ad();
      if (ad && !run.adNow) this.gap(run);
      run.adNow = ad;
      if (run.tap) run.tap.wake();
      if (!v.paused && run.tap && !ad && v.readyState >= 3) {
        run.quiet = run.peak > 0.0005 ? 0 : run.quiet + 1;
        run.peak = 0;
        if (run.quiet % 4 === 3) run.tap.onLost(); // perhaps the tap, not the video
        const silent = run.quiet >= 12;
        if (silent !== !!this.state.silent) this.set({ silent });
      }
    },

    where(run) {
      const t = run.video.currentTime;
      if (Math.abs(t - (run.told || -9)) < 2) return;
      run.told = t;
      this.post(run, { type: 'at', t });
    },

    trackOf(run) {
      return SL.Tracks.get(`made:${run.key}:${run.lang}`);
    },

    /** The track the lines go into. */
    track(run) {
      const id = `made:${run.key}:${run.lang}`;
      let t = SL.Tracks.get(id);
      if (!t) {
        t = SL.Tracks.put({ id, lang: run.lang, label: 'Made by Subling', source: 'made', live: !run.ahead, cues: [] });
        t.made = true;
        run.onTrack && run.onTrack(t);
      }
      return t;
    },

    text(run, m) {
      if (run.ahead) return this.written(run, m);
      if (!run.lines) run.lines = new SL.MadeLines({ lang: run.lang, settle: run.settle });
      const r = run.lines.update({ words: m.words, final: m.final, heard: m.heard, loose: m.loose });
      const t = this.track(run);
      const now = run.video.currentTime;
      const C = run.clock;
      this.closeOpen(run, t);
      // Lines kept while they were being said get their exact times when the engine has them.
      for (const l of r.moved) {
        const c = run.cues.get(l);
        if (c) {
          c.start = C.video(l.start);
          c.end = Math.max(c.start + 0.4, C.video(l.end));
        }
      }
      for (const l of r.done) {
        const start = C.video(l.start);
        const end = Math.max(start + 0.4, C.video(l.end));
        if (this.before(run, (start + end) / 2)) continue; // a stretch played again: its lines are there already
        // Several lines at once (after a long sentence): one after the other, each long enough to read.
        const p = run.lastLine;
        const at = p && p.at <= now + 5 ? Math.min(now + 4, Math.max(now, p.at + Math.min(2.4, readTime(p.text) * 0.5))) : now;
        const cue = (run.lastLine = { start, end, text: l.text, at, until: at + readTime(l.text) });
        run.cues.set(l, cue);
        this.place(t.cues, cue);
      }
      if (r.open && !this.before(run, now)) {
        run.open = { start: Math.min(now, C.video(r.open.start)), end: Infinity, text: r.open.text, draft: true };
        t.cues.push(run.open);
      }
      t.edge = C.video(m.heard);
      t.rev++;
      if (r.done.length) run.count = (run.count || 0) + r.done.length;
      if (this.onLine) this.onLine(t, r.done.length);
    },

    /** The line still being written is always the track's last; it leaves before the next update. */
    closeOpen(run, track) {
      const t = track || SL.Tracks.get(`made:${run.key}:${run.lang}`);
      if (t && run.open) {
        const i = t.cues.lastIndexOf(run.open);
        if (i >= 0) t.cues.splice(i, 1);
      }
      run.open = null;
    },

    /**
     * Twitch starts a live stream's clock again at 0 after every pause: the lines so far move to
     * before it, so nothing new is taken for something heard already.
     */
    restart(run) {
      const v = run.video;
      const far = run.heard.reduce((m, h) => Math.max(m, h[1]), 0);
      if (isFinite(v.duration) || v.currentTime > 1.5 || run.ahead || far < v.currentTime + 1) return;
      const by = far + 5;
      run.clock.marks.forEach((m) => (m.v -= by));
      const t = SL.Tracks.get(`made:${run.key}:${run.lang}`);
      if (t) {
        for (const c of t.cues) {
          c.start -= by;
          c.end -= by;
        }
        t.rev++;
      }
      run.heard = [];
      run.at = run.lastLine = null;
    },

    /** Was this moment listened to before the last jump? */
    before(run, t) {
      return run.heard.some((h) => h !== run.at && t >= h[0] && t < h[1] - 1);
    },

    /**
     * The lines of a live track to show at time t: the last finished one for as long as it takes to
     * read, and under it the one being written. A stretch played again shows like any subtitles
     * (null: the player's usual way).
     */
    showing(track, t) {
      const run = this.run;
      if (!run || run.head || !track.id.startsWith(`made:${run.key}:`) || this.before(run, t)) return null;
      const c = track.cues;
      const out = [];
      const n = run.open ? c.length - 1 : c.length;
      for (let i = n - 1; i >= 0 && i > n - 12; i--) {
        if (c[i].at <= t + 0.05 && t < c[i].until) {
          out.push(i);
          break;
        }
      }
      if (run.open && c[n] === run.open) out.push(n);
      return out;
    },

    /** In time order. */
    place(cues, cue) {
      let i = cues.length;
      while (i > 0 && cues[i - 1].start > cue.start) i--;
      cues.splice(i, 0, cue);
    },

    /** A past broadcast: lines with the video's own times, ready before they are said. */
    written(run, m) {
      if (run.job !== m.job) {
        run.job = m.job;
        run.lines = new SL.MadeLines({ lang: run.lang, settle: run.settle || 0 });
      }
      const r = run.lines.update({ words: m.words, final: m.final, heard: m.heard });
      if (!r.done.length) return;
      const t = this.track(run);
      for (const l of r.done) {
        const cue = { start: l.start, end: Math.max(l.end, l.start + 0.8), text: l.text };
        const mid = (cue.start + cue.end) / 2;
        if (!t.cues.some((c) => c.start < mid && mid < c.end)) this.place(t.cues, cue);
      }
      run.count = (run.count || 0) + r.done.length;
      // A burst of lines at the start: tell the player a few times a second at most.
      if (!run.tell) {
        run.tell = setTimeout(() => {
          run.tell = 0;
          t.rev++;
          SL.Tracks.emit();
        }, run.count < 20 ? 60 : 1500);
      }
    },
  };

  SL.Made = Made;
  SL.MadeClock = Clock;
  SL.MadeTap = Tap;
})(typeof globalThis !== 'undefined' ? globalThis : self);
