/* Subling — bookmarks library: saved subtitle lines grouped by video. */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const $ = (id) => document.getElementById(id);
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
    document.querySelector('.bar').hidden = !all.length;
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
    <div class="tx"><div class="s" lang="${SL.esc(lang)}">${hl(b.text)}</div>${b.translation ? `<div class="t">${hl(b.translation)}</div>` : ''}</div>
    <div class="acts">
      <button class="ib" data-act="open" title="Open" aria-label="Open">${ICON('play')}</button>
      <button class="ib" data-act="anki" title="Add to Anki" aria-label="Add to Anki">${ICON('plus')}</button>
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
          note: { sentence: b.text || '', sentenceTranslation: b.translation || '', lang, url: b.url, title: b.title || '', time: b.time, deck: SL.deckFor(S, lang) },
        });
        toast(r && r.queued ? 'Saved. It goes to Anki when Anki is open.' : `Added to ${(r && r.deck) || SL.deckFor(S, lang)}`);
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

  await load();
})();
