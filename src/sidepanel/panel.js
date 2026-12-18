/* Subling — beside the page (Chrome's side panel). Shows every line of the video in the window's
 * active tab, follows the one being said, goes to a line when its time is clicked, and opens the
 * usual word card on a word. Nothing here changes the page: it asks the player with the same
 * messages as the toolbar menu (state, seek) and reads the lines it already has (SideLines.readFromPage). */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const L = SL.SideLines;
  const $ = (id) => document.getElementById(id);
  let S = await SL.loadSettings();

  const CLS = ['st-new', 'st-learning', 'st-known', 'st-ignored'];
  let windowId = null;
  let tab = null; // { id, url, title }
  let sig = ''; // what the lines were read from: tab, track ids, line counts
  let cues = [];
  let trans = [];
  let lang = '';
  let now = -1;
  let follow = true;
  let userScrolledAt = 0;
  let timer = 0;
  let busy = false;
  let heldUntil = 0;

  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2400);
  }

  function message(text, button) {
    $('msg').textContent = text;
    if (button) {
      const b = document.createElement('button');
      b.className = 'btn sm';
      b.textContent = button.label;
      b.onclick = button.run;
      $('msg').append(document.createElement('br'), b);
    }
    if (text) {
      $('lines').innerHTML = '';
      $('bar').hidden = true;
      $('hint').hidden = true;
      cues = [];
      trans = [];
      now = -1;
      sig = '';
    }
  }

  function header(st) {
    const l = lang || SL.normLang(S.targetLang);
    if ($('flag').dataset.l !== l) {
      $('flag').dataset.l = l;
      $('flag').innerHTML = SL.flagHTML ? SL.flagHTML(l) : '';
    }
    $('title').textContent = (tab && tab.title) || 'Subling';
    if (!st) return ($('sub').textContent = '');
    const p = st.tracks.find((t) => t.id === st.primary);
    $('sub').textContent = [st.site || '', p ? `${SL.langName(p.lang) || 'Subtitles'} · ${cues.length.toLocaleString()} lines` : ''].filter(Boolean).join(' · ');
  }

  // ------------------------------------------------------------------ reading the tab
  // ?tab=<id> follows one tab instead of the active one (the panel opened as a page, as the tests do).
  const pinned = +new URLSearchParams(location.search).get('tab') || 0;
  async function activeTab() {
    if (pinned) return api.tabs.get(pinned).catch(() => null);
    const [t] = await api.tabs.query({ active: true, windowId });
    return t || null;
  }

  async function tick() {
    clearTimeout(timer);
    if (document.hidden) return; // the panel is closed or covered: look again when it shows
    if (busy) return void (timer = setTimeout(tick, 1000));
    busy = true;
    try {
      await refresh();
    } catch (e) {
      console.warn('Subling beside the page:', e);
    } finally {
      busy = false;
      timer = setTimeout(tick, 500); // the time is exact now: half a second keeps the line close
    }
  }

  async function refresh() {
    const t = await activeTab();
    if (!t || !/^https?:|^file:/.test(t.url || '')) {
      tab = t && { id: t.id, url: t.url || '', title: '' };
      header(null);
      return message('Open a video with subtitles, and every line shows here beside it.');
    }
    if (!tab || tab.id !== t.id || tab.url !== t.url) sig = '';
    tab = { id: t.id, url: t.url, title: t.title || '' };
    let st = null;
    try {
      st = await api.tabs.sendMessage(t.id, { type: 'state' });
    } catch {
      st = null;
    }
    if (!st) {
      header(null);
      return message('Reload the page to use Subling here.', { label: 'Reload the page', run: () => api.tabs.reload(t.id) });
    }
    if (st.noPlayer) {
      header(null);
      return message('No video on this page. Open one with subtitles, and its lines show here.');
    }
    const p = st.tracks.find((x) => x.id === st.primary);
    if (!p) {
      header(st);
      return message(`The video has no subtitles yet. Turn on ${SL.langName(S.targetLang)} subtitles in the player, or make them from the toolbar menu.`);
    }
    const sec = st.tracks.find((x) => x.id === st.secondary);
    const want = [p.id].concat(sec ? [sec.id] : []);
    const nextSig = [t.id, t.url, p.id, p.cues, sec ? sec.id + ':' + sec.cues : ''].join('|');
    // The exact time (and, when they changed, the lines) from the player itself; an older page that
    // doesn't know 'lines' yet is read the old way.
    let at = null;
    try {
      at = await api.tabs.sendMessage(t.id, { type: 'lines', ids: want, cues: nextSig !== sig });
    } catch {
      at = null;
    }
    if (at && at.noPlayer) at = null;
    if (nextSig !== sig) {
      const got = at && at.tracks && at.tracks[p.id] ? at.tracks : await readLines(t.id, want);
      if (!got || !got[p.id]) {
        header(st);
        return message('Subling can’t read the lines on this page.');
      }
      sig = nextSig;
      lang = SL.normLang(got[p.id].lang || p.lang || S.targetLang);
      cues = L.clean(got[p.id].cues);
      trans = sec && got[sec.id] ? L.pair(cues, L.clean(got[sec.id].cues)) : cues.map(() => '');
      $('msg').textContent = '';
      render();
    }
    header(st);
    // The exact time when the player gave it; the state's whole seconds are a guess (their middle).
    // Just after a click on a time, that line stays (the video is still getting there).
    const time = at && isFinite(at.time) ? at.time : st.video ? st.video.time + 0.5 : 0;
    if (Date.now() > heldUntil) setNow(L.activeIndex(cues, time));
  }

  /** The lines, from the frame that has the player (a video can sit in a frame of the page). */
  async function readLines(tabId, ids) {
    let res = [];
    try {
      res = await api.scripting.executeScript({ target: { tabId, allFrames: true }, func: L.readFromPage, args: [ids] });
    } catch {
      return null;
    }
    let best = null;
    for (const r of res || []) {
      const v = r && r.result;
      if (!v || !v[ids[0]]) continue;
      if (!best || v[ids[0]].cues.length > best[ids[0]].cues.length) best = v;
    }
    return best;
  }

  // ------------------------------------------------------------------ drawing
  function lineHTML(c, i) {
    const toks = SL.tokenize(c.text, lang);
    let out = '';
    toks.forEach((tk, ti) => {
      if (!tk.w) return void (out += SL.esc(tk.t));
      const cls = CLS[SL.Words.status(tk.k)] || 'st-new';
      out += `<span class="w ${cls}" tabindex="-1" data-t="${ti}" data-k="${SL.esc(tk.k)}">${SL.esc(tk.t)}</span>`;
    });
    const dir = SL.langInfo(lang).rtl ? 'rtl' : 'auto';
    return (
      `<li class="ln" data-i="${i}"><button class="t" title="Go to ${SL.fmtTime(c.start)}">${SL.fmtTime(c.start)}</button>` +
      `<p class="tx" lang="${SL.esc(lang)}" dir="${dir}">${out}</p><p class="tr" dir="auto">${SL.esc(trans[i] || '')}</p></li>`
    );
  }

  function render() {
    const list = $('lines');
    list.className = 'lines hl-' + (S.highlightStyle || 'underline') + (S.colorWords === false ? ' nocolor' : '') + (S.translationMode === 'blur' ? ' blur' : S.translationMode === 'hide' ? ' notr' : '');
    list.style.setProperty('--sl-new', S.colorNew);
    list.style.setProperty('--sl-learning', S.colorLearning);
    list.innerHTML = cues.map(lineHTML).join('');
    now = -1;
    $('bar').hidden = !cues.length;
    $('hint').hidden = !cues.length;
    filter();
  }

  function recolor() {
    for (const el of $('lines').querySelectorAll('.w')) {
      const want = CLS[SL.Words.status(el.dataset.k)] || 'st-new';
      if (!el.classList.contains(want)) {
        CLS.forEach((c) => el.classList.remove(c));
        el.classList.add(want);
      }
    }
  }

  function setNow(i) {
    if (i === now) return;
    const items = $('lines').children;
    if (items[now]) items[now].classList.remove('now');
    now = i;
    const el = items[i];
    if (!el) return;
    el.classList.add('now');
    el.setAttribute('aria-current', 'true');
    for (const x of $('lines').querySelectorAll('[aria-current]')) if (x !== el) x.removeAttribute('aria-current');
    // Follow the video, unless the reader scrolled away a moment ago or a word card is open.
    if (follow && Date.now() - userScrolledAt > 5000 && !SL.Card.isOpen() && !el.hidden) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function filter() {
    const hits = L.search(cues, trans, $('q').value);
    const items = $('lines').children;
    const set = hits && new Set(hits);
    for (let i = 0; i < items.length; i++) items[i].hidden = !!set && !set.has(i);
    if (hits && !hits.length) $('msg').textContent = 'No line has that.';
    else if ($('msg').textContent === 'No line has that.') $('msg').textContent = '';
  }

  // ------------------------------------------------------------------ actions
  async function seek(i) {
    const c = cues[i];
    if (!c || !tab) return;
    try {
      await api.tabs.sendMessage(tab.id, { type: 'seek', time: c.start });
      heldUntil = Date.now() + 2500;
      setNow(i);
    } catch {
      toast('The video didn’t answer. Reload the page.');
    }
  }

  let openEl = null;
  function lookUp(el) {
    const li = el.closest('.ln');
    const i = +li.dataset.i;
    const c = cues[i];
    const tokens = SL.tokenize(c.text, lang);
    const index = +el.dataset.t;
    if (openEl) openEl.classList.remove('open');
    openEl = el;
    el.classList.add('open');
    // Looking a word up pauses the video, as it does on the video itself.
    if (S.pauseOnLookup !== false && tab) api.tabs.sendMessage(tab.id, { type: 'pause' }).catch(() => {});
    SL.Card.open({
      word: tokens[index].t,
      lang,
      native: S.nativeLang,
      sentence: c.text,
      tokens,
      index,
      cue: c,
      time: c.start,
      rect: el.getBoundingClientRect(),
      title: (tab && tab.title) || '',
      url: (tab && tab.url) || '',
      onClose: () => {
        el.classList.remove('open');
        if (openEl === el) openEl = null;
        if (document.activeElement === document.body) el.focus();
      },
    });
  }

  $('lines').addEventListener('click', (e) => {
    const t = e.target.closest('.t');
    if (t) return void seek(+t.closest('.ln').dataset.i);
    const w = e.target.closest('.w');
    if (w && !(window.getSelection() && String(window.getSelection()).length > 1)) lookUp(w);
  });

  // Keyboard: Tab reaches the times; Right/Left go through a line's words, Up/Down between lines,
  // Enter on a word looks it up (on a time: goes there).
  $('lines').addEventListener('keydown', (e) => {
    const el = e.target;
    const li = el.closest && el.closest('.ln');
    if (!li) return;
    const stops = [li.querySelector('.t'), ...li.querySelectorAll('.w')];
    const at = stops.indexOf(el);
    const move = (x) => x && (e.preventDefault(), x.focus());
    const near = (dir) => {
      let x = dir > 0 ? li.nextElementSibling : li.previousElementSibling;
      while (x && x.hidden) x = dir > 0 ? x.nextElementSibling : x.previousElementSibling;
      return x && x.querySelector('.t');
    };
    if (e.key === 'ArrowRight') move(stops[at + 1]);
    else if (e.key === 'ArrowLeft') move(stops[at - 1]);
    else if (e.key === 'ArrowDown') move(near(1));
    else if (e.key === 'ArrowUp') move(near(-1));
    else if ((e.key === 'Enter' || e.key === ' ') && el.classList.contains('w')) {
      e.preventDefault();
      lookUp(el);
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (SL.Card.isOpen() && !e.target.closest('.w') && !SL.isOurs(e.target)) SL.Card.close();
  });
  window.addEventListener('wheel', () => (userScrolledAt = Date.now()), { passive: true });
  window.addEventListener('touchmove', () => (userScrolledAt = Date.now()), { passive: true });
  window.addEventListener('scroll', () => SL.Card.isOpen() && openEl && SL.Card.position(openEl.getBoundingClientRect()), { passive: true });

  $('follow').onclick = () => {
    follow = !follow;
    $('follow').setAttribute('aria-pressed', String(follow));
    if (follow) {
      userScrolledAt = 0;
      const el = $('lines').children[now];
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  };
  $('q').addEventListener('input', filter);
  $('q').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('q').value) {
      e.stopPropagation();
      $('q').value = '';
      filter();
    }
  });

  // ------------------------------------------------------------------ keeping up
  SL.Words.on(recolor);
  SL.onSettings((s) => {
    S = Object.assign({}, S, s);
    if (cues.length) render();
  });
  document.addEventListener('visibilitychange', () => !document.hidden && tick());
  api.tabs.onActivated.addListener((info) => !pinned && info.windowId === windowId && ((sig = ''), tick()));
  api.tabs.onUpdated.addListener((id, change) => tab && id === tab.id && (change.url || change.status === 'complete') && ((sig = ''), tick()));

  try {
    windowId = (await api.windows.getCurrent()).id;
  } catch {}
  tick();
})();
