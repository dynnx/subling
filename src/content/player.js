/* Subling — the video overlay: dual subtitles with clickable words, toolbar, transcript,
 * auto-pause, line navigation, and screenshot/audio capture for Anki cards.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const esc = SL.esc;

  function bsearch(cues, t) {
    // index of last cue with start <= t
    let lo = 0;
    let hi = cues.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }

  function cuesAt(cues, t) {
    const i = bsearch(cues, t);
    const out = [];
    for (let j = i; j >= 0 && j > i - 6; j--) {
      const c = cues[j];
      if (c.start <= t && t < c.end) out.unshift(j);
    }
    return out;
  }

  class Player {
    constructor(video, site) {
      this.video = video;
      this.site = site;
      this.primaryId = null;
      this.secondaryId = null; // track id | 'machine' | 'off'
      this.userPrimary = null;
      this.userSecondary = null;
      this.machine = new Map(); // cue -> translation
      this.translit = new Map();
      this.curIdx = [];
      this.lastKey = '';
      this.lastAutoPause = -1;
      this.hoverPaused = false;
      this.panelOpen = false;
      this.subsHidden = false;
      this.destroyed = false;
      this.disposers = [];
      this.bookmarks = []; // this video's sentence bookmarks (contract C), newest first
      this.bmMemo = new WeakMap(); // cue -> bookmark | null
      this.bmKey = null; // video key the bookmarks were loaded for
      this.jumpAsked = null; // video key a pending jump (bookmarks.open) was asked for
      this.panelFilter = 'all'; // all | bm
      this.build();
      this.bind();
      this.onTracks();
      this.loop = this.loop.bind(this);
      this.raf = requestAnimationFrame(this.loop);
    }

    // ---------------------------------------------------------------- UI
    build() {
      const root = SL.root();
      this.stage = document.createElement('div');
      this.stage.className = 'sl-stage';
      this.stage.innerHTML = `
        <div class="sl-subs" part="subs">
          <div class="sl-line sl-primary"></div>
          <div class="sl-line sl-roman"></div>
          <div class="sl-line sl-secondary"></div>
          <button class="sl-bm" data-act="bookmark" aria-pressed="false"><span class="c">${SL.icon('bookmark', 15)}</span></button>
        </div>
        <div class="sl-bar" role="toolbar" aria-label="Subling">
          <button class="bb" data-act="prev">${SL.icon('prev', 16)}</button>
          <button class="bb" data-act="replay">${SL.icon('replay', 16)}</button>
          <button class="bb" data-act="next">${SL.icon('next', 16)}</button>
          <span class="div"></span>
          <button class="bb" data-act="autopause">${SL.icon('autopause', 16)}</button>
          <button class="bb" data-act="trmode">${SL.icon('translate', 16)}</button>
          <button class="bb" data-act="panel">${SL.icon('list', 16)}</button>
          <button class="bb" data-act="addline">${SL.icon('cards', 16)}</button>
          <button class="bb" data-act="bookmark" aria-pressed="false">${SL.icon('bookmark', 16)}</button>
          <span class="div"></span>
          <button class="bb txt comp" data-act="panel"></button>
          <button class="bb txt src" data-act="tracks" aria-haspopup="true"></button>
          <button class="bb" data-act="settings">${SL.icon('gear', 16)}</button>
        </div>
        <div class="sl-menu" hidden></div>
        <div class="sl-hint" hidden></div>
        <div class="sl-drop" hidden>Drop a subtitle file (.srt, .vtt, .ass, .ttml)</div>`;
      root.appendChild(this.stage);

      this.subsEl = this.stage.querySelector('.sl-subs');
      this.pEl = this.stage.querySelector('.sl-primary');
      this.rEl = this.stage.querySelector('.sl-roman');
      this.sEl = this.stage.querySelector('.sl-secondary');
      this.bar = this.stage.querySelector('.sl-bar');
      this.menu = this.stage.querySelector('.sl-menu');
      this.hint = this.stage.querySelector('.sl-hint');
      this.drop = this.stage.querySelector('.sl-drop');
      this.bmBtn = this.stage.querySelector('.sl-bm');
      this.barBm = this.bar.querySelector('[data-act=bookmark]');

      this.panel = document.createElement('div');
      this.panel.className = 'sl-panel';
      this.panel.hidden = true;
      this.panel.innerHTML = `
        <div class="ph">
          <strong>Transcript</strong>
          <span class="sp"></span>
          <button class="ib" data-act="panel" title="Close (${esc(SL.S.keyTranscript.toUpperCase())})">${SL.icon('close')}</button>
        </div>
        <div class="ptools">
          <label>Subtitles <select data-sel="primary"></select></label>
          <label>Translation <select data-sel="secondary"></select></label>
          <div class="prow">
            <div class="search">${SL.icon('search', 14)}<input type="search" placeholder="Search lines" aria-label="Search lines"></div>
            <div class="delay" title="Subtitle timing">
              <button class="ib sm" data-act="delay-" title="Earlier (−0.25 s)">${SL.icon('minus', 14)}</button>
              <span class="dv">0.00 s</span>
              <button class="ib sm" data-act="delay+" title="Later (+0.25 s)">${SL.icon('plus', 14)}</button>
            </div>
          </div>
          <div class="prow">
            <button class="btn sm" data-act="load">${SL.icon('file', 14)}<span>Load file</span></button>
            <button class="btn sm" data-act="download">${SL.icon('download', 14)}<span>Save .srt</span></button>
            <button class="btn sm" data-act="knownall" title="Mark every new word in these subtitles as known">${SL.icon('check', 14)}<span>All known</span></button>
          </div>
          <div class="prow pfoot">
            <div class="chips" role="group" aria-label="Show">
              <button class="chip on" data-act="filter-all" aria-pressed="true">All lines</button>
              <button class="chip" data-act="filter-bm" aria-pressed="false">${SL.icon('bookmark', 12)}<span>Bookmarks</span><span class="n"></span></button>
            </div>
            <div class="pstat"></div>
          </div>
        </div>
        <div class="plist" role="list"></div>
        <input type="file" accept=".srt,.vtt,.ass,.ssa,.ttml,.dfxp,.xml,.txt" hidden>`;
      root.appendChild(this.panel);
      this.plist = this.panel.querySelector('.plist');
      this.fileInput = this.panel.querySelector('input[type=file]');
      this.searchInput = this.panel.querySelector('input[type=search]');
    }

    bind() {
      const on = (target, type, fn, opts) => {
        target.addEventListener(type, fn, opts);
        this.disposers.push(() => target.removeEventListener(type, fn, opts));
      };
      const v = this.video;
      on(v, 'seeked', () => {
        this.lastAutoPause = -1;
        this.apPrev = null;
        this.render(true);
      });
      on(v, 'play', () => {
        this.closeMenu();
        this.updateChrome();
      });
      on(v, 'pause', () => this.updateChrome());

      // Subtitle words
      on(this.pEl, 'click', (e) => this.onWordClick(e));
      on(this.pEl, 'mouseover', (e) => this.onWordHover(e));
      on(this.subsEl, 'mouseenter', () => this.onSubsEnter());
      on(this.subsEl, 'mouseleave', () => this.onSubsLeave());
      on(this.subsEl, 'mousedown', (e) => e.stopPropagation());
      on(this.subsEl, 'dblclick', (e) => e.stopPropagation());
      on(this.bmBtn, 'click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleBookmark();
      });
      // A click must not leave focus on the button (Space would press it again).
      on(this.bmBtn, 'mousedown', (e) => e.button === 0 && e.preventDefault());

      // Toolbar + menu + panel
      on(this.bar, 'click', (e) => this.onBar(e));
      // A mouse click does not move focus to the bar: the focused button would keep the bar
      // showing (focus-within) and turn the next Space into another press of it.
      on(this.bar, 'mousedown', (e) => {
        e.stopPropagation();
        if (e.button === 0 && e.target.closest && e.target.closest('button')) e.preventDefault();
      });
      on(this.menu, 'click', (e) => this.onMenu(e));
      on(this.menu, 'mousedown', (e) => e.stopPropagation());
      on(this.panel, 'click', (e) => this.onPanel(e));
      on(this.panel, 'mousedown', (e) => e.stopPropagation());
      on(this.panel, 'change', (e) => this.onPanelChange(e));
      on(this.panel, 'keydown', (e) => e.stopPropagation());
      on(this.panel, 'wheel', (e) => e.stopPropagation(), { passive: true });
      on(this.searchInput, 'input', () => this.renderPanel());
      on(this.fileInput, 'change', () => this.loadFiles(this.fileInput.files));
      on(this.plist, 'scroll', () => (this.userScrolled = Date.now()), { passive: true });

      // Toolbar: shows while the pointer moves near the bottom of the video (settings.toolbar).
      on(document, 'mousemove', (e) => this.onMouseMove(e), { capture: true, passive: true });
      on(this.bar, 'focusin', () => this.updateChrome());
      on(this.bar, 'focusout', () => setTimeout(() => this.updateChrome()));

      // Drag and drop subtitle files onto the video.
      on(document, 'dragover', (e) => this.onDragOver(e), true);
      on(document, 'dragleave', (e) => {
        if (!e.relatedTarget) this.drop.hidden = true;
      }, true);
      on(document, 'drop', (e) => this.onDrop(e), true);

      // Keyboard: through the shared hub in core.js (runs before the site's own shortcuts).
      this.disposers.push(SL.keys.add((e) => this.onKey(e), 50));
      this.disposers.push(SL.keys.add((e) => this.onPanelKey(e), 80));

      this.disposers.push(SL.Tracks.on(() => this.onTracks()));
      this.disposers.push(SL.Words.on(() => this.onWords()));
      let prevMode = SL.S.renderMode;
      let prevDelay = SL.S.subtitleDelay;
      const ws = () => {
        const S = SL.S;
        if (S.subtitleDelay !== prevDelay) {
          prevDelay = S.subtitleDelay;
          this.bmMemo = new WeakMap();
        }
        this.applyStyle();
        this.render(true);
        this.updateBar();
        if (S.renderMode !== prevMode) {
          // Light mode switched off: start the whole-track translation that light mode skips.
          prevMode = S.renderMode;
          if (S.renderMode !== 'light' && this.secondaryId === 'machine') {
            this._prefetching = null;
            this.prefetchMachine();
          }
        }
        if (this.panelOpen) this.renderPanel();
      };
      this.disposers.push(SL.watchSettings(ws));
    }

    destroy() {
      this.destroyed = true;
      cancelAnimationFrame(this.raf);
      this.disposers.forEach((d) => d());
      this.stage.remove();
      this.panel.remove();
      SL.Card.close();
      setHideStyle(null);
    }

    // ---------------------------------------------------------------- tracks
    primary() {
      return this.primaryId ? SL.Tracks.get(this.primaryId) : null;
    }
    secondary() {
      return this.secondaryId && this.secondaryId !== 'machine' && this.secondaryId !== 'off' ? SL.Tracks.get(this.secondaryId) : null;
    }
    lang() {
      const p = this.primary();
      return (p && p.lang) || SL.S.targetLang;
    }

    onTracks() {
      const S = SL.S;
      const T = SL.Tracks;
      const list = T.list();
      let p = this.userPrimary && T.get(this.userPrimary);
      if (!p) p = T.best(S.targetLang);
      if (!p) {
        // Nothing in the target language: use the best non-native track, or anything at all.
        const others = list.filter((t) => !SL.sameLang(t.lang, S.nativeLang) && !t.forced);
        p = others.sort((a, b) => b.cues.length - a.cues.length)[0] || null;
      }
      const prevPrimary = this.primaryId;
      this.primaryId = p ? p.id : null;

      let sec = null;
      if (this.userSecondary) sec = this.userSecondary;
      else if (S.translationSource === 'machine') sec = 'machine';
      else {
        const nat = p && !SL.sameLang(p.lang, S.nativeLang) ? T.best(S.nativeLang, p && p.id) : null;
        if (nat) sec = nat.id;
        else if (S.translationSource !== 'track' && p && !SL.sameLang(p.lang, S.nativeLang)) sec = 'machine';
        else sec = 'off';
      }
      this.secondaryId = sec;

      if (p) SL.Words.use(p.lang);
      if (prevPrimary !== this.primaryId) {
        this.machine.clear();
        this.translit.clear();
        this.lastKey = '';
      }
      this.tokCache = new WeakMap();
      this.computeStats();
      this.applyStyle();
      this.updateBar();
      this.render(true);
      if (this.panelOpen) this.renderPanel();
      if (this.secondaryId === 'machine') this.prefetchMachine();
      this.updateHint();
      this.bmMemo = new WeakMap();
      const key = this.videoKey();
      if (key !== this.bmKey) this.loadBookmarks();
      else this.updateBookmarkUi();
      if (p && key !== this.jumpAsked) this.takeJump(key);
    }

    // ---------------------------------------------------------------- bookmarks (contract C)
    videoKey() {
      return SL.videoKey ? SL.videoKey(location.href) : location.origin + location.pathname;
    }

    async loadBookmarks() {
      const key = this.videoKey();
      this.bmKey = key;
      let list = [];
      try {
        list = (await SL.send('bookmarks.list', { key })) || [];
      } catch {
        list = [];
      }
      if (this.destroyed || key !== this.videoKey()) return;
      this.setBookmarks(list.filter((b) => b && !b.deleted && (!b.key || b.key === key)));
    }

    setBookmarks(list) {
      this.bookmarks = list;
      this.bmMemo = new WeakMap();
      this.updateBookmarkUi();
      if (this.panelOpen) this.renderPanel();
    }

    /** The bookmark on this line, if any (matched by video time, the text breaks near ties). */
    bmFor(cue) {
      if (!cue || !this.bookmarks.length) return null;
      let m = this.bmMemo.get(cue);
      if (m !== undefined) return m;
      const p = this.primary();
      const at = cue.start + (p && p.live ? 0 : SL.S.subtitleDelay || 0);
      const text = cue.text.replace(/\n/g, ' ');
      m = null;
      for (const b of this.bookmarks) {
        const dt = Math.abs((+b.time || 0) - at);
        if (dt < 0.15 || (dt < 0.75 && b.text === text)) {
          m = b;
          break;
        }
      }
      this.bmMemo.set(cue, m);
      return m;
    }

    curCue() {
      const p = this.primary();
      if (!p || !p.cues.length) return null;
      const i = this.curIdx.length ? this.curIdx[0] : bsearch(p.cues, this.time());
      return p.cues[i] || null;
    }

    updateBookmarkUi() {
      if (!this.bmBtn) return;
      const p = this.primary();
      const cue = this.curIdx.length && p ? p.cues[this.curIdx[0]] : null;
      const on = !!(cue && this.bmFor(cue));
      const k = String(SL.S.keyBookmark || '').toUpperCase();
      const tip = (on ? 'Remove bookmark' : 'Bookmark this line') + (k ? ` (${k})` : '');
      if (this._bmOn !== on) {
        this._bmOn = on;
        this.bmBtn.querySelector('.c').innerHTML = SL.icon(on ? 'bookmarkOn' : 'bookmark', 15);
        this.barBm.innerHTML = SL.icon(on ? 'bookmarkOn' : 'bookmark', 16);
      }
      for (const b of [this.bmBtn, this.barBm]) {
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        if (b.title !== tip) {
          b.title = tip;
          b.setAttribute('aria-label', tip);
        }
      }
    }

    /** Clean link to the video (YouTube: watch?v=… without the playlist / time noise). */
    pageUrl() {
      try {
        const u = new URL(location.href);
        if (this.site.id === 'youtube') {
          const key = this.videoKey();
          if (/^yt:/.test(key)) return 'https://www.youtube.com/watch?v=' + key.slice(3);
        }
        return u.href;
      } catch {
        return location.href;
      }
    }

    /** Small picture for the bookmark list: ≤192 px wide JPEG of the frame on screen. */
    thumb() {
      const v = this.video;
      if (!v.videoWidth || v.readyState < 2) return '';
      try {
        const w = Math.min(192, v.videoWidth);
        const h = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.drawImage(v, 0, 0, w, h);
        const px = ctx.getImageData(0, 0, w, h).data; // throws on a tainted (cross-origin) canvas
        let lum = 0;
        let n = 0;
        for (let i = 0; i < px.length; i += 4 * 37) {
          lum += px[i] + px[i + 1] + px[i + 2];
          n++;
        }
        if (!n || lum / n <= 6) return ''; // protected video draws black
        return c.toDataURL('image/jpeg', 0.72);
      } catch {
        return '';
      }
    }

    /** Bookmark the line (the one on screen by default); again on a bookmarked line removes it. */
    async toggleBookmark(cue) {
      const p = this.primary();
      if (!p) return SL.toast('No subtitles to bookmark', 'error');
      const onScreen = !cue;
      cue = cue || this.curCue();
      if (!cue) return SL.toast('No line here', 'error');
      const key = this.videoKey();
      if (key !== this.bmKey) await this.loadBookmarks();
      const have = this.bmFor(cue);
      if (have && !have.id) return; // still being saved
      if (have) {
        this.setBookmarks(this.bookmarks.filter((b) => b !== have));
        try {
          await SL.send('bookmarks.remove', { id: have.id });
          SL.toast('Bookmark removed');
        } catch (e) {
          this.setBookmarks([have].concat(this.bookmarks));
          SL.toast(String(e.message || e), 'error');
        }
        return;
      }
      const d = p.live ? 0 : SL.S.subtitleDelay || 0;
      const time = Math.max(0, cue.start + d);
      const inCue = this.time() >= cue.start - 0.3 && (cue.end === Infinity || this.time() <= cue.end + 0.3);
      const bookmark = {
        url: this.pageUrl(),
        title: this.title(),
        site: this.site.id,
        time,
        end: cue.end === Infinity ? Math.max(time, this.video.currentTime) : cue.end + d,
        text: cue.text.replace(/\n/g, ' '),
        translation: this.translationFor(cue) || '',
        lang: p.lang,
        thumb: inCue ? this.thumb() : '',
      };
      const temp = Object.assign({ id: '', key, ts: Date.now() }, bookmark);
      this.setBookmarks([temp].concat(this.bookmarks));
      try {
        const saved = await SL.send('bookmarks.add', { bookmark });
        const rest = this.bookmarks.filter((b) => b !== temp && !(saved && b.id === saved.id));
        this.setBookmarks(saved ? [saved].concat(rest) : rest);
        const k = String(SL.S.keyBookmark || '').toUpperCase();
        SL.toast(onScreen && k ? `Bookmarked · ${k} to remove` : 'Bookmarked', 'ok');
      } catch (e) {
        this.setBookmarks(this.bookmarks.filter((b) => b !== temp));
        SL.toast(String(e.message || e), 'error');
      }
    }

    /** A bookmark opened in a new tab: the background hands over the time to jump to. */
    takeJump(key) {
      this.jumpAsked = key;
      SL.send('jump.take', { url: location.href })
        .then((r) => {
          const t = r && +r.time;
          if (!isFinite(t) || t < 0 || this.destroyed || this.videoKey() !== key) return;
          this.rawSeek(t, false);
        })
        .catch(() => {});
    }

    updateHint() {
      const p = this.primary();
      const S = SL.S;
      let msg = '';
      if (!p && SL.siteHint) msg = SL.siteHint(S);
      else if (p && !SL.sameLang(p.lang, S.targetLang)) {
        msg = `No ${SL.langName(S.targetLang)} subtitles found. Showing ${SL.langName(p.lang) || 'the available track'}.`;
      }
      this.hint.textContent = msg;
      this.hint.hidden = !msg;
      clearTimeout(this.hintTimer);
      if (msg) this.hintTimer = setTimeout(() => (this.hint.hidden = true), 7000);
    }

    tokens(cue, lang) {
      let t = this.tokCache && this.tokCache.get(cue);
      if (!t) {
        t = SL.tokenize(cue.text, lang);
        this.tokCache && this.tokCache.set(cue, t);
      }
      return t;
    }

    colorable() {
      const p = this.primary();
      return !!(p && SL.S.colorWords && !SL.sameLang(p.lang, SL.S.nativeLang));
    }

    computeStats() {
      const p = this.primary();
      this.stats = null;
      if (!p || !p.cues.length || SL.sameLang(p.lang, SL.S.nativeLang)) return;
      const W = SL.Words;
      let total = 0;
      let known = 0;
      const newSet = new Set();
      for (const c of p.cues) {
        const toks = this.tokens(c, p.lang);
        let n = 0;
        const seen = new Set();
        for (const t of toks) {
          if (!t.w) continue;
          total++;
          const s = W.status(t.k);
          if (s === W.KNOWN || s === W.IGNORED) known++;
          else if (s === W.NEW) {
            newSet.add(t.k);
            if (!seen.has(t.k)) {
              seen.add(t.k);
              n++;
            }
          }
        }
        c.newCount = n;
      }
      this.stats = { pct: total ? Math.round((known / total) * 100) : 0, newWords: newSet.size, total };
    }

    onWords() {
      clearTimeout(this.wordsTimer);
      this.wordsTimer = setTimeout(() => {
        this.computeStats();
        this.updateBar();
        this.lastKey = '';
        this.render(true);
        if (this.panelOpen) this.renderPanel();
      }, 120);
    }

    // ---------------------------------------------------------------- time loop
    time() {
      return this.video.currentTime - (SL.S.subtitleDelay || 0);
    }

    loop() {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(this.loop);
      if (!this.video.isConnected) return;
      this.position();
      const now = performance.now();
      if (now - (this._lastTick || 0) < 50) return;
      this._lastTick = now;
      this.render(false);
      this.autoPauseCheck();
      this.updateChrome();
    }

    position() {
      const r = this.video.getBoundingClientRect();
      const key = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
      if (key === this._rectKey) return;
      this._rectKey = key;
      const s = this.stage.style;
      s.left = r.left + 'px';
      s.top = r.top + 'px';
      s.width = r.width + 'px';
      s.height = r.height + 'px';
      this.applyStyle();
    }

    applyStyle() {
      const r = this.video.getBoundingClientRect();
      const S = SL.S;
      const base = Math.max(15, Math.min(54, r.height * 0.043)) * (S.subtitleScale || 1);
      this.stage.style.setProperty('--fs', base.toFixed(1) + 'px');
      this.stage.style.setProperty('--bottom', (S.subtitleBottom || 9) + '%');
      this.stage.classList.toggle('tr-blur', S.translationMode === 'blur');
      this.stage.classList.toggle('tr-hide', S.translationMode === 'hide');
      this.stage.classList.toggle('p-blur', !!S.hideSubsUntilHover);
      this.stage.classList.toggle('hl-' + (S.highlightStyle || 'underline'), true);
      ['underline', 'text', 'background'].forEach((h) => h !== S.highlightStyle && this.stage.classList.remove('hl-' + h));
      this.stage.classList.toggle('off', this.subsHidden || !S.subsEnabled);
      this.stage.classList.toggle('small', r.width < 520);
      const tb = S.toolbar === 'always' || S.toolbar === 'hidden' ? S.toolbar : 'auto';
      ['auto', 'always', 'hidden'].forEach((m) => this.stage.classList.toggle('tb-' + m, m === tb));
      this.updateChrome();
      const p = this.primary();
      setHideStyle(p && S.hideNativeSubs && S.subsEnabled && !this.subsHidden ? this.site : null);
    }

    currentCues() {
      const p = this.primary();
      if (!p) return [];
      const t = this.time();
      if (p.live) {
        const last = p.cues[p.cues.length - 1];
        return last && last.end === Infinity ? [p.cues.length - 1] : [];
      }
      return cuesAt(p.cues, t);
    }

    render(force) {
      const p = this.primary();
      const idx = this.currentCues();
      const key = (p ? p.id + ':' + p.rev : '') + '|' + idx.join(',') + '|' + this.secondaryId;
      const t = this.time();
      // Secondary may change independently (separate timing), check it each tick.
      const secText = this.secondaryText(idx, t);
      if (!force && key === this.lastKey && secText === this._lastSec) return;
      this.lastKey = key;
      this._lastSec = secText;
      this.curIdx = idx;

      if (!p) {
        this.pEl.innerHTML = '';
        this.rEl.innerHTML = '';
        this.sEl.textContent = '';
        this.subsEl.classList.add('empty');
        return;
      }
      const lang = p.lang;
      const info = SL.langInfo(lang);
      this.pEl.dir = info.rtl ? 'rtl' : 'auto';
      this.pEl.lang = lang;
      const color = this.colorable();
      let html = '';
      idx.forEach((ci, n) => {
        const cue = p.cues[ci];
        if (n) html += '<br>';
        const toks = this.tokens(cue, lang);
        const readings = this.wantReadings(lang) ? this.readingsFor(toks, lang, idx) : null;
        toks.forEach((tk, ti) => {
          if (tk.w) {
            const cls = color ? SL.statusClass(tk.k) : '';
            html += `<span class="w ${cls}" data-c="${ci}" data-t="${ti}">${this.rubyHtml(tk.t, readings && readings.get(tk.t), lang)}</span>`;
          } else html += esc(tk.t).replace(/\n/g, '<br>');
        });
      });
      this.pEl.innerHTML = html;
      this.subsEl.classList.toggle('empty', !idx.length && !secText);

      // Romanization line
      if (SL.S.showRomanization && idx.length) {
        const cue = p.cues[idx[0]];
        const tr = this.translit.get(cue);
        this.rEl.textContent = tr || '';
        if (tr === undefined) {
          this.translit.set(cue, '');
          SL.send('translate', { text: cue.text, sl: lang, tl: SL.S.nativeLang, translit: true })
            .then((r) => {
              this.translit.set(cue, r.translit || '');
              if (this.curIdx[0] === idx[0]) this.render(true);
            })
            .catch(() => {});
        }
      } else this.rEl.textContent = '';

      this.sEl.textContent = secText;
      this.sEl.dir = 'auto';
      this.updateBookmarkUi();
      if (this.panelOpen) this.markPanel();
    }

    // ---- readings above words (Japanese furigana, Chinese pinyin) ----
    wantReadings(lang) {
      return !!SL.S.showReadings && SL.S.renderMode !== 'light' && /^(ja|zh-CN|zh-TW|yue)$/.test(lang);
    }

    readingsFor(toks, lang, idx) {
      const cache = (SL.readingCache = SL.readingCache || new Map());
      const out = new Map();
      const missing = [];
      for (const t of toks) {
        if (!t.w || !/[\u3400-\u9fff\uf900-\ufaff々]/.test(t.t)) continue;
        const key = lang + '|' + t.t;
        if (cache.has(key)) out.set(t.t, cache.get(key));
        else missing.push(t.t);
      }
      if (missing.length) {
        const uniq = [...new Set(missing)];
        uniq.forEach((w) => cache.set(lang + '|' + w, ''));
        SL.send('readings', { words: uniq, lang })
          .then((res) => {
            uniq.forEach((w, i) => {
              let r = res[i] || '';
              if (lang === 'ja') r = SL.kana.toHiragana(r) || '';
              else r = r.toLowerCase();
              cache.set(lang + '|' + w, r);
            });
            if (this.curIdx.join(',') === idx.join(',')) this.render(true);
          })
          .catch(() => uniq.forEach((w) => cache.delete(lang + '|' + w)));
      }
      return out;
    }

    rubyHtml(text, reading, lang) {
      if (!reading) return esc(text);
      if (lang === 'ja') {
        return SL.kana
          .rubyParts(text, reading)
          .map((p) => (p.r && p.r !== p.t ? `<ruby>${esc(p.t)}<rt>${esc(p.r)}</rt></ruby>` : esc(p.t)))
          .join('');
      }
      return `<ruby>${esc(text)}<rt>${esc(reading)}</rt></ruby>`;
    }

    secondaryText(idx, t) {
      const p = this.primary();
      if (!p || this.secondaryId === 'off' || !this.secondaryId) return '';
      if (this.secondaryId === 'machine') {
        if (!idx.length) return '';
        return idx
          .map((i) => {
            const cue = p.cues[i];
            const tr = this.machine.get(cue);
            if (tr === undefined) this.translateCue(cue);
            return tr || '';
          })
          .filter(Boolean)
          .join('\n');
      }
      const s = this.secondary();
      if (!s) return '';
      let ids;
      if (idx.length) {
        // Lines of the translation track that overlap the current primary line(s).
        const a = p.cues[idx[0]];
        const b = p.cues[idx[idx.length - 1]];
        const start = a.start;
        const end = b.end === Infinity ? t + 0.5 : b.end;
        ids = [];
        const j0 = Math.max(0, bsearch(s.cues, start) - 3);
        for (let j = j0; j < s.cues.length && s.cues[j].start < end; j++) {
          const c = s.cues[j];
          const overlap = Math.min(end, c.end) - Math.max(start, c.start);
          if (overlap > Math.min(0.3, (c.end - c.start) * 0.4)) ids.push(j);
        }
      } else ids = cuesAt(s.cues, t);
      return ids.map((j) => s.cues[j].text).join('\n');
    }

    translationFor(cue) {
      if (this.secondaryId === 'machine') return this.machine.get(cue) || '';
      const s = this.secondary();
      if (!s) return this.machine.get(cue) || '';
      const ids = [];
      for (const c of s.cues) {
        if (c.start >= cue.end) break;
        const overlap = Math.min(cue.end, c.end) - Math.max(cue.start, c.start);
        if (overlap > 0.3) ids.push(c.text);
      }
      return ids.join(' ');
    }

    translateCue(cue) {
      if (this.machine.has(cue)) return;
      this.machine.set(cue, '');
      const p = this.primary();
      SL.send('translate', { text: cue.text.replace(/\n/g, ' '), sl: p.lang, tl: SL.S.nativeLang })
        .then((r) => {
          this.machine.set(cue, r.text);
          this.render(true);
          if (this.panelOpen) this.fillPanelTranslation(cue);
        })
        .catch(() => this.machine.delete(cue));
    }

    async prefetchMachine() {
      const p = this.primary();
      // Light mode translates only the line on screen (translateCue), never the whole track.
      if (!p || p.live || SL.S.renderMode === 'light' || this._prefetching === p.id + p.rev) return;
      this._prefetching = p.id + p.rev;
      const cues = p.cues;
      const startIdx = Math.max(0, bsearch(cues, this.time()));
      const order = cues.slice(startIdx).concat(cues.slice(0, startIdx)).filter((c) => !this.machine.has(c));
      for (let i = 0; i < order.length; i += 120) {
        if (this.destroyed || this.primary() !== p || this.secondaryId !== 'machine') return;
        if (SL.S.renderMode === 'light') {
          this._prefetching = null; // picked up again when light mode is switched off
          return;
        }
        const batch = order.slice(i, i + 120);
        batch.forEach((c) => this.machine.set(c, this.machine.get(c) || ''));
        try {
          const res = await SL.send('translateBatch', { lines: batch.map((c) => c.text), sl: p.lang, tl: SL.S.nativeLang });
          batch.forEach((c, j) => this.machine.set(c, res[j] || ''));
          this.render(true);
          if (this.panelOpen) this.renderPanel();
        } catch {
          batch.forEach((c) => this.machine.delete(c));
          break;
        }
      }
    }

    autoPauseCheck() {
      // Pause only when normal playback crosses a line's end (not right after a seek).
      const t = this.time();
      const prev = this.apPrev;
      this.apPrev = t;
      if (!SL.S.autoPause || this.video.paused || this.recording || prev == null || t - prev > 1.5) return;
      const p = this.primary();
      if (!p || p.live) return;
      const i = bsearch(p.cues, t);
      if (i < 0) return;
      const c = p.cues[i];
      if (prev < c.end - 0.12 && t >= c.end - 0.12 && t < c.end + 0.6 && this.lastAutoPause !== i) {
        this.lastAutoPause = i;
        this.video.pause();
      }
    }

    // ---------------------------------------------------------------- navigation
    seek(t, play) {
      this.rawSeek(t + (SL.S.subtitleDelay || 0), play);
    }

    rawSeek(t, play) {
      t = Math.max(0, t);
      this.lastAutoPause = -1;
      this.apPrev = null;
      if (this.site.pageSeek) {
        SL.page.call('seek', { time: t }).then((ok) => {
          if (!ok) this.video.currentTime = t;
          if (play) this.video.play().catch(() => {});
        });
      } else {
        this.video.currentTime = t;
        if (play) this.video.play().catch(() => {});
      }
    }

    jump(dir) {
      const p = this.primary();
      if (!p || !p.cues.length || p.live) return;
      const t = this.time();
      let i = bsearch(p.cues, t);
      if (dir === 0) {
        if (i < 0) i = 0;
        this.seek(p.cues[i].start - 0.05, true);
        this.lastAutoPause = -1;
        return;
      }
      if (dir < 0) {
        if (i >= 0 && t - p.cues[i].start > 1.2) {
          this.seek(p.cues[i].start - 0.05, true);
          return;
        }
        i = Math.max(0, i - 1);
      } else i = Math.min(p.cues.length - 1, i + 1);
      this.seek(p.cues[i].start - 0.05, true);
    }

    // ---------------------------------------------------------------- words
    onWordClick(e) {
      const span = e.target.closest('.w');
      if (!span) return;
      e.preventDefault();
      e.stopPropagation();
      this.lookup(span, true);
    }

    onWordHover(e) {
      if (SL.S.lookupTrigger !== 'hover') return;
      const span = e.target.closest('.w');
      clearTimeout(this.hoverTimer);
      if (!span) return;
      this.hoverTimer = setTimeout(() => {
        if (span.matches(':hover')) this.lookup(span, false);
      }, 220);
    }

    lookup(span, fromClick) {
      const p = this.primary();
      if (!p) return;
      const ci = +span.dataset.c;
      const ti = +span.dataset.t;
      const cue = p.cues[ci];
      if (!cue) return;
      const toks = this.tokens(cue, p.lang);
      if (fromClick && SL.S.pauseOnLookup && !this.video.paused) {
        this.video.pause();
        this.lookupPaused = true;
      }
      SL.Card.open({
        word: toks[ti].t,
        lang: p.lang,
        native: SL.S.nativeLang,
        sentence: cue.text.replace(/\n/g, ' '),
        tokens: toks,
        index: ti,
        rect: span.getBoundingClientRect(),
        player: this,
        cue,
        title: this.title(),
        url: this.shareUrl(cue),
        onClose: () => {
          if (this.lookupPaused && !this.subsEl.matches(':hover')) this.video.play().catch(() => {});
          this.lookupPaused = false;
        },
      });
    }

    onSubsEnter() {
      if (SL.S.pauseOnHover && !this.video.paused && !this.recording) {
        this.video.pause();
        this.hoverPaused = true;
      }
    }

    onSubsLeave() {
      if (this.hoverPaused && !SL.Card.isOpen()) {
        this.video.play().catch(() => {});
      }
      if (!SL.Card.isOpen()) this.hoverPaused = false;
      else this.lookupPaused = this.lookupPaused || this.hoverPaused;
    }

    examplesFor(word, exceptCue) {
      const p = this.primary();
      if (!p || !word) return [];
      const k = SL.normWord(word, p.lang);
      const out = [];
      for (const c of p.cues) {
        if (c === exceptCue) continue;
        if (c.text.toLocaleLowerCase().includes(k)) out.push(c);
        if (out.length >= 6) break;
      }
      return out;
    }

    title() {
      let t = document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*[-|–]\s*(YouTube|Netflix|Hulu|Disney\+|Prime Video|Max|Crunchyroll)\s*$/i, '');
      return t.trim() || location.hostname;
    }

    shareUrl(cue) {
      try {
        const u = new URL(location.href);
        if (this.site.id === 'youtube' && cue) {
          const v = u.searchParams.get('v');
          if (v) return `https://www.youtube.com/watch?v=${v}&t=${Math.floor(cue.start)}s`;
        }
        return u.href;
      } catch {
        return location.href;
      }
    }

    // ---------------------------------------------------------------- toolbar
    onMouseMove(e) {
      const r = this.video.getBoundingClientRect();
      const path = e.composedPath ? e.composedPath() : [e.target];
      const overUs = path.includes(this.bar) || path.includes(this.menu) || path.includes(this.subsEl);
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside && !overUs) return;
      const now = performance.now();
      this.awakeUntil = now + 2500; // the site's own controls are probably showing now
      // The bar only wakes for the lower part of the picture, the subtitles and the bar itself.
      if (overUs || e.clientY >= r.top + r.height * 0.65) this.barUntil = now + 2000;
      this.updateChrome();
    }

    // Height (px, from the video's bottom edge) taken by the site's control bar, and whether
    // the controls are showing (null when the site does not tell).
    siteControls(r) {
      const v = this.video;
      if (this.site.id === 'youtube') {
        const pl = v.closest('.html5-video-player');
        const cb = pl && pl.querySelector('.ytp-chrome-bottom');
        const b = cb && cb.getBoundingClientRect();
        if (b && b.height) {
          return {
            h: Math.max(0, Math.min(r.height * 0.4, r.bottom - b.top)),
            shown: v.paused || !pl.classList.contains('ytp-autohide'),
          };
        }
      }
      if (this.site.id === 'generic') return { h: v.controls ? 48 : Math.max(44, Math.min(96, r.height * 0.1)), shown: null };
      return { h: Math.max(48, Math.min(140, r.height * 0.14)), shown: null };
    }

    // Toolbar visibility and room for it: subtitles move up above the site's controls and the
    // bar while those show, and back down when the picture is left alone.
    updateChrome() {
      if (this.destroyed || !this.bar) return;
      const S = SL.S;
      const v = this.video;
      const mode = S.toolbar === 'always' || S.toolbar === 'hidden' ? S.toolbar : 'auto';
      const now = performance.now();
      const r = v.getBoundingClientRect();
      const menuOpen = !this.menu.hidden;
      const barHover = this.bar.matches(':hover') || !!this.bar.querySelector(':focus-visible') || this.menu.matches(':hover');
      const paused = v.paused && !this.recording;
      const ctl = this.siteControls(r);
      const chrome = ctl.shown != null ? ctl.shown : paused || now < (this.awakeUntil || 0);
      let barOn = false;
      if (mode === 'always') barOn = true;
      else if (mode === 'auto') barOn = now < (this.barUntil || 0) || barHover || menuOpen || paused;
      if (!barOn && menuOpen) this.closeMenu();

      // Bar sits just above the site's control bar (lower when 'always' and the controls are away).
      let cb = mode === 'always' && !chrome ? 10 : Math.round(ctl.h + 8);
      if (mode === 'always' && barHover && this._cb != null) cb = this._cb;
      const barH = this.bar.offsetHeight || 34;
      // While the site's controls show, room for the bar is kept even before it fades in, so
      // the line does not jump a second time when the pointer reaches the bottom.
      let need = 0;
      if (barOn || (chrome && mode !== 'hidden')) need = cb + barH + 8;
      else if (chrome) need = ctl.h + 8;
      let lift = Math.max(0, Math.round(need - (r.height * (S.subtitleBottom || 9)) / 100));
      // Never move the line out from under the pointer.
      if (this._lift != null && this.subsEl.matches(':hover')) lift = this._lift;

      if (barOn !== this._barOn) {
        this._barOn = barOn;
        this.stage.classList.toggle('bar-on', barOn);
        this.bar.setAttribute('aria-hidden', String(!barOn));
      }
      if (cb !== this._cb) {
        this._cb = cb;
        this.stage.style.setProperty('--cb', cb + 'px');
      }
      if (lift !== this._lift) {
        this._lift = lift;
        this.stage.style.setProperty('--lift', lift + 'px');
      }
    }

    updateBar() {
      const S = SL.S;
      const key = (k) => (k ? ` (${String(k).toUpperCase()})` : '');
      const tip = (sel, text) => {
        const b = this.bar.querySelector(sel);
        if (!b) return null;
        b.title = text;
        b.setAttribute('aria-label', text);
        return b;
      };
      tip('[data-act=prev]', 'Previous line' + key(S.keyPrev));
      tip('[data-act=replay]', 'Replay line' + key(S.keyReplay));
      tip('[data-act=next]', 'Next line' + key(S.keyNext));
      const ap = tip('[data-act=autopause]', `Auto-pause after each line: ${S.autoPause ? 'on' : 'off'}${key(S.keyAutoPause)}`);
      ap.classList.toggle('on', !!S.autoPause);
      ap.setAttribute('aria-pressed', String(!!S.autoPause));
      const trName = { show: 'shown', blur: 'blurred', hide: 'hidden' }[S.translationMode] || S.translationMode;
      const tr = tip('[data-act=trmode]', `Translation ${trName}${key(S.keyTranslation)}`);
      tr.dataset.mode = S.translationMode;
      tip('[data-act=panel]:not(.comp)', 'Transcript' + key(S.keyTranscript));
      tip('[data-act=addline]', 'Add this line to Anki' + key(S.keyAddLine));
      tip('[data-act=settings]', 'Subling settings');
      this._bmOn = null;
      this.updateBookmarkUi();
      const comp = this.bar.querySelector('.comp');
      if (this.stats && S.showComprehension) {
        comp.hidden = false;
        comp.textContent = this.stats.pct + '% known';
        const t = `${this.stats.pct}% of the words in these subtitles are known, ${this.stats.newWords} new. Open the transcript.`;
        comp.title = t;
        comp.setAttribute('aria-label', t);
      } else comp.hidden = true;
      const src = this.bar.querySelector('.src');
      const p = this.primary();
      src.textContent = p ? SL.langName(p.lang) || 'Subtitles' : 'No subtitles';
      src.title = 'Choose subtitles';
      src.setAttribute('aria-label', `Subtitles: ${src.textContent}. Choose subtitles`);
      src.classList.toggle('warn', !p);
    }

    onBar(e) {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      e.preventDefault();
      this.action(b.dataset.act, b);
    }

    action(act, btn) {
      const S = SL.S;
      switch (act) {
        case 'prev':
          return this.jump(-1);
        case 'next':
          return this.jump(1);
        case 'replay':
          return this.jump(0);
        case 'autopause':
          SL.setSettings({ autoPause: !S.autoPause });
          SL.toast(S.autoPause ? 'Auto-pause off' : 'Auto-pause on: the video stops after each line');
          return;
        case 'trmode': {
          const order = ['show', 'blur', 'hide'];
          const next = order[(order.indexOf(S.translationMode) + 1) % 3];
          SL.setSettings({ translationMode: next });
          SL.toast({ show: 'Translation shown', blur: 'Translation blurred (hover to read)', hide: 'Translation hidden' }[next]);
          return;
        }
        case 'panel':
          return this.togglePanel();
        case 'addline':
          return this.addLine();
        case 'bookmark':
          return this.toggleBookmark();
        case 'tracks':
          return this.toggleMenu(btn);
        case 'settings':
          return SL.send('openOptions', {});
        case 'subs':
          this.subsHidden = !this.subsHidden;
          this.applyStyle();
          SL.toast(this.subsHidden ? 'Subling subtitles hidden' : 'Subling subtitles shown');
          return;
      }
    }

    toggleMenu() {
      if (!this.menu.hidden) return this.closeMenu();
      this.menu.innerHTML = this.menuHtml();
      this.menu.hidden = false;
      this.bar.querySelector('[data-act=tracks]').setAttribute('aria-expanded', 'true');
      this.updateChrome();
    }

    closeMenu() {
      if (this.menu.hidden) return;
      this.menu.hidden = true;
      const b = this.bar.querySelector('[data-act=tracks]');
      if (b) b.setAttribute('aria-expanded', 'false');
    }

    trackOptions(kind) {
      const list = SL.Tracks.list();
      const cur = kind === 'primary' ? this.primaryId : this.secondaryId;
      const opt = (id, label, extra = '') => `<option value="${esc(id)}" ${id === cur ? 'selected' : ''}>${esc(label)}${extra}</option>`;
      let h = '';
      if (kind === 'secondary') {
        h += opt('off', 'Off');
        h += opt('machine', 'Machine translation');
      }
      for (const t of list) {
        const name = SL.langName(t.lang) || 'Unknown language';
        const base = t.label && t.label.startsWith(name) ? t.label : t.label ? `${name} — ${t.label}` : name;
        const lab = `${base}${t.forced ? ' (forced)' : ''}${t.live ? ' (live)' : ` · ${t.cues.length} lines`}`;
        h += opt(t.id, lab);
      }
      if (kind === 'primary' && !list.length) h += `<option value="">No subtitles yet</option>`;
      return h;
    }

    menuHtml() {
      const S = SL.S;
      return `
        <div class="mh">Subtitles</div>
        <select data-sel="primary">${this.trackOptions('primary')}</select>
        <div class="mh">Translation</div>
        <select data-sel="secondary">${this.trackOptions('secondary')}</select>
        <div class="mrow">
          <button class="btn sm" data-act="load">${SL.icon('file', 14)}<span>Load file</span></button>
          <button class="btn sm" data-act="subs">${SL.icon('eye', 14)}<span>${this.subsHidden ? 'Show' : 'Hide'}</span></button>
        </div>
        <div class="mrow">
          <span class="ml">Size</span>
          <button class="ib sm" data-act="size-">${SL.icon('minus', 14)}</button>
          <span class="mv">${Math.round((S.subtitleScale || 1) * 100)}%</span>
          <button class="ib sm" data-act="size+">${SL.icon('plus', 14)}</button>
        </div>
        <div class="mrow">
          <span class="ml">Speed</span>
          <button class="ib sm" data-act="speed-">${SL.icon('minus', 14)}</button>
          <span class="mv">${(this.video.playbackRate || 1).toFixed(2)}×</span>
          <button class="ib sm" data-act="speed+">${SL.icon('plus', 14)}</button>
        </div>
        <div class="mrow">
          <span class="ml">Timing</span>
          <button class="ib sm" data-act="delay-">${SL.icon('minus', 14)}</button>
          <span class="mv">${(S.subtitleDelay || 0).toFixed(2)} s</span>
          <button class="ib sm" data-act="delay+">${SL.icon('plus', 14)}</button>
        </div>`;
    }

    onMenu(e) {
      e.stopPropagation();
      const b = e.target.closest('[data-act]');
      if (b) {
        this.panelAction(b.dataset.act);
        if (this.menu.hidden === false) this.menu.innerHTML = this.menuHtml();
      }
    }

    // ---------------------------------------------------------------- transcript panel
    togglePanel(force) {
      this.panelOpen = force != null ? force : !this.panelOpen;
      this.panel.hidden = !this.panelOpen;
      if (this.panelOpen) this.renderPanel();
    }

    renderPanel() {
      if (!this.panelOpen) return;
      this.panel.querySelectorAll('select[data-sel]').forEach((s) => (s.innerHTML = this.trackOptions(s.dataset.sel)));
      this.panel.querySelector('.dv').textContent = (SL.S.subtitleDelay || 0).toFixed(2) + ' s';
      const p = this.primary();
      const stat = this.panel.querySelector('.pstat');
      stat.textContent = this.stats ? `${this.stats.pct}% known · ${this.stats.newWords} new` : p ? `${p.cues.length} lines` : '';
      stat.title = this.stats && p ? `${this.stats.pct}% of the words are known · ${this.stats.newWords} new words · ${p.cues.length} lines` : '';
      const bmOnly = this.panelFilter === 'bm';
      this.panel.querySelectorAll('.chip').forEach((c) => {
        const on = c.dataset.act === (bmOnly ? 'filter-bm' : 'filter-all');
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', String(on));
      });
      const nEl = this.panel.querySelector('.chip .n');
      if (!p) {
        nEl.textContent = '';
        this.plist.innerHTML = `<div class="empty">${esc(SL.siteHint ? SL.siteHint(SL.S) : 'No subtitles yet.')}</div>`;
        return;
      }
      const q = this.searchInput.value.trim().toLocaleLowerCase();
      const color = this.colorable();
      const rtl = SL.langInfo(p.lang).rtl;
      const k = String(SL.S.keyBookmark || '').toUpperCase();
      let h = '';
      let nBm = 0;
      p.cues.forEach((c, i) => {
        const bm = this.bmFor(c);
        if (bm) nBm++;
        if (bmOnly && !bm) return;
        if (q && !c.text.toLocaleLowerCase().includes(q) && !(this.translationFor(c) || '').toLocaleLowerCase().includes(q)) return;
        const toks = this.tokens(c, p.lang);
        let line = '';
        toks.forEach((tk, ti) => {
          line += tk.w ? `<span class="w ${color ? SL.statusClass(tk.k) : ''}" data-c="${i}" data-t="${ti}">${esc(tk.t)}</span>` : esc(tk.t).replace(/\n/g, ' ');
        });
        const tr = this.translationFor(c);
        const iplus1 = c.newCount === 1 ? '<span class="i1" title="One new word (i+1)">i+1</span>' : '';
        const bmTip = bm ? 'Remove bookmark' : 'Bookmark this line';
        h += `<div class="row${bm ? ' bm' : ''}" role="listitem" data-i="${i}">
          <button class="t" data-act="seek" data-i="${i}" title="Play from here">${p.live ? '' : SL.fmtTime(c.start)}</button>
          <div class="tx"><div class="p" ${rtl ? 'dir="rtl"' : ''}>${line}${iplus1}</div><div class="s">${esc(tr)}</div></div>
          <div class="acts">
            <button class="ib xs add" data-act="addcue" data-i="${i}" title="Add this line to Anki" aria-label="Add this line to Anki">${SL.icon('plus', 14)}</button>
            <button class="ib xs bmk" data-act="bmcue" data-i="${i}" title="${bmTip}" aria-label="${bmTip}" aria-pressed="${bm ? 'true' : 'false'}">${SL.icon(bm ? 'bookmarkOn' : 'bookmark', 14)}</button>
          </div>
        </div>`;
      });
      nEl.textContent = nBm ? String(nBm) : '';
      const none = bmOnly
        ? q
          ? 'No bookmarked lines match.'
          : `No bookmarks in this video yet. Press ${esc(k || 'the bookmark button')} on a line to keep it.`
        : 'No lines match.';
      this.plist.innerHTML = h || `<div class="empty">${none}</div>`;
      this.markPanel(true);
    }

    fillPanelTranslation(cue) {
      const p = this.primary();
      if (!p) return;
      const i = p.cues.indexOf(cue);
      const row = this.plist.querySelector(`.row[data-i="${i}"] .s`);
      if (row) row.textContent = this.translationFor(cue);
    }

    markPanel(force) {
      const key = this.curIdx.join(',');
      if (!force && key === this._panelKey) return;
      this._panelKey = key;
      this.plist.querySelectorAll('.row.cur').forEach((r) => r.classList.remove('cur'));
      let first = null;
      for (const i of this.curIdx) {
        const r = this.plist.querySelector(`.row[data-i="${i}"]`);
        if (r) {
          r.classList.add('cur');
          first = first || r;
        }
      }
      if (first && (!this.userScrolled || Date.now() - this.userScrolled > 4000)) {
        const top = first.offsetTop - this.plist.clientHeight / 3;
        this.plist.scrollTo({ top, behavior: 'smooth' });
        setTimeout(() => (this.userScrolled = 0), 50);
      }
    }

    onPanel(e) {
      const span = e.target.closest('.w');
      if (span) {
        e.stopPropagation();
        return this.lookup(span, true);
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      this.panelAction(b.dataset.act, b);
    }

    panelAction(act, b) {
      const S = SL.S;
      const p = this.primary();
      switch (act) {
        case 'panel':
          return this.togglePanel(false);
        case 'seek':
          // Live (on-screen) cues carry raw video times: no subtitle delay.
          if (p) this[p.live ? 'rawSeek' : 'seek'](p.cues[+b.dataset.i].start - 0.05, true);
          return;
        case 'addcue':
          if (p) this.addLine(p.cues[+b.dataset.i]);
          return;
        case 'bmcue':
          if (p) this.toggleBookmark(p.cues[+b.dataset.i]);
          return;
        case 'filter-all':
        case 'filter-bm':
          this.panelFilter = act === 'filter-bm' ? 'bm' : 'all';
          this.userScrolled = 0;
          this.renderPanel();
          return;
        case 'load':
          this.fileInput.value = '';
          this.fileInput.click();
          return;
        case 'download':
          return this.downloadSrt();
        case 'knownall':
          return this.markAllKnown();
        case 'subs':
          return this.action('subs');
        case 'delay-':
        case 'delay+': {
          const d = Math.round(((S.subtitleDelay || 0) + (act === 'delay+' ? 0.25 : -0.25)) * 100) / 100;
          SL.setSettings({ subtitleDelay: d }).then(() => this.renderPanel());
          SL.toast(`Subtitle timing ${d >= 0 ? '+' : ''}${d.toFixed(2)} s`);
          return;
        }
        case 'speed-':
        case 'speed+': {
          const r = Math.max(0.25, Math.min(3, Math.round(((this.video.playbackRate || 1) + (act === 'speed+' ? 0.25 : -0.25)) * 100) / 100));
          this.video.playbackRate = r;
          SL.toast(`Speed ${r.toFixed(2)}×`);
          return;
        }
        case 'size-':
        case 'size+': {
          const v = Math.max(0.5, Math.min(2.5, Math.round(((S.subtitleScale || 1) + (act === 'size+' ? 0.1 : -0.1)) * 10) / 10));
          SL.setSettings({ subtitleScale: v });
          return;
        }
      }
    }

    onPanelChange(e) {
      const sel = e.target.closest('select[data-sel]');
      if (!sel) return;
      if (sel.dataset.sel === 'primary') this.userPrimary = sel.value || null;
      else this.userSecondary = sel.value || null;
      this.onTracks();
    }

    async loadFiles(files) {
      for (const f of files || []) {
        try {
          const text = await f.text();
          const t = await SL.trackFromFile(f.name, text);
          if (SL.sameLang(t.lang, SL.S.nativeLang) && this.primary()) this.userSecondary = t.id;
          else this.userPrimary = t.id;
          SL.toast(`Loaded ${t.cues.length} lines (${SL.langName(t.lang) || 'unknown language'})`, 'ok');
          this.onTracks();
        } catch (err) {
          SL.toast(String(err.message || err), 'error');
        }
      }
    }

    onDragOver(e) {
      if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes('Files')) return;
      const r = this.video.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      e.preventDefault();
      this.drop.hidden = false;
    }

    onDrop(e) {
      this.drop.hidden = true;
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      const r = this.video.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      const files = [...e.dataTransfer.files].filter((f) => /\.(srt|vtt|ass|ssa|ttml|dfxp|xml|txt)$/i.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      this.loadFiles(files);
    }

    downloadSrt() {
      const p = this.primary();
      if (!p) return;
      const blob = new Blob([SL.parse.toSRT(p.cues.filter((c) => c.end !== Infinity))], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (this.title().replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) || 'subtitles') + '.' + (p.lang || 'xx') + '.srt';
      SL.root().appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    }

    async markAllKnown() {
      const p = this.primary();
      if (!p) return;
      const set = new Set();
      for (const c of p.cues) for (const t of this.tokens(c, p.lang)) if (t.w && SL.Words.status(t.k) === SL.Words.NEW) set.add(t.k);
      if (!set.size) return SL.toast('No new words here');
      if (!confirm(`Mark ${set.size} new words in these subtitles as known?`)) return;
      await SL.Words.set([...set], SL.Words.KNOWN, p.lang);
      SL.toast(`${set.size} words marked known`, 'ok');
    }

    async markLineKnown() {
      const p = this.primary();
      if (!p || !this.curIdx.length) return;
      const words = [];
      for (const i of this.curIdx) for (const t of this.tokens(p.cues[i], p.lang)) if (t.w && SL.Words.status(t.k) === SL.Words.NEW) words.push(t.k);
      if (!words.length) return SL.toast('No new words in this line');
      await SL.Words.set(words, SL.Words.KNOWN, p.lang);
      SL.toast(`${words.length} word${words.length > 1 ? 's' : ''} marked known`, 'ok');
    }

    // ---------------------------------------------------------------- Anki
    async addLine(cue) {
      const p = this.primary();
      if (!p) return SL.toast('No subtitles to add', 'error');
      if (!cue) {
        const i = this.curIdx.length ? this.curIdx[0] : bsearch(p.cues, this.time());
        cue = p.cues[i];
      }
      if (!cue) return SL.toast('No line here', 'error');
      SL.toast('Adding line to Anki…');
      try {
        let tr = this.translationFor(cue);
        if (!tr) tr = (await SL.send('translate', { text: cue.text.replace(/\n/g, ' '), sl: p.lang, tl: SL.S.nativeLang })).text;
        const media = await this.mediaFor(cue);
        const res = await SL.send('anki.add', {
          note: Object.assign(
            {
              word: '',
              sentence: cue.text.replace(/\n/g, ' '),
              sentenceTranslation: tr,
              lang: p.lang,
              deck: SL.deckFor ? SL.deckFor(SL.S, p.lang) : SL.S.ankiDeck,
              title: this.title(),
              url: this.shareUrl(cue),
              time: cue.start,
            },
            media
          ),
        });
        SL.toast(res.queued ? 'Anki is closed. The card is saved and will be sent when Anki is open.' : 'Line added to Anki', res.queued ? 'warn' : 'ok');
      } catch (e) {
        SL.toast(String(e.message || e), 'error');
      }
    }

    // One capture at a time: a second card waits for the first to finish and restore the video.
    mediaFor(cue) {
      const run = (this.mediaChain || Promise.resolve()).then(() => this.mediaForNow(cue));
      this.mediaChain = run.catch(() => {});
      return run;
    }

    async mediaForNow(cue) {
      const S = SL.S;
      const out = {};
      const v = this.video;
      const oldT = v.currentTime;
      const wasPaused = v.paused;
      this.recording = true;
      this.capMoved = false;
      try {
        if (S.ankiScreenshot) {
          try {
            out.image = await this.screenshot(cue);
          } catch (e) {
            console.warn('[Subling] screenshot', e);
          }
        }
        if (S.ankiAudio && cue.end !== Infinity) {
          try {
            out.audio = await this.recordAudio(cue);
          } catch (e) {
            console.warn('[Subling] audio', e);
            SL.toast('Could not record audio here: ' + (e.message || e), 'warn');
          }
        }
      } finally {
        // Put the video back where it was, in the same play state.
        try {
          if (this.capMoved) {
            v.pause();
            await this.waitSeek(oldT);
          }
        } finally {
          this.recording = false;
          if (!wasPaused && v.paused) v.play().catch(() => {});
        }
      }
      return out;
    }

    waitSeek(t) {
      return new Promise((resolve) => {
        const v = this.video;
        let done = false;
        const fin = () => {
          if (done) return;
          done = true;
          v.removeEventListener('seeked', fin);
          setTimeout(resolve, 120);
        };
        v.addEventListener('seeked', fin);
        setTimeout(fin, 3000);
        this.rawSeek(t, false);
      });
    }

    async screenshot(cue) {
      const v = this.video;
      const t = this.time();
      if (cue && (t < cue.start - 0.3 || t > cue.end + 0.3) && cue.end !== Infinity) {
        if (!v.paused) v.pause();
        this.capMoved = true;
        await this.waitSeek((cue.start + cue.end) / 2 + (SL.S.subtitleDelay || 0));
      }
      // 1) Draw the frame straight from the video (clean, no player controls).
      try {
        const maxW = SL.S.ankiImageWidth || 640;
        const w = Math.min(maxW, v.videoWidth || maxW);
        const h = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.drawImage(v, 0, 0, w, h);
        const px = ctx.getImageData(0, 0, w, h).data;
        let lum = 0;
        let n = 0;
        for (let i = 0; i < px.length; i += 4 * 97) {
          lum += px[i] + px[i + 1] + px[i + 2];
          n++;
        }
        if (lum / n > 6) return c.toDataURL('image/jpeg', 0.85).split(',')[1];
      } catch {}
      // 2) Protected video: capture the visible tab and crop to the video.
      // Only in the top frame: inside an iframe the rect would not match the tab image.
      // Subling's own overlay and the player's controls are hidden for the capture, so the
      // card gets the picture only, like the canvas path above.
      if (window.top !== window) throw new Error('no frame capture inside an iframe');
      // (opacity, not only visibility: a child set to visibility:visible would still show)
      const host = SL.hostEl();
      const prev = host ? [host.style.visibility, host.style.opacity] : null;
      if (host) {
        host.style.visibility = 'hidden';
        host.style.opacity = '0';
      }
      const restorePage = hidePlayerChrome(v);
      try {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const r = v.getBoundingClientRect();
        return await SL.send('capture', { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, vw: window.innerWidth, maxW: SL.S.ankiImageWidth || 640 });
      } finally {
        restorePage();
        if (host) [host.style.visibility, host.style.opacity] = prev;
      }
    }

    async recordAudio(cue) {
      const v = this.video;
      const S = SL.S;
      const pad = S.ankiAudioPad || 0;
      const start = Math.max(0, cue.start - pad);
      const end = cue.end + pad;
      // Position and play state are restored by mediaFor.
      const restore = () => v.pause();

      const playThrough = () =>
        new Promise((resolve) => {
          const limit = ((end - start) / (v.playbackRate || 1)) * 1000 + 2500;
          const t0 = performance.now();
          const tick = () => {
            if (this.time() >= end || performance.now() - t0 > limit || v.ended) return resolve();
            setTimeout(tick, 30);
          };
          v.play().then(tick, () => resolve());
        });

      // 1) Record from the video element itself.
      let stream = null;
      try {
        stream = v.captureStream ? v.captureStream() : v.mozCaptureStream ? v.mozCaptureStream() : null;
      } catch (e) {
        stream = null;
      }
      const audioTracks = stream ? stream.getAudioTracks() : [];
      let blob = null;
      let mime = '';
      let ctx = null;
      let rec = null;
      try {
        if (audioTracks.length && typeof MediaRecorder !== 'undefined') {
          if (!v.captureStream && v.mozCaptureStream) {
            // Firefox mutes the element while capturing: play the captured audio back.
            try {
              ctx = new AudioContext();
              ctx.createMediaStreamSource(stream).connect(ctx.destination);
            } catch {}
          }
          this.capMoved = true;
          await this.waitSeek(start + (SL.S.subtitleDelay || 0));
          mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
          rec = new MediaRecorder(new MediaStream(audioTracks), mime ? { mimeType: mime } : {});
          const chunks = [];
          rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
          rec.start(200);
          await playThrough();
          await new Promise((r) => {
            rec.onstop = r;
            rec.stop();
          });
          blob = new Blob(chunks, { type: mime || 'audio/webm' });
          restore();
        }
      } finally {
        if (rec && rec.state !== 'inactive') try { rec.stop(); } catch {}
        // End the capture (Firefox routes the element's audio back to the speakers), then drop the playback graph.
        if (stream) stream.getTracks().forEach((t) => t.stop());
        if (ctx) ctx.close().catch(() => {});
      }
      if (blob && blob.size > 3000) {
        return { data: await blobToB64(blob), ext: /ogg/.test(mime) ? 'ogg' : 'webm' };
      }

      // 2) Protected video (Netflix, Disney+…): record the tab's audio instead (Chrome).
      if (S.ankiTabAudio) {
        this.capMoved = true;
        await this.waitSeek(start + (SL.S.subtitleDelay || 0));
        try {
          await SL.send('tabAudio.start', {});
        } catch (e) {
          const msg = String((e && e.message) || e);
          if (/not available|unsupported/i.test(msg)) throw e;
          // Chrome lets an extension record a tab only after the user allows it on that tab.
          const mac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
          throw new Error(`allow it once on this tab: turn on “Allow capture” in the Subling popup, or press ${mac ? '⌥R' : 'Alt+R'}`);
        }
        await playThrough();
        const data = await SL.send('tabAudio.stop', {});
        restore();
        return { data, ext: 'webm' };
      }
      throw new Error('this video does not allow recording');
    }

    // ---------------------------------------------------------------- keys
    onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const S = SL.S;
      const k = SL.keyChar(e);
      const map = {
        [S.keyPrev]: () => this.jump(-1),
        [S.keyReplay]: () => this.jump(0),
        [S.keyNext]: () => this.jump(1),
        [S.keyAutoPause]: () => this.action('autopause'),
        [S.keyTranslation]: () => this.action('trmode'),
        [S.keyTranscript]: () => this.togglePanel(),
        [S.keyAddLine]: () => this.addLine(),
        [S.keyKnownLine]: () => this.markLineKnown(),
        [S.keySubs]: () => this.action('subs'),
        [S.keyBookmark]: () => this.toggleBookmark(),
      };
      const fn = k && map[k];
      // No subtitles: leave every key to the site.
      if (!fn || !this.primary()) return false;
      fn();
      return true;
    }

    // Escape closes the track menu, then the transcript.
    onPanelKey(e) {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || SL.Card.isOpen()) return false;
      if (!this.menu.hidden) {
        this.closeMenu();
        return true;
      }
      if (this.panelOpen) {
        this.togglePanel(false);
        return true;
      }
      return false;
    }

    state() {
      return {
        tracks: SL.Tracks.list().map((t) => ({ id: t.id, lang: t.lang, label: t.label, source: t.source, cues: t.cues.length, forced: t.forced })),
        primary: this.primaryId,
        secondary: this.secondaryId,
        stats: this.stats,
        site: this.site.name,
        videoKey: this.videoKey(),
        bookmarks: this.bookmarks.filter((b) => b.id).length,
      };
    }
  }

  async function blobToB64(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // For a tab capture: hide everything drawn over the video inside its player box (play
  // buttons, control bars, title overlays), keeping the video and the boxes that hold it.
  function hidePlayerChrome(v) {
    const vr = v.getBoundingClientRect();
    const area = vr.width * vr.height;
    let box = null;
    for (let el = v.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width * r.height > area * 1.6) break;
      box = el;
    }
    if (!box || !area) return () => {};
    const keep = [v];
    for (let el = v.parentElement; el && el !== box; el = el.parentElement) keep.push(el);
    keep.forEach((el) => el.setAttribute('data-subling-keep', ''));
    box.setAttribute('data-subling-capture', '');
    const st = document.createElement('style');
    st.textContent = '[data-subling-capture] :not([data-subling-keep]){visibility:hidden !important;transition:none !important}';
    (document.head || document.documentElement).appendChild(st);
    return () => {
      st.remove();
      keep.forEach((el) => el.removeAttribute('data-subling-keep'));
      box.removeAttribute('data-subling-capture');
    };
  }

  // Hide the site's own subtitles while ours are showing (opacity keeps them readable for DOM capture).
  let hideEl = null;
  function setHideStyle(site) {
    const css = site
      ? `${(site.hide || []).concat(['video::cue']).join(',')}{opacity:0 !important}`
      : '';
    if (!css) {
      if (hideEl) hideEl.textContent = '';
      return;
    }
    if (!hideEl || !hideEl.isConnected) {
      hideEl = document.createElement('style');
      hideEl.id = 'subling-hide-native';
      (document.head || document.documentElement).appendChild(hideEl);
    }
    if (hideEl.textContent !== css) hideEl.textContent = css;
  }

  SL.Player = Player;
  SL.cuesAt = cuesAt;
  SL.bsearch = bsearch;
})(typeof globalThis !== 'undefined' ? globalThis : self);
