/* Subling for iPhone — the Shorts feed's brain, run in the engine (after content/parse.js and
 * content/tokenize.js). The app's native Shorts tab (ios/Subling/Shorts) asks it for:
 *
 *   feed.next      { lang, count, exclude, topic }  → [{ id, channel, channelName, title, at, kind, topic }]
 *   feed.captions  { lang, text }                   → { cues: [{ s, e, text, words: [{ t, k, i, at }] }], pct, total }
 *   feed.signal    { lang, id, channel, what, pct } → remembers what was watched, skipped, liked…
 *   feed.channels  { lang }                         → the channels, with on / off / more / less
 *   feed.channel.set / .add / .remove               → change them (add takes a link, @name or id)
 *   feed.saved     { lang }                         → liked clips, newest first
 *   feed.quiz      { lang, words }                  → multiple-choice questions from words just met
 *
 * Videos: the public RSS feed of a channel's Shorts (no key, no account). Nothing is downloaded;
 * YouTube's own player plays them, and the subtitles are the ones that player loads.
 * Kept in storage.local only: feed:<lang> (choices, what was seen) and feedCache:<lang> (RSS, 1 h).
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const HOUR = 3600e3;
  const CACHE_MS = HOUR;
  const SEEN_MAX = 3000;
  const ID = /^[\w-]{11}$/;
  const UC = /^UC[\w-]{22}$/;

  // ------------------------------------------------------------------------------ RSS
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unescapeXml = (s) =>
    String(s || '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => {
      try {
        return h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[n] || m;
      } catch {
        return m;
      }
    });
  const pick = (xml, re) => unescapeXml((xml.match(re) || [])[1] || '').trim();

  /** A channel's Shorts feed → { name, items: [{ id, title, at }] } (pure). */
  function parseRSS(xml) {
    const parts = String(xml || '').split('<entry>');
    const items = [];
    for (const e of parts.slice(1)) {
      const id = pick(e, /<yt:videoId>([^<]+)/);
      if (!ID.test(id)) continue;
      items.push({ id, title: pick(e, /<title>([^<]*)/).slice(0, 200), at: Date.parse(pick(e, /<published>([^<]+)/)) || 0 });
    }
    return { name: pick(parts[0], /<author>[\s\S]*?<name>([^<]*)/) || pick(parts[0], /<title>([^<]*)/), items };
  }

  // ------------------------------------------------------------------------------ order
  /** How well a channel's usual share of known words suits: best at 90 %, the "just a bit new" spot. */
  const fit = (pct) => (pct == null ? 0 : Math.max(-1, 1 - Math.abs(pct - 90) / 22));

  /**
   * The feed's order (pure). pool: clips with their channel's facts; st: the stored choices;
   * level: 0–5 (Your Level), 0 = not set. Liked channels come more often, skipped ones less,
   * newer clips first, and never the same channel twice in a row while there is another.
   */
  function rank(pool, st, opts) {
    const o = opts || {};
    const now = o.now || Date.now();
    const rnd = o.random || Math.random;
    const known = o.known == null ? null : o.known;
    const scored = pool.map((x) => {
      const c = (st.ch && SL.own(st.ch, x.channel)) || {};
      const days = Math.max(0, (now - (x.at || 0)) / 86400e3);
      let s = 1.2 * Math.exp(-days / 60);
      s += Math.max(-1.5, Math.min(1.5, (c.score || 0) * 0.25));
      s += fit(c.pct) * 0.8;
      // Nobody's words are known yet on a first visit: clips made for learners lead.
      if (c.pct == null && known != null && known < 1000) s += x.kind === 'learn' ? 0.9 : -0.2;
      return { x, s: s + rnd() * 0.9 };
    });
    scored.sort((a, b) => b.s - a.s);
    const out = [];
    const rest = scored.map((r) => r.x);
    const gap = Math.min(2, new Set(rest.map((x) => x.channel)).size - 1);
    const recent = (o.recent || []).slice(-gap || rest.length);
    while (rest.length) {
      const last = gap > 0 ? recent.concat(out.map((x) => x.channel)).slice(-gap) : [];
      let i = rest.findIndex((x) => !last.includes(x.channel));
      if (i < 0) i = 0;
      out.push(rest.splice(i, 1)[0]);
    }
    return out;
  }

  // ------------------------------------------------------------------------------ captions
  /** json3 → lines with each piece's own time (auto captions time every word), else null (pure). */
  function timedLines(text) {
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      return null;
    }
    if (!j || !Array.isArray(j.events)) return null;
    const lines = [];
    for (const ev of j.events) {
      if (!ev || !Array.isArray(ev.segs)) continue;
      const t0 = (ev.tStartMs || 0) / 1000;
      let s = '';
      const marks = []; // [offset in s, time]
      for (const seg of ev.segs) {
        const u = String((seg && seg.utf8) || '').replace(/[\n​‎‏﻿]/g, (c) => (c === '\n' ? ' ' : ''));
        if (!u) continue;
        if (seg.tOffsetMs != null || !marks.length) marks.push([s.length, t0 + (seg.tOffsetMs || 0) / 1000]);
        s += u;
      }
      if (!s.trim()) continue;
      lines.push({ s: t0, e: t0 + (ev.dDurationMs || 0) / 1000, text: s, marks });
    }
    lines.sort((a, b) => a.s - b.s);
    for (let i = 0; i < lines.length - 1; i++) if (lines[i].e > lines[i + 1].s) lines[i].e = Math.max(lines[i].s + 0.2, lines[i + 1].s);
    return lines;
  }

  const NOISE = /\[[^\]]*\]|♪|♫|>>/g;

  const SENTENCE_END = /[.!?…。？！؟۔](?=["'”’»」』)\]]*(\s|$))|[。？！]/;
  const OPENING = /[¿¡«“‘([「『"']+$/;
  const NO_SPACES = /^(ja|zh|th|lo|km|my)\b/;
  const PAUSE = 1.5; // seconds from one word to the next: a new line
  const r2 = (n) => Math.round(n * 100) / 100;

  /**
   * Automatic captions come cut wherever the line was full ("es? Nivel de español"); with a time for
   * every word they can be lines again: one sentence each, long ones split near a comma, a pause or
   * the middle, and a word or two on their own kept with their neighbour (pure).
   */
  function regroup(lines, lang, guessed) {
    const max = NO_SPACES.test(lang) ? 22 : guessed ? 56 : 52;
    // Words with what stands before and after them.
    const units = [];
    let before = '';
    for (const l of lines) {
      if (units.length && !NO_SPACES.test(lang)) units[units.length - 1].after += ' ';
      for (const w of l.words) {
        if (w.k) {
          units.push({ before, w: { ...w, at: w.at == null ? l.s : w.at }, after: '', end: l.e });
          before = '';
        } else if (!units.length) before += w.t;
        else {
          const u = units[units.length - 1];
          const open = (w.t.match(OPENING) || [''])[0];
          // An apostrophe or quote that closes belongs to the word before it.
          if (open && (open !== w.t || /[¿¡«“([「『]/.test(open) || /\s$/.test(u.after))) {
            u.after += w.t.slice(0, w.t.length - open.length);
            before = open;
          } else u.after += w.t;
        }
      }
    }
    const size = (g) => g.reduce((n, u) => n + u.before.length + u.w.t.length + u.after.length, 0);
    const gap = (a, b) => b.w.at - a.w.at;
    // Sentences, and runs between pauses.
    let groups = [];
    let g = [];
    units.forEach((u, i) => {
      g.push(u);
      const next = units[i + 1];
      if (!next || SENTENCE_END.test(u.after) || gap(u, next) >= PAUSE) {
        groups.push(g);
        g = [];
      }
    });
    // Too long: in two, again and again.
    const split = (x) => {
      const n = size(x);
      if (n <= max || x.length < 2) return [x];
      let best = 1;
      let bestScore = Infinity;
      let at = 0;
      for (let i = 1; i < x.length; i++) {
        at += size([x[i - 1]]);
        const score = Math.abs(at / n - 0.5) - (/[,;:、，；：،]/.test(x[i - 1].after) ? 0.22 : 0) - 0.15 * Math.min(1, gap(x[i - 1], x[i]));
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      return split(x.slice(0, best)).concat(split(x.slice(best)));
    };
    groups = groups.flatMap(split);
    // Tiny ones stay with a neighbour.
    const out = [];
    for (const x of groups) {
      const p = out[out.length - 1];
      if (p && Math.min(size(p), size(x)) <= max / 4 && size(p) + size(x) <= max && gap(p[p.length - 1], x[0]) < PAUSE) p.push(...x);
      else out.push(x.slice());
    }
    return out.map((x, i) => {
      const words = [];
      const mark = (t) => {
        const last = words[words.length - 1];
        if (!t) return;
        if (last && !last.k) last.t = (last.t + t).replace(/\s+/g, ' ');
        else words.push({ t: t.replace(/\s+/g, ' '), k: '', at: null });
      };
      x.forEach((u, j) => {
        mark(u.before);
        words.push(guessed ? { ...u.w, at: null } : u.w);
        mark(j === x.length - 1 ? u.after.trimEnd() : u.after);
      });
      const next = out[i + 1];
      return { s: r2(x[0].w.at), e: r2(Math.min(x[x.length - 1].end, next ? next[0].w.at : Infinity)), text: words.map((w) => w.t).join('').trim(), words };
    });
  }

  /** A subtitle file → cues with words for tapping (pure but for SL.tokenize). */
  function buildCues(text, lang) {
    let lines = timedLines(text);
    if (!lines) lines = SL.parse.parseAny(text).map((c) => ({ s: c.start, e: c.end, text: c.text, marks: [] }));
    const cues = [];
    for (const l of lines) {
      // Sound notes ([Música]) go, at their own length, so the words' times still line up.
      const clean = l.text.replace(NOISE, (m) => ' '.repeat(m.length)).replace(/\n/g, ' ');
      if (!/[\p{L}\p{N}]/u.test(clean)) continue;
      const words = [];
      let mi = -1;
      for (const tk of SL.tokenize(clean, lang)) {
        while (mi + 1 < l.marks.length && l.marks[mi + 1][0] <= tk.i + (tk.w ? Math.max(0, tk.t.length - 1) : 0)) mi++;
        const last = words[words.length - 1];
        const t = tk.t.replace(/\s+/g, ' ');
        if (!tk.w && !t) continue;
        if (!tk.w && last && !last.k) last.t = (last.t + t).replace(/\s+/g, ' ');
        else words.push(tk.w ? { t, k: tk.k, at: l.marks.length > 1 && mi >= 0 ? Math.round(l.marks[mi][1] * 100) / 100 : null } : { t, k: '', at: null });
      }
      if (words.length && !words[0].k) words[0].t = words[0].t.trimStart();
      if (words.length && !words[words.length - 1].k) words[words.length - 1].t = words[words.length - 1].t.trimEnd();
      const kept = words.filter((w) => w.t);
      cues.push({ s: Math.round(l.s * 100) / 100, e: Math.round(l.e * 100) / 100, text: clean.replace(/\s+/g, ' ').trim(), words: kept });
    }
    const timed = cues.filter((c) => c.words.some((w) => w.at != null)).length;
    if (timed && timed * 2 >= cues.length) return regroup(cues, lang);
    // Written by people: their lines stay, but one too long for a phone is cut up, its words' times
    // taken from how far into the line they are.
    const long = NO_SPACES.test(lang) ? 30 : 64;
    return cues.flatMap((c) => {
      if (c.text.length <= long) return [c];
      let at = 0;
      const total = c.words.reduce((n, w) => n + w.t.length, 0);
      const words = c.words.map((w) => {
        const t = c.s + ((c.e - c.s) * at) / total;
        at += w.t.length;
        return { ...w, at: w.k ? t : null };
      });
      return regroup([{ ...c, words }], lang, true);
    });
  }

  /** Share of a clip's different words already known (0–100), null without words (pure). */
  function knownShare(cues, statusOf) {
    const all = new Map();
    for (const c of cues) for (const w of c.words) if (w.k && !all.has(w.k)) all.set(w.k, statusOf(w.k));
    let n = 0;
    let known = 0;
    for (const s of all.values()) {
      if (s === 3) continue;
      n++;
      if (s === 2) known++;
    }
    return { pct: n ? Math.round((100 * known) / n) : null, total: n };
  }

  /** Word → status as subtitles show it: its own, else its family's, else the word level's. */
  async function statusResolver(lang) {
    const got = await SL.api.storage.local.get(['w:' + lang, 'wt:' + lang]);
    const map = SL.wordMap(got['w:' + lang]);
    const times = SL.wordMap(got['wt:' + lang]);
    const S = await SL.getSettings();
    const n = SL.levelWords(S, lang);
    const quick = (p, d) => Promise.race([p.catch(() => d), new Promise((r) => setTimeout(() => r(d), 6000))]);
    const [top, fam] = await Promise.all([n ? quick(SL.dict.topWords(lang, n), []) : [], S.wordFamilies === false ? null : quick(SL.dict.familyMap(lang), null)]);
    const level = new Set(top);
    const family = fam && fam.size ? SL.familyResolver(map, fam, times) : () => null;
    return (k) => {
      const own = SL.own(map, k);
      if (own) return own;
      if (SL.hasOwn(times, k)) return 0;
      const f = family(k);
      if (f) return f.status;
      return level.has(k) ? 2 : 0;
    };
  }

  // ------------------------------------------------------------------------------ quiz
  const shuffle = (a, rnd) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const same = (a, b) => String(a).trim().toLocaleLowerCase() === String(b).trim().toLocaleLowerCase();

  /** words: [{ k, t, line, gloss }], spare: other meanings → questions with up to 4 choices (pure). */
  function makeQuiz(words, spare, rnd) {
    rnd = rnd || Math.random;
    const usable = words.filter((w) => w.gloss && !same(w.gloss, w.t) && !same(w.gloss, w.k));
    const out = [];
    for (const w of usable) {
      const wrong = [];
      for (const x of shuffle(usable.map((u) => u.gloss), rnd).concat(shuffle(spare || [], rnd))) {
        if (wrong.length >= 3) break;
        if (x && !same(x, w.gloss) && !same(x, w.t) && !wrong.some((y) => same(x, y))) wrong.push(x);
      }
      if (wrong.length < 2) continue;
      out.push({ k: w.k, t: w.t, line: w.line || '', answer: w.gloss, choices: shuffle(wrong.concat(w.gloss), rnd) });
    }
    return out;
  }

  // ------------------------------------------------------------------------------ channel links
  /** A YouTube link, @name or id → { video } | { channel } | { handle } | null (pure). */
  function parseLink(input) {
    const s = String(input || '').trim();
    if (UC.test(s)) return { channel: s };
    if (/^@[\p{L}\p{N}._·-]{2,60}$/u.test(s)) return { handle: s };
    let u;
    try {
      u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    } catch {
      return null;
    }
    const h = u.hostname.replace(/^(www|m)\./, '');
    if (h === 'youtu.be') return ID.test(u.pathname.slice(1)) ? { video: u.pathname.slice(1) } : null;
    if (h !== 'youtube.com') return null;
    const p = decodeURIComponent(u.pathname).split('/').filter(Boolean);
    if (p[0] === 'channel' && UC.test(p[1] || '')) return { channel: p[1] };
    if (p[0] && p[0][0] === '@') return { handle: p[0] };
    const v = p[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(p[0]) ? p[1] : '';
    return ID.test(v || '') ? { video: v } : null;
  }

  // ------------------------------------------------------------------------------ subtitles, ahead of time
  /** What a video's page says → the languages it has subtitles in; [] when it can't be played in the
   *  app or has none; null when the page doesn't tell (YouTube asked for a sign-in, say) (pure). */
  function subtitleLangs(html) {
    const s = String(html || '');
    const status = (s.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/) || [])[1];
    if (status === 'ERROR' || status === 'UNPLAYABLE' || /"playableInEmbed":false/.test(s)) return [];
    if (status !== 'OK') return null;
    const i = s.indexOf('"captionTracks":[');
    if (i < 0) return [];
    // The list ends where the dubs or the languages to translate into begin: those aren't its own.
    const ends = ['"audioTracks":', '"translationLanguages":', '"defaultAudioTrackIndex":'].map((k) => s.indexOf(k, i)).filter((x) => x > 0);
    const list = s.slice(i, ends.length ? Math.min(...ends) : i + 20000);
    return [...new Set([...list.matchAll(/"languageCode":"([\w-]+)"/g)].map((m) => m[1]))];
  }

  /** The first `count` of the clips that pass `check` (async; true, false or null = can't tell, which
   *  passes), in their order. Looks at `max` at most, a few at a time. */
  async function pickGood(list, count, check, max = 40, width = 5) {
    const ok = [];
    const bad = [];
    let i = 0;
    while (i < list.length && i < max && ok.length < count) {
      const some = list.slice(i, Math.min(i + width, max));
      i += some.length;
      const r = await Promise.all(some.map((x) => Promise.resolve(check(x)).catch(() => null)));
      some.forEach((x, j) => (r[j] === false ? bad : ok).push(x));
    }
    return { ok: ok.slice(0, count), bad, left: Math.max(0, list.length - i) };
  }

  SL.feed = { subtitleLangs, pickGood, parseRSS, rank, timedLines, buildCues, knownShare, makeQuiz, parseLink, fit };
  if (!SL.api || !SL.api.runtime || !SL.api.storage) return; // tests

  // ============================================================================== engine
  const local = SL.api.storage.local;
  let chain = Promise.resolve();
  /** Changes to the stored choices, one after the other. */
  function change(lang, fn) {
    const run = chain.then(async () => {
      const st = await read(lang);
      const r = await fn(st);
      await local.set({ ['feed:' + lang]: st });
      return r;
    });
    chain = run.catch(() => {});
    return run;
  }
  async function read(lang) {
    const key = 'feed:' + lang;
    const v = (await local.get(key))[key];
    const st = v && typeof v === 'object' ? v : {};
    return { seen: st.seen || {}, bad: st.bad || {}, ch: st.ch || {}, own: st.own || [], saved: st.saved || [] };
  }

  const builtIn = (lang) => ((SL.FEED_CHANNELS || {})[lang] || (SL.FEED_CHANNELS || {})[lang.split('-')[0]] || []).map(([id, name, kind, topic]) => ({ id, name, kind, topic }));
  function channelsOf(lang, st) {
    const own = st.own.map((c) => ({ id: c.id, name: c.name, kind: 'native', topic: 'mine', own: true }));
    const ids = new Set(own.map((c) => c.id));
    return own.concat(builtIn(lang).filter((c) => !ids.has(c.id)));
  }

  const rssUrl = (id) => 'https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH' + id.slice(2);
  async function fetchRSS(id) {
    const res = await SL.net.fetchT(rssUrl(id), { credentials: 'omit' }, 12000);
    if (res.status === 404) return { name: '', items: [] }; // a channel without Shorts
    if (!res.ok) throw new Error('YouTube answered ' + res.status);
    return parseRSS(await res.text());
  }

  const pools = new Map(); // lang → { [channel]: { at, items } }
  async function poolFor(lang, chans) {
    const key = 'feedCache:' + lang;
    let cache = pools.get(lang);
    if (!cache) pools.set(lang, (cache = (await local.get(key))[key] || {}));
    const now = Date.now();
    const stale = chans.filter((c) => !cache[c.id] || now - cache[c.id].at > CACHE_MS);
    let failed = 0;
    let lastError = '';
    const q = stale.slice();
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (q.length) {
          const c = q.shift();
          try {
            cache[c.id] = { at: now, items: (await fetchRSS(c.id)).items };
          } catch (e) {
            failed++;
            lastError = String((e && e.message) || e);
          }
        }
      })
    );
    if (stale.length > failed) await local.set({ [key]: cache });
    const out = [];
    for (const c of chans) for (const it of (cache[c.id] && cache[c.id].items) || []) out.push({ ...it, channel: c.id, channelName: c.name, kind: c.kind, topic: c.topic });
    if (!out.length && failed) throw new Error("Couldn't reach YouTube. " + lastError);
    return out;
  }

  // Whether a clip has subtitles, asked before it is in the feed: nobody swipes to one that hasn't.
  const BAD_MS = 7 * 24 * HOUR; // (automatic subtitles can come days after the video)
  const checked = new Map(); // id → its subtitle languages
  async function hasSubtitles(id, lang) {
    let langs = checked.get(id);
    if (!langs) {
      const res = await SL.net.fetchT('https://www.youtube.com/watch?v=' + id, { credentials: 'omit' }, 10000);
      if (!res.ok) return null;
      langs = subtitleLangs(await res.text());
      if (!langs) return null;
      checked.set(id, langs);
    }
    const base = (l) => String(l).toLowerCase().split('-')[0];
    return langs.some((l) => base(l) === base(lang));
  }

  const handlers = {
    async 'feed.next'(m) {
      const lang = SL.normLang(m.lang);
      const st = await read(lang);
      const all = channelsOf(lang, st).filter((c) => !(SL.own(st.ch, c.id) || {}).off);
      const chans = m.topic && m.topic !== 'all' ? all.filter((c) => (m.topic === 'learn' ? c.kind === 'learn' : c.topic === m.topic)) : all;
      if (!chans.length) return { items: [], channels: 0 };
      const pool = await poolFor(lang, chans);
      const skip = new Set(Array.isArray(m.exclude) ? m.exclude : []);
      const now = Date.now();
      const open = pool.filter((x) => !skip.has(x.id) && !(now - (SL.own(st.bad, x.id) || 0) < BAD_MS));
      let fresh = open.filter((x) => !SL.own(st.seen, x.id));
      let again = false;
      if (!fresh.length && open.length) {
        // Everything was watched: the ones seen longest ago come round again.
        fresh = open.sort((a, b) => st.seen[a.id] - st.seen[b.id]).slice(0, 30);
        again = true;
      }
      const words = (await local.get('w:' + lang))['w:' + lang] || {};
      let known = 0;
      for (const k of Object.keys(words)) if (words[k] === 2) known++;
      known += SL.levelWords(await SL.getSettings(), lang);
      const got = await pickGood(rank(fresh, st, { known, recent: m.recent }), Math.max(1, Math.min(30, m.count | 0 || 8)), (x) => hasSubtitles(x.id, lang));
      if (got.bad.length) {
        await change(lang, (s) => {
          for (const x of got.bad) s.bad[x.id] = now;
        });
      }
      const items = got.ok;
      const liked = new Set(st.saved.map((x) => x.id));
      return { items: items.map((x) => ({ ...x, liked: liked.has(x.id) })), channels: chans.length, again, more: got.left > 0 };
    },

    async 'feed.captions'(m) {
      const lang = SL.normLang(m.lang);
      const cues = buildCues(String(m.text || ''), lang);
      const statusOf = await statusResolver(lang);
      const status = {};
      for (const c of cues) for (const w of c.words) if (w.k) status[w.k] = statusOf(w.k);
      return { cues, status, ...knownShare(cues, statusOf) };
    },

    /** what: 'seen' | 'done' (watched to the end) | 'skip' (left at once) | 'like' | 'unlike' | 'less' | 'bad' (no subtitles) */
    async 'feed.signal'(m) {
      const lang = SL.normLang(m.lang);
      if (!ID.test(m.id || '')) return false;
      return change(lang, (st) => {
        const now = Date.now();
        const c = UC.test(m.channel || '') ? (st.ch[m.channel] = { ...(SL.own(st.ch, m.channel) || {}) }) : {};
        const add = { done: 1, skip: -0.5, like: 2, unlike: -2, less: -4, bad: -0.5 }[m.what] || 0;
        if (add) c.score = Math.max(-8, Math.min(8, (c.score || 0) + add));
        if (typeof m.pct === 'number' && isFinite(m.pct)) c.pct = c.pct == null ? m.pct : Math.round(c.pct * 0.7 + m.pct * 0.3);
        if (m.what === 'bad') st.bad[m.id] = now;
        else if (m.what !== 'unlike') st.seen[m.id] = now;
        if (m.what === 'like' || m.what === 'unlike') st.saved = st.saved.filter((x) => x.id !== m.id);
        if (m.what === 'like') st.saved = [{ id: m.id, title: String(m.title || '').slice(0, 200), channel: m.channel || '', channelName: String(m.channelName || '').slice(0, 80), at: now }].concat(st.saved).slice(0, 500);
        for (const k of ['seen', 'bad']) {
          const ids = Object.keys(st[k]);
          if (ids.length > SEEN_MAX) for (const id of ids.sort((a, b) => st[k][a] - st[k][b]).slice(0, ids.length - SEEN_MAX + 200)) delete st[k][id];
        }
        return true;
      });
    },

    async 'feed.channels'(m) {
      const lang = SL.normLang(m.lang);
      const st = await read(lang);
      return channelsOf(lang, st).map((c) => {
        const s = SL.own(st.ch, c.id) || {};
        return { ...c, own: !!c.own, off: !!s.off, score: s.score || 0, pct: s.pct == null ? null : s.pct };
      });
    },
    async 'feed.channel.set'(m) {
      return change(SL.normLang(m.lang), (st) => {
        if (!UC.test(m.id || '')) throw new Error('Not a channel.');
        st.ch[m.id] = { ...(SL.own(st.ch, m.id) || {}), off: !!m.off };
        return true;
      });
    },
    async 'feed.channel.add'(m) {
      const lang = SL.normLang(m.lang);
      const l = parseLink(m.link);
      if (!l || l.video) throw new Error('Paste a channel link, or its @name.');
      let id = l.channel;
      if (!id) {
        const res = await SL.net.fetchT('https://www.youtube.com/' + encodeURI(l.handle), { credentials: 'omit' }, 15000);
        if (res.status === 404) throw new Error(`YouTube has no channel called ${l.handle}.`);
        if (!res.ok) throw new Error('YouTube answered ' + res.status);
        const html = await res.text();
        id = (html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/youtube\.com\/channel\/(UC[\w-]{22})/) || [])[1];
        if (!id) throw new Error(`Couldn't find ${l.handle} on YouTube. Try the channel's full link.`);
      }
      const rss = await fetchRSS(id);
      if (!rss.items.length) throw new Error('This channel has no Shorts.');
      const name = (rss.name || l.handle || id).slice(0, 80);
      await change(lang, (st) => {
        st.own = [{ id, name }].concat(st.own.filter((c) => c.id !== id)).slice(0, 200);
        st.ch[id] = { ...(SL.own(st.ch, id) || {}), off: false };
      });
      return { id, name, count: rss.items.length };
    },
    async 'feed.channel.remove'(m) {
      return change(SL.normLang(m.lang), (st) => {
        st.own = st.own.filter((c) => c.id !== m.id);
        return true;
      });
    },
    /** A word or line said by Google's voice, for the app to play: { data } (MP3, base64). */
    async 'feed.say'(m) {
      return { data: await SL.dict.ttsAudio(m.text, SL.normLang(m.lang)) };
    },
    async 'feed.saved'(m) {
      return (await read(SL.normLang(m.lang))).saved;
    },

    async 'feed.quiz'(m) {
      const lang = SL.normLang(m.lang);
      const tl = SL.normLang(m.native);
      const words = (Array.isArray(m.words) ? m.words : []).filter((w) => w && w.k && w.t).slice(0, 12);
      if (!words.length) return [];
      // Wrong answers: the meanings of other words met in subtitles, then of common words.
      const key = 'seen:' + lang;
      const met = Object.entries((await local.get(key))[key] || {})
        .filter(([k]) => k.length > 2 && !words.some((w) => w.k === k))
        .sort((a, b) => b[1][0] - a[1][0])
        .slice(0, 60)
        .map(([k]) => k);
      const others = shuffle(met, Math.random).slice(0, 10);
      const gl = await SL.glosses(words.map((w) => w.k).concat(others), lang, tl);
      return makeQuiz(words.map((w) => ({ ...w, gloss: SL.own(gl, w.k) || w.gloss || '' })), others.map((k) => SL.own(gl, k)).filter(Boolean)).slice(0, 3);
    },
  };

  SL.api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const h = msg && typeof msg.type === 'string' && SL.hasOwn(handlers, msg.type) ? handlers[msg.type] : null;
    if (!h) return false;
    if (SL.fromWebPage && SL.fromWebPage(sender)) return false;
    Promise.resolve()
      .then(() => h(msg))
      .then((data) => sendResponse({ ok: true, data }), (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
