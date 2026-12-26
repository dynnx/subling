/* Subling — runs in the page's own JavaScript world (MAIN) at document_start.
 * It watches the subtitle files the video player downloads (fetch/XHR), reads Netflix's
 * track manifest, and exposes YouTube caption tracks. It only passes text to Subling's
 * content script; it never sends anything off the page.
 */
(function () {
  'use strict';
  // Safari ignores world: "MAIN" in some versions and would run this file in the extension's own
  // world, where it can't see the page's requests. There the Safari loader adds it to the page.
  try {
    const ext = globalThis.browser || globalThis.chrome;
    if (ext && ext.runtime && ext.runtime.id) return;
  } catch {}
  if (window.__sublingMain) return;
  window.__sublingMain = true;

  const OUT = 'subling:page';
  const IN = 'subling:cmd';
  // What this page has already reported (subtitle files, Netflix and Tubi tracks), kept so a
  // content script started later (after Subling updates, it is added to open tabs again) can ask
  // for it with 'replay' instead of waiting for the player to download it again.
  // Content scripts are also added later on purpose: content/boot.js adds them once the frame shows
  // a video or the page downloads subtitles, and they ask then.
  // Only this page's (a single-page site keeps one document for every video), at most 12 and about
  // 8 MB of text (one bigger file is kept alone); what belongs to a page left behind is let go.
  const sent = [];
  const KEEP = { subs: 1, 'netflix-tracks': 1, 'tubi-tracks': 1 };
  const KEEP_N = 12;
  const KEEP_CHARS = 8_000_000;
  const here = () => location.pathname + location.search;
  const prune = () => {
    const at = here();
    for (let i = sent.length - 1; i >= 0; i--) if (sent[i].at !== at) sent.splice(i, 1);
    let size = sent.reduce((n, d) => n + d.detail.length, 0);
    while (sent.length > 1 && (sent.length > KEEP_N || size > KEEP_CHARS)) size -= sent.shift().detail.length;
  };
  const post = (kind, data) => {
    try {
      const detail = JSON.stringify(Object.assign({ kind }, data));
      if (KEEP[kind]) {
        sent.push({ at: here(), detail });
        prune();
      }
      document.dispatchEvent(new CustomEvent(OUT, { detail }));
    } catch {}
  };
  // Moving to another video on the same document lets the last one's files go.
  let lastAt = here();
  setInterval(() => {
    if (!sent.length || here() === lastAt) return;
    lastAt = here();
    prune();
  }, 5000);

  const SUB_URL = /\.(vtt|webvtt|srt|ttml2?|dfxp|ass|ssa)(\?|#|$)|timedtext|subtitle|caption|\/subs?\/|texttrack|\/tt\//i;
  const SUB_CT = /vtt|ttml|subrip|x-ass|x-ssa|dfxp/i;
  const NOT_SUB_CT = /^(video|audio|image|font)\/|mpegurl|dash\+xml|javascript|css|html|event-stream|ndjson/i;
  const seen = new Set();
  const isNetflix = /(^|\.)netflix\.com$/.test(location.hostname);

  function looksLikeSubs(text) {
    if (!text || text.length < 20) return false;
    const head = text.slice(0, 3000);
    return (
      /^\uFEFF?\s*WEBVTT/.test(head) ||
      /\d\d:\d\d[:.,\d]*\s*-->\s*\d/.test(head) ||
      /<tt[\s>:]|ttml/.test(head) ||
      /\[Script Info\]|\[Events\]/i.test(head) ||
      (/^\s*\{/.test(head) && /"events"\s*:/.test(head) && /"segs"/.test(text.slice(0, 20000))) ||
      /<transcript>|<timedtext/.test(head)
    );
  }

  function report(url, text, how) {
    if (!looksLikeSubs(text)) return;
    const key = url + '|' + text.length;
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > 3000) seen.clear();
    post('subs', { url: String(url), text: text.slice(0, 8_000_000), how });
  }

  function candidate(url, ct) {
    ct = ct || '';
    if (SUB_CT.test(ct)) return true;
    if (NOT_SUB_CT.test(ct)) return false;
    return SUB_URL.test(url || '');
  }

  // ---- fetch ----
  const ofetch = window.fetch;
  if (ofetch) {
    window.fetch = function (input, init) {
      const p = ofetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
        p.then((res) => {
          try {
            const ct = res.headers.get('content-type') || '';
            const len = +(res.headers.get('content-length') || 0);
            if (len > 5_000_000) return;
            if (candidate(url, ct)) res.clone().text().then((t) => report(res.url || url, t, 'fetch'), () => {});
          } catch {}
        }, () => {});
      } catch {}
      return p;
    };
  }

  // ---- XHR ----
  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      this.__slUrl = String(url);
    } catch {}
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    try {
      this.addEventListener('load', function () {
        try {
          const url = this.responseURL || this.__slUrl || '';
          if (isNetflix && this.responseType === 'json' && this.response) {
            const m = this.response.result || this.response;
            if (m && Array.isArray(m.timedtexttracks)) netflixManifest(m);
          }
          const ct = this.getResponseHeader('content-type') || '';
          if (!candidate(url, ct)) return;
          const rt = this.responseType;
          if (rt === '' || rt === 'text') report(url, this.responseText, 'xhr');
          else if (rt === 'json' && this.response) report(url, JSON.stringify(this.response), 'xhr');
          else if (rt === 'arraybuffer' && this.response && this.response.byteLength < 8_000_000) {
            report(url, new TextDecoder('utf-8').decode(this.response), 'xhr');
          } else if (rt === 'blob' && this.response && this.response.size < 8_000_000) {
            this.response.text().then((t) => report(url, t, 'xhr'), () => {});
          }
        } catch {}
      });
    } catch {}
    return XS.apply(this, arguments);
  };

  // ---- Netflix: read every subtitle track from the manifest, ask for WebVTT too ----
  if (isNetflix) {
    const oparse = JSON.parse;
    const ostring = JSON.stringify;
    JSON.parse = function () {
      const r = oparse.apply(this, arguments);
      try {
        const m = r && (r.result || r);
        if (m && Array.isArray(m.timedtexttracks)) netflixManifest(m);
      } catch {}
      return r;
    };
    // The manifest may also arrive through response.json() or an XHR with responseType "json".
    const ojson = Response.prototype.json;
    Response.prototype.json = function () {
      return ojson.apply(this, arguments).then((r) => {
        try {
          const m = r && (r.result || r);
          if (m && Array.isArray(m.timedtexttracks)) netflixManifest(m);
        } catch {}
        return r;
      });
    };
    JSON.stringify = function (value) {
      try {
        const p = value && value.params;
        if (p && Array.isArray(p.profiles)) {
          for (const prof of ['webvtt-lssdh-ios8', 'dfxp-ls-sdh', 'imsc1.1']) if (!p.profiles.includes(prof)) p.profiles.push(prof);
          if ('showAllSubDubTracks' in p) p.showAllSubDubTracks = true;
        }
      } catch {}
      return ostring.apply(this, arguments);
    };
  }

  // ---- Tubi: every title's subtitle files are listed in the page's data (the player loads one
  // only once captions are turned on), so read them from there and from later JSON responses ----
  if (/(^|\.)tubitv\.com$/.test(location.hostname)) {
    const sentTubi = new Set();
    const walk = (o, depth, out) => {
      if (!o || typeof o !== 'object' || depth > 14 || out.length > 300) return;
      if (Array.isArray(o)) {
        for (let i = 0; i < o.length && i < 500; i++) walk(o[i], depth + 1, out);
        return;
      }
      if (Array.isArray(o.subtitles) && (typeof o.id === 'string' || typeof o.id === 'number')) {
        const subs = o.subtitles
          .filter((x) => x && typeof x.url === 'string' && /^(https?:)?\/\//.test(x.url))
          .slice(0, 30)
          .map((x) => ({ url: x.url, lang: String(x.lang_alpha3 || x.lang || ''), label: String(x.lang_translation || x.lang || '') }));
        out.push({ id: String(o.id), subs }); // none listed is worth knowing too (the hint says so)
      }
      for (const k in o) {
        const v = o[k];
        if (v && typeof v === 'object') walk(v, depth + 1, out);
      }
    };
    const tubiScan = (obj) => {
      const out = [];
      walk(obj, 0, out);
      const fresh = out.filter((c) => {
        const k = c.id + '|' + c.subs.map((x) => x.url).join(',');
        if (sentTubi.has(k)) return false;
        sentTubi.add(k);
        return true;
      });
      if (fresh.length) post('tubi-tracks', { items: fresh });
    };
    let scannedAt = '';
    const scanState = () => {
      if (scannedAt === location.href) return;
      try {
        if (window.__REACT_QUERY_STATE__) {
          scannedAt = location.href;
          tubiScan(window.__REACT_QUERY_STATE__);
        }
      } catch {}
    };
    document.addEventListener('DOMContentLoaded', scanState);
    setInterval(scanState, 1500);
    const oparseT = JSON.parse;
    JSON.parse = function (text) {
      const r = oparseT.apply(this, arguments);
      try {
        if (r && typeof r === 'object' && typeof text === 'string' && text.includes('"subtitles"')) tubiScan(r);
      } catch {}
      return r;
    };
  }

  function netflixManifest(m) {
    const tracks = [];
    for (const t of m.timedtexttracks) {
      if (!t || t.isNoneTrack || !t.language) continue;
      const dl = t.ttDownloadables || {};
      const urls = {};
      for (const fmt of ['webvtt-lssdh-ios8', 'dfxp-ls-sdh', 'imsc1.1', 'simplesdh']) {
        const d = dl[fmt];
        if (!d) continue;
        let u = null;
        if (Array.isArray(d.urls) && d.urls[0]) u = d.urls[0].url;
        else if (d.downloadUrls) u = Object.values(d.downloadUrls)[0];
        if (u) urls[fmt] = u;
      }
      if (!Object.keys(urls).length) continue;
      tracks.push({
        lang: t.language,
        label: t.languageDescription || t.language,
        forced: !!t.isForcedNarrative,
        cc: t.rawTrackType === 'closedcaptions',
        id: t.new_track_id || t.id || t.language,
        urls,
      });
    }
    if (tracks.length) post('netflix-tracks', { movieId: String(m.movieId || ''), tracks });
  }

  function netflixPlayer() {
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const ids = vp.getAllPlayerSessionIds();
      const sid = ids.find((s) => s.startsWith('watch')) || ids[0];
      return vp.getVideoPlayerBySessionId(sid);
    } catch {
      return null;
    }
  }

  // ---- Netflix since mid-2026: the manifest is read inside its player core, so the JSON hooks above
  // never see it. The player's own state still holds the subtitle files it has addresses for: at
  // least the track chosen in Netflix's menu. They are looked up there, by the ids of the player's
  // track list, once per episode and chosen track (again, less and less often, until found).
  if (isNetflix) {
    const WAIT = [0, 700, 700, 1700, 2700, 4700, 7700, 14700]; // ms before each further look (at the next tick)
    let sig = ''; // episode | session | chosen track being looked for
    let done = false;
    let tries = 0;
    let nextAt = 0;
    let oddSince = 0;
    let told = new Set(); // track ids already reported for this session
    let toldFor = '';

    /** The session playing this page's video (Netflix also keeps previews and the next episode). */
    const session = (movie) => {
      const app = window.netflix.appContext.state.playerApp;
      const vp = app.getAPI().videoPlayer;
      const all = vp.getAllPlayerSessionIds().map((sid) => ({ sid, np: vp.getVideoPlayerBySessionId(sid) })).filter((x) => x.np);
      let hit = all.filter((x) => String(x.np.getMovieId()) === movie).pop();
      if (hit) oddSince = 0;
      else {
        // The address names another id than the player (a show's page, not the episode's): taken only
        // when it stays so, since the last episode's player lingers a moment after moving on.
        const watch = all.filter((x) => String(x.sid).startsWith('watch'));
        if (watch.length !== 1) oddSince = 0;
        else if (!oddSince) oddSince = Date.now();
        else if (Date.now() - oddSince > 10000) hit = watch[0];
      }
      if (!hit) return null;
      const byId = app.getState().videoPlayer.cadmiumPlayerRepository.playersById;
      return { sid: String(hit.sid), np: hit.np, root: byId && byId[hit.sid] };
    };

    /** Track id -> file address, for the ids in `want`, wherever they sit under the session's state
     *  (the names on the way are minified and change with every release of the player). */
    const addresses = (root, want) => {
      const found = new Map();
      const met = new Set([root]);
      let level = root && typeof root === 'object' ? [root] : [];
      for (let depth = 0; level.length && depth <= 20 && met.size < 400000; depth++) {
        const next = [];
        for (const o of level) {
          let keys;
          try {
            if (typeof o.trackId === 'string' && want.has(o.trackId) && !found.has(o.trackId) && (!o.type || o.type === 'timedtext') && Array.isArray(o.urls)) {
              const u = o.urls.find((x) => x && typeof x.url === 'string' && /^https?:/.test(x.url));
              if (u) found.set(o.trackId, u.url);
            }
            keys = Object.keys(o);
          } catch {
            continue;
          }
          for (const k of keys) {
            let v;
            try {
              v = o[k];
            } catch {
              continue;
            }
            if (!v || typeof v !== 'object' || met.has(v)) continue;
            if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Node || v === window) continue;
            met.add(v);
            next.push(v);
          }
        }
        level = next;
      }
      return found;
    };

    const look = () => {
      const movie = (location.pathname.match(/\/watch\/(\d+)/) || [])[1];
      if (!movie || document.hidden) return;
      const s = session(movie);
      if (!s) return;
      const chosen = s.np.getTimedTextTrack();
      const now = [movie, s.sid, (chosen && chosen.trackId) || ''].join('|');
      if (now !== sig) {
        sig = now;
        done = false;
        tries = 0;
        nextAt = 0;
      }
      if (done || Date.now() < nextAt) return;
      nextAt = Date.now() + (WAIT[++tries] || 30000);
      if (toldFor !== movie + '|' + s.sid) {
        toldFor = movie + '|' + s.sid;
        told = new Set();
      }
      // Pictures of text can't be read; forced lines are only the foreign parts.
      const usable = (t) => t && t.trackId && t.bcp47 && !t.isNoneTrack && !t.isForcedNarrative && !t.isImageBased;
      const list = (s.np.getTimedTextTrackList() || []).filter(usable);
      if (!list.length) return;
      const urls = addresses(s.root, new Set(list.map((t) => String(t.trackId))));
      const tracks = list
        .filter((t) => urls.has(String(t.trackId)))
        .map((t) => ({
          lang: t.bcp47,
          label: t.displayName || t.bcp47,
          forced: false,
          cc: /^closedcaptions$/i.test(t.rawTrackType || ''),
          id: String(t.trackId),
          urls: { 'imsc1.1': urls.get(String(t.trackId)) },
        }));
      // Subtitles off (or only forced ones): nothing more will come until one is chosen.
      done = usable(chosen) ? urls.has(String(chosen.trackId)) : tries >= 4;
      if (!tracks.some((t) => !told.has(t.id))) return;
      tracks.forEach((t) => told.add(t.id));
      post('netflix-tracks', { movieId: movie, exact: true, tracks });
    };
    setInterval(() => {
      try {
        look();
      } catch {}
    }, 1000);
  }

  // ---- YouTube ----
  function ytPlayer() {
    return document.getElementById('movie_player') || document.querySelector('.html5-video-player');
  }

  function ytInfo() {
    const p = ytPlayer();
    let resp = null;
    try {
      resp = p && p.getPlayerResponse ? p.getPlayerResponse() : null;
    } catch {}
    if (!resp) resp = window.ytInitialPlayerResponse || null;
    if (!resp) return null;
    const r = resp.captions && resp.captions.playerCaptionsTracklistRenderer;
    const name = (n) => (n ? n.simpleText || (n.runs || []).map((x) => x.text).join('') : '');
    return {
      videoId: (resp.videoDetails && resp.videoDetails.videoId) || '',
      title: (resp.videoDetails && resp.videoDetails.title) || '',
      author: (resp.videoDetails && resp.videoDetails.author) || '',
      channelId: (resp.videoDetails && resp.videoDetails.channelId) || '',
      description: ((resp.videoDetails && resp.videoDetails.shortDescription) || '').slice(0, 1000),
      live: !!(resp.videoDetails && resp.videoDetails.isLive),
      tracks: ((r && r.captionTracks) || []).map((t) => ({
        url: t.baseUrl,
        lang: t.languageCode,
        label: name(t.name),
        kind: t.kind || '',
        vss: t.vssId || '',
      })),
      translatable: ((r && r.translationLanguages) || []).map((t) => t.languageCode),
    };
  }

  function ytEnable(lang, kind) {
    const p = ytPlayer();
    if (!p || !p.setOption) return false;
    try {
      p.loadModule && p.loadModule('captions');
      const list = (p.getOption && p.getOption('captions', 'tracklist', { includeAsr: true })) || [];
      const want =
        list.find((t) => t.languageCode === lang && (kind ? t.kind === kind : t.kind !== 'asr')) ||
        list.find((t) => t.languageCode === lang) ||
        list.find((t) => String(t.languageCode).split('-')[0] === String(lang).split('-')[0]);
      if (want) p.setOption('captions', 'track', want);
      else p.setOption('captions', 'track', { languageCode: lang });
      return true;
    } catch {
      return false;
    }
  }

  // ---- commands from the content script ----
  document.addEventListener(IN, (e) => {
    let msg;
    try {
      msg = JSON.parse(e.detail);
    } catch {
      return;
    }
    const reply = (data) => post('reply', { id: msg.id, data });
    try {
      switch (msg.cmd) {
        case 'seek': {
          const np = isNetflix && netflixPlayer();
          if (np) {
            np.seek(Math.round(msg.time * 1000));
            reply(true);
          } else reply(false);
          break;
        }
        case 'yt-info':
          reply(ytInfo());
          break;
        case 'yt-enable':
          reply(ytEnable(msg.lang, msg.kind));
          break;
        case 'hold-rate': {
          // A live stream held back (delay.js): the player's own small speed-up to catch up is left out.
          const v = document.querySelectorAll('video')[msg.n];
          if (!v) return reply(false);
          delete v.playbackRate;
          if (msg.on) {
            const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
            Object.defineProperty(v, 'playbackRate', {
              configurable: true,
              enumerable: true,
              get: () => own.get.call(v),
              set: (x) => (x > 0.9 && x < 1.1 && x !== 1 ? undefined : own.set.call(v, x)),
            });
          }
          reply(true);
          break;
        }
        case 'reset':
          seen.clear();
          reply(true);
          break;
        case 'replay': {
          // Only what was reported on this video's page (a single-page site keeps one document).
          prune();
          reply(sent.length);
          sent.slice().forEach((x) => document.dispatchEvent(new CustomEvent(OUT, { detail: x.detail })));
          break;
        }
        case 'fetch':
          ofetch(msg.url, { credentials: 'include' })
            .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
            .then((t) => reply({ text: t }), (err) => reply({ error: String(err && err.message) }));
          break;
        default:
          reply(null);
      }
    } catch (err) {
      reply(null);
    }
  });

  // ---- files fetched before this script ran ----
  // Where this script can only be added after the page started (the Safari loader), read subtitle
  // files the page requested before the hooks were in place once more: those already in the
  // browser's resource list, and those still on their way (for a few seconds).
  try {
    const late = document.readyState !== 'loading' || performance.getEntriesByType('resource').length > 0;
    if (late && typeof PerformanceObserver === 'function') {
      const hooked = performance.now();
      const again = new Set();
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (again.size >= 12 || again.has(e.name)) continue;
          if (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest') continue;
          // Requests that started after the hooks were in place were seen by them already.
          if (e.startTime >= hooked || !SUB_URL.test(e.name)) continue;
          again.add(e.name);
          ofetch(e.name)
            .then((r) => (r.ok && candidate(e.name, r.headers.get('content-type') || '') ? r.text() : ''))
            .then((t) => t && report(e.name, t, 'fetch'), () => {});
        }
      });
      obs.observe({ type: 'resource', buffered: true });
      setTimeout(() => obs.disconnect(), 15000);
    }
  } catch {}

  post('ready', {});
})();
