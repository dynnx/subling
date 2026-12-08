/* Subling — library: bookmarks (saved subtitle lines grouped by video), saved words by status, lookup history. */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  let S = await SL.getSettings();
  let all = []; // bookmarks without tombstones, newest first

  const SITES = { youtube: 'YouTube', netflix: 'Netflix', disney: 'Disney+', prime: 'Prime Video', hulu: 'Hulu', max: 'Max', crunchyroll: 'Crunchyroll', generic: '' };
  function siteName(b) {
    if (b.site && SITES[b.site]) return SITES[b.site];
    try {
      return new URL(b.url).hostname.replace(/^www\./, '');
    } catch {
      return b.site || '';
    }
  }

  /** Toast at the bottom; with an action ({ label, run }) it stays a little longer and shows a button. */
  function toast(text, action) {
    const t = $('toast');
    t.textContent = text;
    if (action) {
      const b = document.createElement('button');
      b.textContent = action.label;
      b.onclick = () => {
        t.classList.remove('show');
        action.run();
      };
      t.append(b);
    }
    t.classList.toggle('act', !!action);
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2400);
  }

  async function load() {
    let list;
    try {
      list = await SL.send('bookmarks.list', {});
    } catch {
      // Background without the bookmarks handler (older build): read the store directly.
      const raw = (await api.storage.local.get('bookmarks')).bookmarks || {};
      list = Object.values(raw)
        .filter((b) => b && !b.deleted)
        .sort((a, b) => (b.ts || 0) - (a.ts || 0));
    }
    all = Array.isArray(list) ? list.filter((b) => b && !b.deleted && b.id) : [];
    renderLangs();
    render();
  }

  function renderLangs() {
    const sel = $('lang');
    const cur = sel.value;
    const langs = [...new Set(all.map((b) => SL.normLang(b.lang)).filter(Boolean))].sort((a, b) => SL.langName(a).localeCompare(SL.langName(b)));
    sel.innerHTML =
      '<option value="">All languages</option>' +
      langs.map((l) => `<option value="${SL.esc(l)}">${SL.esc(SL.langName(l))} (${all.filter((b) => SL.normLang(b.lang) === l).length})</option>`).join('');
    sel.value = langs.includes(cur) ? cur : '';
    sel.hidden = langs.length < 2 && !cur;
  }

  const fold = (s) => String(s || '').toLocaleLowerCase();
  function filtered() {
    const q = fold($('q').value.trim());
    const lang = $('lang').value;
    return all.filter(
      (b) => (!lang || SL.normLang(b.lang) === lang) && (!q || fold(b.text).includes(q) || fold(b.translation).includes(q) || fold(b.title).includes(q))
    );
  }

  function hl(text) {
    const s = String(text || '');
    const q = $('q').value.trim();
    if (!q) return SL.esc(s);
    const low = s.toLocaleLowerCase();
    const ql = q.toLocaleLowerCase();
    let out = '';
    let i = 0;
    for (;;) {
      const j = low.indexOf(ql, i);
      if (j < 0 || ql.length === 0 || low.length !== s.length) break;
      out += SL.esc(s.slice(i, j)) + '<mark>' + SL.esc(s.slice(j, j + q.length)) + '</mark>';
      i = j + q.length;
    }
    return out + SL.esc(s.slice(i));
  }

  function groups(list) {
    const map = new Map();
    for (const b of list) {
      const k = b.key || SL.videoKey(b.url);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(b);
    }
    // Videos: most recently bookmarked first. Lines: in the order they play.
    return [...map.values()]
      .map((items) => items.sort((a, b) => (a.time || 0) - (b.time || 0)))
      .sort((a, b) => Math.max(...b.map((x) => x.ts || 0)) - Math.max(...a.map((x) => x.ts || 0)));
  }

  const ICON = (id) => `<svg class="icon"><use href="#i-${id}"/></svg>`;

  function render() {
    const list = filtered();
    const videos = groups(list);
    const nVideos = groups(all).length;
    $('summary').textContent = all.length
      ? `${all.length.toLocaleString()} line${all.length === 1 ? '' : 's'} from ${nVideos.toLocaleString()} video${nVideos === 1 ? '' : 's'}`
      : '';
    $('empty').hidden = all.length > 0;
    $('nomatch').hidden = !all.length || list.length > 0;
    $('bmBar').hidden = !all.length;
    $('tnBookmarks').textContent = all.length ? all.length.toLocaleString() : '';
    $('csv').disabled = !list.length;
    $('list').innerHTML = videos
      .map((items) => {
        const first = items[0];
        const thumb = items.find((b) => typeof b.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(b.thumb));
        const title = first.title || siteName(first) || first.url;
        const lang = SL.normLang(first.lang);
        let href = '';
        try {
          const u = new URL(first.url);
          if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href;
        } catch {}
        return `<section class="card vid">
  <div class="vh">
    ${thumb ? `<img class="thumb" src="${SL.esc(thumb.thumb)}" alt="">` : `<div class="thumb none">${ICON('video')}</div>`}
    <div class="vt">
      ${href ? `<a href="${SL.esc(href)}" target="_blank" rel="noopener" title="${SL.esc(title)}">${SL.esc(title)}</a>` : `<a title="${SL.esc(title)}">${SL.esc(title)}</a>`}
      <div class="meta">${lang ? SL.flagHTML(lang) + `<span>${SL.esc(SL.langName(lang))}</span><span>·</span>` : ''}<span>${SL.esc(siteName(first))}</span></div>
    </div>
    <span class="cnt num">${items.length}</span>
  </div>
  ${items
    .map(
      (b) => `<div class="line" data-id="${SL.esc(b.id)}">
    <button class="time num" data-act="open" title="Open the video here">${SL.esc(SL.fmtTime(b.time || 0))}</button>
    <div class="tx"><div class="s" lang="${SL.esc(lang)}" data-act="study" title="Look up the words of this line">${hl(b.text)}</div>${b.translation ? `<div class="t">${hl(b.translation)}</div>` : ''}</div>
    <div class="acts">
      <button class="ib" data-act="open" title="Open" aria-label="Open">${ICON('play')}</button>
      <button class="ib" data-act="study" title="Look up the words" aria-label="Look up the words">${ICON('words')}</button>
      <button class="ib" data-act="anki" title="Add as a card" aria-label="Add as a card">${ICON('plus')}</button>
      <button class="ib" data-act="copy" title="Copy" aria-label="Copy">${ICON('copy')}</button>
      <button class="ib del" data-act="del" title="Delete" aria-label="Delete">${ICON('trash')}</button>
    </div>
  </div>`
    )
    .join('')}
</section>`;
      })
      .join('');
  }

  async function act(name, b, btn) {
    if (name === 'study') {
      // The line on the Study page: every word opens the lookup card.
      if (String(getSelection() || '').length > 1) return; // selecting text to copy it
      const h = new URLSearchParams({ s: b.text || '', t: b.translation || '', l: SL.normLang(b.lang || ''), title: b.title || '', url: b.url || '', time: String(b.time || 0) });
      api.tabs.create({ url: api.runtime.getURL('study/study.html#' + h.toString()) });
      return;
    }
    if (name === 'open') {
      try {
        await SL.send('bookmarks.open', { id: b.id });
      } catch {
        // Older background: open the page at the time ourselves.
        let url = b.url;
        try {
          const u = new URL(b.url);
          if (/youtube\.com$|youtu\.be$/.test(u.hostname)) u.searchParams.set('t', Math.floor(b.time || 0) + 's');
          url = u.href;
        } catch {}
        api.tabs.create({ url });
      }
      return;
    }
    if (name === 'copy') {
      const text = [b.text, b.translation].filter(Boolean).join('\n');
      try {
        await navigator.clipboard.writeText(text);
        toast('Copied');
      } catch {
        toast('Could not copy');
      }
      return;
    }
    if (name === 'anki') {
      btn.disabled = true;
      try {
        const lang = SL.normLang(b.lang || S.targetLang);
        const r = await SL.send('anki.add', {
          note: { sentence: b.text || '', sentenceTranslation: b.translation || '', lang, url: b.url, title: b.title || '', time: b.time, end: b.end, image: b.thumb || undefined, deck: SL.deckFor(S, lang) },
        });
        toast(SL.cardSavedText(r, SL.deckFor(S, lang)).text);
      } catch (e) {
        toast(e.message);
      }
      btn.disabled = false;
      return;
    }
    if (name === 'del') {
      try {
        await SL.send('bookmarks.remove', { id: b.id });
        all = all.filter((x) => x.id !== b.id);
        renderLangs();
        render();
        toast('Bookmark deleted', {
          label: 'Undo',
          run: () => {
            const { id, ts, key, deleted, ...rest } = b;
            SL.send('bookmarks.add', { bookmark: rest }).then(load, (e) => toast(e.message));
          },
        });
      } catch (e) {
        toast(e.message);
      }
    }
  }

  $('list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.line').dataset.id;
    const b = all.find((x) => x.id === id);
    if (b) act(btn.dataset.act, b, btn);
  });
  $('q').oninput = render;
  $('lang').onchange = render;

  $('csv').onclick = () => {
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
    const rows = groups(filtered())
      .flat()
      .map((b) => [b.title, b.url, SL.fmtTime(b.time || 0), (b.time || 0).toFixed(1), b.text, b.translation, SL.normLang(b.lang), siteName(b), b.ts ? new Date(b.ts).toISOString() : ''].map(cell).join(','));
    const csv = '﻿' + ['video,url,time,seconds,sentence,translation,language,site,saved'].concat(rows).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `subling-bookmarks-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  function renderKey() {
    $('bkKey').textContent = String(S.keyBookmark || 'b').toUpperCase();
  }
  renderKey();
  SL.onSettings((s) => {
    S = s;
    renderKey();
  });

  // Live: another tab bookmarks a line, or sync brings some in.
  let t = 0;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.bookmarks) return;
    clearTimeout(t);
    t = setTimeout(load, 150);
  });

  // ================================================================ saved words
  // storage.local['w:<lang>'] = { word: status } (1 learning, 2 known, 3 ignored; New = not stored),
  // storage.local['wt:<lang>'] = { word: ts } — when each word last changed.
  const ST = [
    [0, 'New', 's-new'],
    [1, 'Learning', 's-learning'],
    [2, 'Known', 's-known'],
    [3, 'Ignored', 's-ignored'],
  ];
  const STN = { 0: 'New', 1: 'Learning', 2: 'Known', 3: 'Ignored' };
  const W = { lang: SL.normLang(S.targetLang), words: {}, times: {}, seen: {}, filter: 'all', sort: 'recent', limit: 300, langs: [], sel: new Set() };

  async function wordLangs() {
    const c = await SL.LangSheet.counts();
    const cur = SL.normLang(S.targetLang);
    return { counts: c, list: [cur].concat(Object.keys(c).filter((l) => l !== cur).sort((a, b) => c[b].total - c[a].total)) };
  }

  async function loadWords() {
    const { counts, list } = await wordLangs();
    if (W.lang && !list.includes(W.lang)) list.push(W.lang);
    W.langs = list;
    $('wLang').innerHTML = list.map((l) => `<option value="${SL.esc(l)}">${SL.esc(SL.langName(l))}${counts[l] ? ` (${counts[l].total.toLocaleString()})` : ''}</option>`).join('');
    $('wLang').value = W.lang;
    $('wLangFlag').innerHTML = SL.flagHTML(W.lang);
    $('wLangName').textContent = SL.langName(W.lang);
    const total = Object.values(counts).reduce((n, c) => n + c.total, 0);
    $('tnWords').textContent = total ? total.toLocaleString() : '';
    const got = await api.storage.local.get(['w:' + W.lang, 'wt:' + W.lang, 'seen:' + W.lang, 'history']);
    W.looked = new Set((Array.isArray(got.history) ? got.history : []).filter((h) => h && h.word && SL.normLang(h.lang) === W.lang).map((h) => SL.normWord(h.word, W.lang)));
    W.words = got['w:' + W.lang] || {};
    W.times = got['wt:' + W.lang] || {};
    W.seen = got['seen:' + W.lang] || {};
    W.sel.clear();
    renderWords();
    loadFamilies(W.lang);
  }

  // Word families (Settings → Forms of a word share its status): To learn next leaves out the
  // forms of words you know (comemos, once comer is known).
  const famCache = new Map();
  function loadFamilies(lang) {
    W.fam = null;
    if (S.wordFamilies === false) return;
    if (!famCache.has(lang)) {
      famCache.set(
        lang,
        SL.send('words.families', { lang }).then(
          (r) => {
            const m = new Map();
            for (const line of String((r && r.pairs) || '').split('\n')) {
              const t = line.indexOf('\t');
              if (t > 0) m.set(line.slice(0, t), line.slice(t + 1));
            }
            return m.size ? m : null;
          },
          () => (famCache.delete(lang), null)
        )
      );
    }
    famCache.get(lang).then((m) => {
      if (!m || W.lang !== lang) return;
      W.fam = m;
      if (W.filter === 'seen') renderWords();
    });
  }

  // "To learn next": words met at least twice in your videos (bg seen.add), not known or ignored yet,
  // most often first.
  function seenList(q) {
    const out = [];
    const inh = W.fam ? SL.familyResolver(W.words, W.fam, W.times) : null;
    for (const [k, e] of Object.entries(W.seen)) {
      if (!Array.isArray(e) || (e[0] | 0) < 2) continue;
      const r = !W.words[k] && inh ? inh(k) : null;
      const st = W.words[k] || (r ? r.status : 0);
      if (st === 2 || st === 3) continue;
      if (q && !fold(k).includes(q) && !fold(e[1] || '').includes(q)) continue;
      out.push([k, st]);
    }
    return out.sort((a, b) => W.seen[b[0]][0] - W.seen[a[0]][0] || a[0].localeCompare(b[0], W.lang));
  }

  /** An example line with its word in bold (escaped). */
  function exMark(line, word) {
    const s = String(line || '');
    if (!word) return SL.esc(s);
    // The whole word ("la", not the "la" in "palabra"); languages without spaces fall back to any match.
    let i = -1;
    try {
      const m = new RegExp(`(^|[^\\p{L}\\p{M}])(${String(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^\\p{L}\\p{M}])`, 'iu').exec(s);
      if (m) i = m.index + m[1].length;
    } catch {}
    if (i < 0) i = s.toLocaleLowerCase().indexOf(String(word).toLocaleLowerCase());
    if (i < 0) return SL.esc(s);
    return SL.esc(s.slice(0, i)) + '<b>' + SL.esc(s.slice(i, i + word.length)) + '</b>' + SL.esc(s.slice(i + word.length));
  }

  // Cards from words to learn next: the line met, translated, through the same path as the
  // one-key card on a video (bg anki.add: Subling's cards, and Anki when it is used).
  async function makeCards(keys, btn) {
    const lang = W.lang;
    const tl = S.nativeLang || 'en';
    const list = keys.slice(0, 50);
    const label = btn.textContent;
    btn.disabled = true;
    let made = 0;
    const tr = (text) => SL.send('translate', { text, sl: lang, tl }).then((r) => (r && r.text) || '', () => '');
    for (const k of list) {
      btn.textContent = `Making cards… ${made + 1} of ${list.length}`;
      const e = W.seen[k] || [];
      const word = e[1] || k;
      const sentence = e[2] || '';
      const [wordTranslation, sentenceTranslation] = await Promise.all([tr(word), sentence ? tr(sentence) : Promise.resolve('')]);
      try {
        await SL.send('anki.add', { note: { word, sentence: sentence || word, wordTranslation, sentenceTranslation, lang, deck: SL.deckFor ? SL.deckFor(S, lang) : S.ankiDeck, title: 'To learn next' } });
        made++;
      } catch {}
    }
    if (made && S.markLearningOnAdd !== false) {
      const fresh = list.filter((k) => !(W.words[k] > 0));
      if (fresh.length) {
        await SL.send('words.set', { lang, words: fresh, status: 1 }).catch(() => {});
        fresh.forEach((k) => ((W.words[k] = 1), (W.times[k] = Date.now())));
      }
    }
    btn.disabled = false;
    btn.textContent = label;
    W.sel.clear();
    renderWords();
    toast(made ? `${made} card${made === 1 ? '' : 's'} made. Study them in Cards.` : 'No cards made');
  }

  const LIKELY_MIN = 15;
  function likelyKnown() {
    const looked = W.looked || new Set();
    return seenList('').filter(([k, st]) => st === 0 && W.seen[k][0] >= LIKELY_MIN && !looked.has(k)).map(([k]) => k);
  }
  $('wSugSel').onclick = () => {
    for (const k of likelyKnown()) W.sel.add(k);
    renderWords();
  };

  function wordList() {
    const q = fold($('wq').value.trim());
    const f = W.filter;
    if (f === 'seen') return seenList(q);
    const az = (a, b) => a[0].localeCompare(b[0], W.lang);
    const recent = (a, b) => (W.times[b[0]] || 0) - (W.times[a[0]] || 0) || az(a, b);
    const SORT = {
      recent,
      oldest: (a, b) => (W.times[a[0]] || 0) - (W.times[b[0]] || 0) || az(a, b),
      az,
      za: (a, b) => az(b, a),
      status: (a, b) => a[1] - b[1] || az(a, b),
    };
    return Object.entries(W.words)
      .filter(([w, st]) => (f === 'all' || String(st) === f) && (!q || fold(w).includes(q)))
      .sort(SORT[W.sort] || recent);
  }

  // Round status buttons: learning, known, ignored (the one set is filled with its colour).
  const ST_BTN = [
    [1, 'Learning', 's-learning', 'learn'],
    [2, 'Known', 's-known', 'check'],
    [3, 'Ignored', 's-ignored', 'ignore'],
  ];
  function stSeg(word, status) {
    return `<span class="st" role="group" aria-label="Status of ${SL.esc(word)}">${ST_BTN.map(
      ([v, name, cls, icon]) => `<button data-st="${v}" class="${cls}${status === v ? ' on' : ''}" aria-pressed="${status === v}" title="${name}" aria-label="${name}">${ICON(icon)}</button>`
    ).join('')}</span>`;
  }

  function ago(ts) {
    if (!ts) return '';
    const d = (Date.now() - ts) / 1000;
    if (d < 60) return 'now';
    if (d < 3600) return Math.round(d / 60) + ' min';
    if (d < 86400) return Math.round(d / 3600) + ' h';
    if (d < 86400 * 30) return Math.round(d / 86400) + ' d';
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
  }

  function renderWords() {
    const entries = Object.entries(W.words);
    const n = { all: entries.length, 1: 0, 2: 0, 3: 0, seen: seenList('').length };
    entries.forEach(([, st]) => (n[st] = (n[st] || 0) + 1));
    $('wSeenN').textContent = n.seen.toLocaleString();
    const seenMode = W.filter === 'seen';
    const has = entries.length || n.seen;
    renderLevel(n[2]);
    $('wKnownN').textContent = n[2].toLocaleString();
    $('wKnownL').textContent = n[2] === 1 ? 'known word' : 'known words';
    $('wLearnN').textContent = n[1].toLocaleString();
    $('wSavedN').textContent = n.all.toLocaleString();
    $('wIgnN').textContent = n[3].toLocaleString();
    document.querySelectorAll('#t-words [data-f]').forEach((b) => b.setAttribute('aria-pressed', String(W.filter === b.dataset.f)));
    $('wFilter').innerHTML = [
      ['all', 'All words'],
      ['1', 'Learning'],
      ['2', 'Known'],
      ['3', 'Ignored'],
      ['seen', 'To learn next'],
    ]
      .map(([v, name]) => `<option value="${v}">${name} (${(n[v] || 0).toLocaleString()})</option>`)
      .join('');
    $('wFilter').value = W.filter;
    $('wSort').value = W.sort;
    const list = wordList();
    const shown = list.slice(0, W.limit);
    // Selection: only words still listed stay selected.
    const listed = new Set(list.map(([w]) => w));
    for (const w of [...W.sel]) if (!listed.has(w)) W.sel.delete(w);
    $('wEmpty').hidden = !!has;
    $('wEmptyLang').textContent = SL.langName(W.lang);
    $('wTable').parentElement.hidden = !has;
    $('wSelBar').hidden = !has;
    document.querySelector('#t-words .wtools').hidden = !has;
    $('wSort').disabled = seenMode;
    $('wLearnTop').hidden = !seenMode || !n.seen;
    $('wBulkCards').hidden = !seenMode;
    $('t-words').classList.toggle('seen', seenMode);
    // Met many times and never looked up: probably known already.
    const likely = seenMode ? likelyKnown() : [];
    $('wSug').hidden = !likely.length;
    if (likely.length)
      $('wSugT').textContent = `${likely.length.toLocaleString()} ${likely.length === 1 ? 'word' : 'words'} you have met ${LIKELY_MIN} times or more and never looked up. You probably know ${likely.length === 1 ? 'it' : 'them'}: select, check, and mark Known.`;
    $('wLearnTop').textContent = n.seen >= 10 ? 'Practise the top 10' : `Practise ${n.seen === 1 ? 'this word' : `these ${n.seen}`}`;
    $('wCsv').disabled = $('wTsv').disabled = !has;
    $('wTable').innerHTML = shown.length
      ? shown
          .map(
            ([w, st]) =>
              `<div class="wrow${W.sel.has(w) ? ' sel' : ''}" role="listitem" data-w="${SL.esc(w)}"><label class="wck"><input type="checkbox" data-wsel${W.sel.has(w) ? ' checked' : ''} aria-label="Select ${SL.esc(w)}"></label><span class="w" lang="${SL.esc(W.lang)}">${SL.esc(seenMode ? (W.seen[w] && W.seen[w][1]) || w : w)}${
                seenMode && W.seen[w] && W.seen[w][2] ? `<span class="ex">${exMark(W.seen[w][2], (W.seen[w] && W.seen[w][1]) || w)}</span>` : ''
              }</span>${
                seenMode
                  ? `<span class="when" title="Met ${W.seen[w][0].toLocaleString()} times in your videos">${W.seen[w][0].toLocaleString()}×</span>`
                  : `<span class="when" title="${W.times[w] ? SL.esc(new Date(W.times[w]).toLocaleString()) : ''}">${ago(W.times[w])}</span>`
              }${stSeg(w, st)}<button class="ib del" data-wdel title="Remove (back to New)" aria-label="Remove ${SL.esc(w)}">${ICON('x')}</button></div>`
          )
          .join('')
      : `<div class="more">${
          seenMode && !n.seen
            ? `Watch something in ${SL.esc(SL.langName(W.lang))} with subtitles: the words you meet most often, and don’t know yet, show here.`
            : 'No words match.'
        }</div>`;
    $('wMore').innerHTML =
      list.length > shown.length ? `Showing ${shown.length.toLocaleString()} of ${list.length.toLocaleString()} <button class="btn sm" id="wMoreBtn">Show more</button>` : '';
    const mb = $('wMoreBtn');
    if (mb)
      mb.onclick = () => {
        W.limit += 600;
        renderWords();
      };
    renderSel(shown);
  }

  function renderSel(shown) {
    shown = shown || wordList().slice(0, W.limit);
    const k = W.sel.size;
    $('wSelN').textContent = `${k.toLocaleString()} selected`;
    $('wBulk').hidden = !k;
    const all = $('wAll');
    all.checked = k > 0 && shown.every(([w]) => W.sel.has(w));
    all.indeterminate = k > 0 && !all.checked;
  }

  /** Of words being set to New, those that take their family's status now: sent as explicit so
   *  they stay New (the same rule as on the page). */
  function explicitNew(words, status, lang) {
    if (status || lang !== W.lang || !W.fam) return [];
    const inh = SL.familyResolver(W.words, W.fam, W.times);
    return words.filter((w) => !W.words[w] && inh(w));
  }
  /** The statuses and change times here, as the background keeps them after words.set. */
  function noteSet(words, status, explicit) {
    const now = Date.now();
    const ex = new Set(explicit);
    for (const w of words) {
      const was = W.words[w] || 0;
      if (status) W.words[w] = status;
      else delete W.words[w];
      if (was !== (status || 0) || (ex.has(w) && !(w in W.times))) W.times[w] = now;
    }
  }

  async function setWord(word, status, lang = W.lang) {
    const prev = (lang === W.lang ? W.words[word] : 0) || 0;
    const explicit = explicitNew([word], status, lang);
    try {
      await SL.send('words.set', { lang, words: [word], status, explicit });
    } catch (e) {
      return toast(e.message);
    }
    if (lang === W.lang) noteSet([word], status, explicit);
    return prev;
  }

  $('wTable').addEventListener('change', (e) => {
    const box = e.target.closest('[data-wsel]');
    const row = box && box.closest('.wrow');
    if (!row) return;
    if (box.checked) W.sel.add(row.dataset.w);
    else W.sel.delete(row.dataset.w);
    row.classList.toggle('sel', box.checked);
    renderSel();
  });
  $('wAll').onchange = (e) => {
    const shown = wordList().slice(0, W.limit);
    if (e.target.checked) shown.forEach(([w]) => W.sel.add(w));
    else W.sel.clear();
    renderWords();
  };
  $('wBulk').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bulk]');
    if (!b || !W.sel.size) return;
    if (b.dataset.bulk === 'cards') return makeCards([...W.sel], b);
    const status = +b.dataset.bulk;
    const words = [...W.sel];
    const prev = words.map((w) => [w, W.words[w] || 0]);
    const explicit = explicitNew(words, status, W.lang);
    try {
      await SL.send('words.set', { lang: W.lang, words, status, explicit });
    } catch (err) {
      return toast(err.message);
    }
    noteSet(words, status, explicit);
    W.sel.clear();
    renderWords();
    const what = status ? STN[status].toLowerCase() : 'New again';
    toast(`${words.length.toLocaleString()} word${words.length === 1 ? '' : 's'} ${status ? 'marked ' + what : what}`, {
      label: 'Undo',
      run: async () => {
        for (const st of [0, 1, 2, 3]) {
          const ws = prev.filter(([, p]) => p === st).map(([w]) => w);
          if (ws.length) await SL.send('words.set', { lang: W.lang, words: ws, status: st }).catch(() => {});
        }
        prev.forEach(([w, p]) => (p ? (W.words[w] = p) : delete W.words[w]));
        renderWords();
      },
    });
  });
  // To learn next: a click on the word shows its translation (and the line's) under it.
  const trCache = new Map();
  async function showTranslation(row) {
    const k = row.dataset.w;
    const box = row.querySelector('.w');
    let el = box.querySelector('.tr');
    if (el) return el.remove();
    el = document.createElement('span');
    el.className = 'tr';
    el.textContent = '…';
    box.appendChild(el);
    const e = W.seen[k] || [];
    const key = W.lang + '|' + k;
    if (!trCache.has(key)) {
      const tl = S.nativeLang || 'en';
      const tr = (text) => SL.send('translate', { text, sl: W.lang, tl }).then((r) => (r && r.text) || '', () => '');
      trCache.set(key, Promise.all([tr(e[1] || k), e[2] ? tr(e[2]) : Promise.resolve('')]));
    }
    const [wt, st] = await trCache.get(key);
    el.textContent = wt ? (st ? `${wt} · ${st}` : wt) : 'No translation right now.';
  }

  $('wTable').addEventListener('click', async (e) => {
    const row = e.target.closest('.wrow');
    if (!row) return;
    if (W.filter === 'seen' && e.target.closest('.w') && !e.target.closest('button,input,label')) return showTranslation(row);
    const w = row.dataset.w;
    const b = e.target.closest('[data-st],[data-wdel]');
    if (!b) return;
    const status = b.hasAttribute('data-wdel') ? 0 : +b.dataset.st;
    const prev = await setWord(w, status);
    if (prev === undefined) return;
    if (!status || (W.filter === 'seen' && status !== 1)) {
      renderWords();
      if (status) return;
      toast(`“${w}” is New again`, { label: 'Undo', run: () => setWord(w, prev).then(renderWords) });
    } else {
      // Keep the row where it is (it would jump to the top as "recent"); update its buttons.
      row.querySelectorAll('[data-st]').forEach((x) => {
        x.classList.toggle('on', +x.dataset.st === status);
        x.setAttribute('aria-pressed', String(+x.dataset.st === status));
      });
      updateCounts();
    }
  });
  // The most-met words go to the home base's practice (home.js practiceFromVideo reads practiceSet).
  $('wLearnTop').onclick = async () => {
    const words = seenList('')
      .slice(0, 10)
      .map(([k]) => ({ word: (W.seen[k] && W.seen[k][1]) || k, sentence: (W.seen[k] && W.seen[k][2]) || '' }));
    if (!words.length) return;
    await api.storage.local.set({ practiceSet: { lang: W.lang, title: 'To learn next', words, at: Date.now() } });
    location.href = '../home/home.html#practice';
  };
  // The counts in the header, without redrawing the list.
  function updateCounts() {
    const n = { all: 0, 1: 0, 2: 0, 3: 0 };
    Object.values(W.words).forEach((st) => (n.all++, (n[st] = (n[st] || 0) + 1)));
    LV.known = n[2];
    $('wKnownN').textContent = n[2].toLocaleString();
    $('wKnownL').textContent = n[2] === 1 ? 'known word' : 'known words';
    $('wLearnN').textContent = n[1].toLocaleString();
    $('wSavedN').textContent = n.all.toLocaleString();
    $('wIgnN').textContent = n[3].toLocaleString();
    n.seen = seenList('').length;
    $('wSeenN').textContent = n.seen.toLocaleString();
    [...$('wFilter').options].forEach((o) => (o.textContent = o.textContent.replace(/\([\d,.\s]+\)$/, `(${(n[o.value] || 0).toLocaleString()})`)));
  }
  const setFilter = (f) => {
    W.filter = W.filter === f && f !== 'all' ? 'all' : f; // a second click on the same count shows everything again
    W.limit = 300;
    renderWords();
  };
  document.querySelector('#t-words .whero').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-f]');
    if (b) setFilter(b.dataset.f);
  });
  $('wFilter').onchange = () => {
    W.filter = $('wFilter').value;
    W.limit = 300;
    renderWords();
  };
  $('wSort').onchange = () => {
    W.sort = $('wSort').value;
    renderWords();
  };
  $('wq').oninput = () => {
    W.limit = 300;
    renderWords();
  };
  $('wLang').onchange = () => {
    W.lang = $('wLang').value;
    W.limit = 300;
    history.replaceState(null, '', '#words/' + encodeURIComponent(W.lang));
    loadWords();
  };

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('wCsv').onclick = () => {
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = wordList().map(([w, st]) => [w, STN[st] || st, W.times[w] ? new Date(W.times[w]).toISOString() : ''].map(cell).join(','));
    download(`subling-words-${W.lang}.csv`, '﻿' + ['word,status,changed'].concat(rows).join('\r\n'), 'text/csv');
  };
  // Anki: File → Import, "Fields separated by: Tab". Front = the word, Back = its status; tags from the status.
  $('wTsv').onclick = () => {
    const clean = (v) => String(v).replace(/[\t\r\n]+/g, ' ');
    const rows = wordList().map(([w, st]) => [clean(w), STN[st] || '', `subling subling::${(STN[st] || 'new').toLowerCase()} lang::${W.lang}`].join('\t'));
    download(`subling-words-${W.lang}-anki.txt`, ['#separator:tab', '#html:false', '#tags column:3'].concat(rows).join('\n'), 'text/plain');
  };

  // ================================================================ history
  let hist = [];
  const histStatus = {}; // lang -> { word: status }
  async function loadHistory() {
    hist = ((await api.storage.local.get('history')).history || []).filter((x) => x && x.word);
    const langs = [...new Set(hist.map((x) => SL.normLang(x.lang)).filter(Boolean))];
    const got = await api.storage.local.get(langs.map((l) => 'w:' + l));
    langs.forEach((l) => (histStatus[l] = got['w:' + l] || {}));
    $('tnHistory').textContent = hist.length ? hist.length.toLocaleString() : '';
    const sel = $('hLang');
    const cur = sel.value;
    sel.innerHTML = '<option value="">All languages</option>' + langs.sort((a, b) => SL.langName(a).localeCompare(SL.langName(b))).map((l) => `<option value="${SL.esc(l)}">${SL.esc(SL.langName(l))}</option>`).join('');
    sel.value = langs.includes(cur) ? cur : '';
    sel.hidden = langs.length < 2;
    renderHistory();
  }

  function dayLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    const y = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }

  function markWord(sentence, word) {
    const s = String(sentence || '');
    const i = s.toLocaleLowerCase().indexOf(String(word).toLocaleLowerCase());
    if (i < 0 || !word) return SL.esc(s);
    return SL.esc(s.slice(0, i)) + '<mark>' + SL.esc(s.slice(i, i + word.length)) + '</mark>' + SL.esc(s.slice(i + word.length));
  }

  function renderHistory() {
    const q = fold($('hq').value.trim());
    const lang = $('hLang').value;
    const list = hist.filter((x) => (!lang || SL.normLang(x.lang) === lang) && (!q || fold(x.word).includes(q) || fold(x.sentence).includes(q) || fold(x.title).includes(q)));
    $('hEmpty').hidden = hist.length > 0;
    $('hClear').disabled = !hist.length;
    const days = [];
    for (const x of list.slice(0, 500)) {
      const label = dayLabel(x.at || 0);
      if (!days.length || days[days.length - 1].label !== label) days.push({ label, items: [] });
      days[days.length - 1].items.push(x);
    }
    $('hList').innerHTML = days.length
      ? days
          .map(
            (d) => `<section class="card hday"><h3>${SL.esc(d.label)}</h3>${d.items
              .map((x) => {
                const l = SL.normLang(x.lang);
                const k = SL.normWord(x.word, l);
                const st = (histStatus[l] || {})[k] || 0;
                let href = '';
                try {
                  const u = new URL(x.url);
                  if (u.protocol === 'https:' || u.protocol === 'http:') href = u.href;
                } catch {}
                return `<div class="hrow" data-hw="${SL.esc(x.word)}" data-hl="${SL.esc(l)}"><span class="hw">${SL.flagHTML(l)}<b lang="${SL.esc(l)}">${SL.esc(x.word)}</b></span>${stSeg(x.word, st)}${
                  x.sentence ? `<div class="sent" lang="${SL.esc(l)}">${markWord(x.sentence, x.word)}</div>` : ''
                }<div class="src"><span>${x.at ? new Date(x.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''}</span>${
                  href ? `<span>·</span><a href="${SL.esc(href)}" target="_blank" rel="noopener" title="${SL.esc(x.title || href)}">${SL.esc(x.title || new URL(href).hostname)}</a>` : x.title ? `<span>· ${SL.esc(x.title)}</span>` : ''
                }</div></div>`;
              })
              .join('')}</section>`
          )
          .join('')
      : hist.length
        ? '<div class="empty small muted">Nothing matches.</div>'
        : '';
  }
  $('hList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-st]');
    const row = e.target.closest('.hrow');
    if (!b || !row) return;
    const l = row.dataset.hl;
    const w = row.dataset.hw;
    const st = +b.dataset.st;
    await setWord(w, st, l);
    const k = SL.normWord(w, l);
    histStatus[l] = histStatus[l] || {};
    if (st) histStatus[l][k] = st;
    else delete histStatus[l][k];
    // Every row of that word shows the new status.
    $$('.hrow').forEach((r) => {
      if (r.dataset.hl !== l || SL.normWord(r.dataset.hw, l) !== k) return;
      r.querySelectorAll('[data-st]').forEach((x) => {
        x.classList.toggle('on', +x.dataset.st === st);
        x.setAttribute('aria-pressed', String(+x.dataset.st === st));
      });
    });
  });
  $('hq').oninput = renderHistory;
  $('hLang').onchange = renderHistory;
  $('hClear').onclick = async () => {
    if (!confirm('Clear the list of looked-up words? Your saved words stay.')) return;
    await api.storage.local.set({ history: [] });
    loadHistory();
  };

  // ================================================================ level check
  // A few words from each band of the frequency list; tick the ones you know. Subling estimates
  // how many words you know and marks the common ones known (every band you know 80% or more of),
  // and the ticked ones. Offered while a language has fewer than 500 known words.
  const LV = { state: '', lang: '', bands: null, order: [], ticked: new Set(), result: null, known: 0, dismissed: null };
  const lvEsc = SL.esc;
  async function startLevel() {
    LV.state = 'loading';
    LV.lang = W.lang;
    renderLevel();
    try {
      const r = await SL.send('words.levelSample', { lang: W.lang });
      if (LV.state !== 'loading' || LV.lang !== W.lang) return;
      LV.bands = r.bands;
      LV.ticked = new Set(r.bands.flatMap((b) => b.known));
      const all = r.bands.flatMap((b) => b.words);
      for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [all[i], all[j]] = [all[j], all[i]];
      }
      LV.order = all;
      LV.state = 'test';
    } catch (e) {
      LV.state = 'error';
      LV.error = String((e && e.message) || e);
    }
    renderLevel();
    const first = $('wLevel').querySelector('.lv-w');
    if (first) first.focus({ preventScroll: true });
  }
  async function applyLevel() {
    const bands = LV.bands.map((b) => ({ from: b.from, to: b.to, shown: b.words.length, known: b.words.filter((w) => LV.ticked.has(w)).length }));
    LV.state = 'saving';
    renderLevel();
    try {
      LV.result = await SL.send('words.levelApply', { lang: LV.lang, bands, words: [...LV.ticked] });
      LV.state = 'result';
    } catch (e) {
      LV.state = 'error';
      LV.error = String((e && e.message) || e);
    }
    await loadWords();
  }
  function setDismissed(lang, on) {
    LV.dismissed = Object.assign({}, LV.dismissed, { [lang]: on });
    return api.storage.local.set({ levelDismissed: LV.dismissed });
  }
  function renderLevel(known) {
    const el = $('wLevel');
    if (!el) return;
    if (known != null) LV.known = known;
    // a test or its result belongs to one language
    if (LV.state && LV.state !== 'loading' && LV.lang !== W.lang) LV.state = '';
    if (LV.state === 'test' && el.querySelector('.lv-grid')) return; // keep the ticks and focus
    const name = lvEsc(SL.langName(W.lang));
    let h = '';
    if (!LV.state) {
      if (LV.dismissed === null) {
        LV.dismissed = {};
        api.storage.local.get('levelDismissed').then((g) => {
          LV.dismissed = g.levelDismissed || {};
          renderLevel();
        });
        el.hidden = true;
        return;
      }
      if (LV.known >= 500 || LV.dismissed[W.lang]) {
        el.hidden = true;
        el.innerHTML = '';
        return;
      }
      h = `<div class="lv-row"><div class="grow"><div class="lv-t">Know some ${name} already?</div><div class="muted small">Tick the words you know in a short check. Subling marks the common ones known, so the underlines and translations go to the words you don’t know yet.</div></div><button class="btn primary" data-lv="start">Check my level</button><button class="btn" data-lv="dismiss">Not now</button></div>`;
    } else if (LV.state === 'loading' || LV.state === 'saving') {
      h = `<div class="lv-row"><span class="muted">${LV.state === 'loading' ? `Picking ${name} words…` : 'Marking your words…'}</span></div>`;
    } else if (LV.state === 'error') {
      h = `<div class="lv-row"><span class="grow">${lvEsc(LV.error)}</span><button class="btn" data-lv="close">Close</button></div>`;
    } else if (LV.state === 'test') {
      const lang = lvEsc(W.lang);
      h = `<div><div class="lv-t">Which of these ${name} words do you know?</div><div class="muted small">Tick the ones you know the meaning of, without guessing: a word marked known loses its underline and translation. They go from very common to rare.</div></div>
        <div class="lv-grid" role="group" aria-label="Words">${LV.order.map((w) => `<button class="lv-w" lang="${lang}" data-w="${lvEsc(w)}" aria-pressed="${LV.ticked.has(w)}">${lvEsc(w)}</button>`).join('')}</div>
        <div class="lv-row"><span class="grow muted small" id="lvN">${LV.ticked.size} of ${LV.order.length} ticked</span><button class="btn" data-lv="cancel">Cancel</button><button class="btn primary" data-lv="done">Done</button></div>`;
    } else if (LV.state === 'result') {
      const r = LV.result;
      const what = r.mark
        ? `The ${r.mark.toLocaleString()} most common ${name} words are now marked known${r.added ? '' : ' (you had them already)'}, with the ones you ticked.`
        : r.added
        ? `The ${r.added.toLocaleString()} word${r.added === 1 ? '' : 's'} you ticked ${r.added === 1 ? 'is' : 'are'} marked known. The most common words stay new, with their translations: they are the ones to learn first.`
        : 'Nothing was marked known. The most common words keep their translations: they are the ones to learn first.';
      h = `<div class="lv-row"><div class="grow"><div class="lv-big">About ${r.estimate.toLocaleString()} ${name} words</div><div class="muted small">${what}</div></div>${r.added ? '<button class="btn" data-lv="undo">Undo</button>' : ''}<button class="btn" data-lv="close">Close</button></div>`;
    }
    el.innerHTML = h;
    el.hidden = false;
  }
  $('wLevel').addEventListener('click', async (e) => {
    const w = e.target.closest('.lv-w');
    if (w) {
      const on = !LV.ticked.has(w.dataset.w);
      if (on) LV.ticked.add(w.dataset.w);
      else LV.ticked.delete(w.dataset.w);
      w.setAttribute('aria-pressed', String(on));
      $('lvN').textContent = `${LV.ticked.size} of ${LV.order.length} ticked`;
      return;
    }
    const b = e.target.closest('[data-lv]');
    if (!b) return;
    const act = b.dataset.lv;
    if (location.hash === '#level' && act !== 'start' && act !== 'done') history.replaceState(null, '', '#words');
    if (act === 'start') startLevel();
    else if (act === 'done') applyLevel();
    else if (act === 'cancel') {
      LV.state = '';
      renderLevel();
    } else if (act === 'close' || act === 'dismiss') {
      LV.state = '';
      await setDismissed(W.lang, true);
      renderLevel();
    } else if (act === 'undo') {
      const r = await SL.send('words.knowTop.undo', { lang: LV.lang });
      toast(r.removed ? `Undone: ${r.removed.toLocaleString()} words are new again.` : 'Nothing to undo.');
      LV.state = '';
      await setDismissed(LV.lang, false);
      await loadWords();
    }
  });

  // ================================================================ tabs
  const TABS = ['bookmarks', 'words', 'history'];
  function route() {
    let [tab, arg] = location.hash.slice(1).split('/');
    // #level (from the popup and Get started): the level check on the words page
    if (tab === 'level') {
      tab = 'words';
      startLevel();
    }
    const t = TABS.includes(tab) ? tab : 'bookmarks';
    for (const x of TABS) {
      $('t-' + x).hidden = x !== t;
      const a = document.querySelector(`[data-tab="${x}"]`);
      a.classList.toggle('on', x === t);
      a.setAttribute('aria-selected', String(x === t));
    }
    const name = { bookmarks: 'Bookmarks', words: 'Words', history: 'History' }[t];
    document.title = name + ' · Subling';
    if ($('libTitle')) $('libTitle').textContent = name;
    if (t === 'words') {
      if (arg) W.lang = SL.normLang(decodeURIComponent(arg));
      loadWords();
    }
    if (t === 'history') loadHistory();
  }
  window.addEventListener('hashchange', route);

  // Live: words change in a video tab, or sync brings changes.
  let wt = 0;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.history && !$('t-history').hidden) loadHistory();
    if (Object.keys(changes).some((k) => k === 'w:' + W.lang) && !$('t-words').hidden) {
      clearTimeout(wt);
      wt = setTimeout(loadWords, 300);
    }
  });

  route();
  await load();
  // Tab counts for the tabs not shown yet.
  wordLangs().then(({ counts }) => {
    const total = Object.values(counts).reduce((n, c) => n + c.total, 0);
    $('tnWords').textContent = total ? total.toLocaleString() : '';
  });
  api.storage.local.get('history').then(({ history: h }) => ($('tnHistory').textContent = h && h.length ? h.length.toLocaleString() : ''));
})();

