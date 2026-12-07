/* Subling — toolbar popup. */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const $ = (id) => document.getElementById(id);
  let S = await SL.getSettings();
  const shortName = SL.LangSheet.shortName;

  const UA = navigator.userAgent;
  const isFirefox = /Firefox\//.test(UA);
  const isSafari = /Safari\//.test(UA) && !/Chrome|Chromium|Edg\//.test(UA);
  const isMac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || UA);

  $('version').textContent = 'v' + api.runtime.getManifest().version;

  // The tab the popup is about. Opened as a page (tests, or a pinned tab), ?tab=<id> picks one.
  let tab = null;
  const qTab = +new URLSearchParams(location.search).get('tab');
  try {
    tab = qTab ? await api.tabs.get(qTab) : (await api.tabs.query({ active: true, currentWindow: true }))[0];
  } catch {}
  const tabUrl = (tab && tab.url) || '';
  const webTab = /^https?:/.test(tabUrl);
  let host = '';
  try {
    host = webTab ? new URL(tabUrl).hostname : '';
  } catch {}

  const close = () => window.close();
  const openOptions = (hash) => SL.send('openOptions', hash ? { hash } : {}).then(close, close);
  const openPage = (path) => api.tabs.create({ url: api.runtime.getURL(path) }).then(close, close);

  // ------------------------------------------------------------ words per language
  let wordCounts = {}; // { lang: { known, learning, ignored, total } }
  async function loadWordCounts() {
    wordCounts = await SL.LangSheet.counts();
    renderKnown();
  }
  function renderKnown() {
    const c = wordCounts[SL.normLang(S.targetLang)] || { known: 0, learning: 0 };
    $('knownN').textContent = c.known.toLocaleString();
    $('knownPill').title = `${c.known.toLocaleString()} known · ${c.learning.toLocaleString()} learning — open the word list`;
  }
  $('knownPill').onclick = () => openPage('library/library.html#words');

  // ------------------------------------------------------------ header
  function renderHeader() {
    const t = SL.langInfo(S.targetLang);
    $('langFlag').innerHTML = SL.flagHTML(t.code);
    $('langTitle').textContent = shortName(t.code);
    $('langTitle').title = t.name + (t.native !== t.name ? ' — ' + t.native : '');
    $('langSub').textContent = 'to ' + shortName(SL.normLang(S.nativeLang));
    $('langBtn').setAttribute('aria-label', `Learning ${t.name}. Change language`);
    $('targetLang').value = t.code;
    $('findLabel').textContent = hasPlayer ? 'Find videos' : `Find ${shortName(t.code)} videos`;
  }

  $('enabled').checked = S.enabled;
  document.body.classList.toggle('off', !S.enabled);
  $('enabled').onchange = async (e) => {
    document.body.classList.toggle('off', !e.target.checked);
    S = await SL.setSettings({ enabled: e.target.checked });
  };

  // ------------------------------------------------------------ segmented controls
  function seg(id, value) {
    for (const b of $(id).querySelectorAll('button')) {
      b.classList.toggle('on', b.dataset.v === value);
      b.setAttribute('aria-pressed', String(b.dataset.v === value));
    }
  }
  function renderControls() {
    seg('siteSeg', (S.disabledSites || []).includes(host) ? 'off' : 'on');
    seg('modeSeg', S.renderMode === 'light' ? 'light' : 'full');
    $('glossSel').value = ['unknown', 'all'].includes(S.wordGlosses) ? S.wordGlosses : 'none';
    const pm = SL.PLAY_MODES.find((m) => m[0] === S.playMode) || SL.PLAY_MODES[0];
    $('playMode').value = pm[0];
    $('playMode').title = pm[2];
  }
  $('playMode').innerHTML = SL.PLAY_MODES.map(([v, name]) => `<option value="${SL.esc(v)}">${SL.esc(name)}</option>`).join('');
  $('playMode').onchange = async (e) => {
    S = await SL.setSettings({ playMode: e.target.value });
    renderControls();
  };
  $('glossSel').onchange = async (e) => {
    S = await SL.setSettings({ wordGlosses: e.target.value });
  };
  $('siteRow').hidden = !host;
  $('hostName').textContent = host;
  $('hostName').title = host;
  $('siteSeg').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || !host) return;
    const list = new Set(S.disabledSites || []);
    if (b.dataset.v === 'on') list.delete(host);
    else list.add(host);
    seg('siteSeg', b.dataset.v);
    S = await SL.setSettings({ disabledSites: [...list] });
  };
  $('modeSeg').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    seg('modeSeg', b.dataset.v);
    S = await SL.setSettings({ renderMode: b.dataset.v });
  };

  // Info tip: on hover or keyboard focus.
  const tipBtn = $('modeTipBtn');
  const tipShow = (on) => ($('modeTip').hidden = !on);
  tipBtn.addEventListener('mouseenter', () => tipShow(true));
  tipBtn.addEventListener('mouseleave', () => tipShow(false));
  tipBtn.addEventListener('focus', () => tipShow(true));
  tipBtn.addEventListener('blur', () => tipShow(false));
  tipBtn.addEventListener('click', () => tipShow($('modeTip').hidden));

  // ------------------------------------------------------------ capture permission (Chrome)
  async function captureRow() {
    if (isFirefox || isSafari || !api.tabCapture || !tab || !/^https?:|^file:/.test(tabUrl)) return;
    let st = null;
    try {
      st = await SL.send('capture.status', { tabId: tab.id });
    } catch {}
    if (st && st.supported === false) return;
    $('capRow').hidden = false;
    setCapture(!!(st && st.allowed));
    // The shortcut the user actually has (they can change it at chrome://extensions/shortcuts).
    let keys = isMac ? ['⌥', 'R'] : ['Alt', 'R'];
    try {
      const cmd = (await api.commands.getAll()).find((c) => c.name === 'allow-capture');
      if (cmd) keys = cmd.shortcut ? (isMac ? [...cmd.shortcut.replace(/\+/g, '')] : cmd.shortcut.split('+')) : [];
    } catch {}
    $('capKeys').innerHTML = keys.map((k) => `<kbd>${SL.esc(k)}</kbd>`).join(isMac ? '' : '<span>+</span>');
    $('capKeys').title = keys.length ? 'Shortcut on any tab' : '';
  }
  function setCapture(on, err) {
    $('capture').checked = on;
    $('capture').disabled = on;
    $('capRow').title = on ? 'Allowed for this tab until you leave the site or close it' : '';
    $('capSub').textContent = err || (on ? 'Allowed for this tab' : 'For this tab until you leave the site');
    $('capSub').style.color = err ? 'var(--bad)' : '';
  }
  $('capture').onchange = async (e) => {
    if (!e.target.checked) return;
    let r;
    try {
      r = await SL.send('capture.allow', { tabId: tab.id });
    } catch (err) {
      r = { ok: false, error: err.message };
    }
    if (r && r.ok) setCapture(true);
    else setCapture(false, (r && r.error) || 'Chrome did not allow capture here');
  };

  // Firefox: host access is granted by the user.
  try {
    const has = await api.permissions.contains({ origins: ['<all_urls>'] });
    if (!has) {
      $('permRow').hidden = false;
      $('grant').onclick = async () => {
        const ok = await api.permissions.request({ origins: ['<all_urls>'] });
        if (ok) {
          $('permRow').hidden = true;
          if (tab) api.tabs.reload(tab.id);
        }
      };
    }
  } catch {}

  // ------------------------------------------------------------ current tab
  let hasPlayer = false;
  async function tabState() {
    $('goTranscript').disabled = true;
    $('videoSettings').hidden = true;
    $('fileBtn').hidden = true;
    if (!tab || !/^https?:|^file:/.test(tabUrl)) {
      $('tabTitle').textContent = 'Open a video page to start';
      $('tabSub').textContent = 'YouTube, Netflix, Disney+, Prime Video, Hulu, Max, Crunchyroll and any site with a video player.';
      return;
    }
    let st = null;
    try {
      st = await api.tabs.sendMessage(tab.id, { type: 'state' });
    } catch {
      st = null;
    }
    if (!st) {
      $('tabDot').className = 'dot warn';
      $('tabTitle').textContent = 'Reload the page to use Subling here';
      $('tabSub').textContent = 'Subling was installed or updated after this page opened.';
      return;
    }
    if (st.noPlayer) {
      $('tabDot').className = 'dot';
      $('tabTitle').textContent = 'No video on this page';
      $('tabSub').innerHTML = `Hold <kbd>${SL.esc(S.pageLookupKey)}</kbd> and point at any word to look it up.`;
      return;
    }
    hasPlayer = true;
    $('goTranscript').disabled = false;
    $('videoSettings').hidden = false;
    $('fileBtn').hidden = false;
    renderHeader();
    const p = st.tracks.find((t) => t.id === st.primary);
    $('tabDot').className = 'dot ' + (p ? 'ok' : 'warn');
    if (p) {
      $('tabTitle').textContent = `${SL.langName(p.lang) || 'Subtitles'} · ${p.cues.toLocaleString()} lines`;
      const sec = st.secondary === 'machine' ? 'machine translation' : st.secondary === 'off' ? 'no translation' : (st.tracks.find((t) => t.id === st.secondary) || {}).label || '';
      $('tabSub').textContent = [st.stats ? `${st.stats.pct}% of words known, ${st.stats.newWords} new` : '', sec ? 'Translation: ' + sec : ''].filter(Boolean).join(' · ');
    } else {
      $('tabTitle').textContent = 'Video found, no subtitles yet';
      $('tabSub').textContent = `Turn on ${SL.langName(S.targetLang)} subtitles in the player, or load a subtitle file.`;
    }
  }
  $('videoSettings').onclick = async () => {
    if (hasPlayer) await api.tabs.sendMessage(tab.id, { type: 'videoSettings' }).catch(() => {});
    close();
  };
  // The subtitle browser is the "Subtitles" place below (one button, not two).
  // YouTube search in the learning language, filtered to videos with subtitles (sp=EgIoAQ%3D%3D).
  $('findVideos').onclick = async () => {
    const info = SL.langInfo(S.targetLang);
    const q = info.native || info.name;
    await api.tabs.create({ url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIoAQ%3D%3D` }).catch(() => {});
    close();
  };

  $('file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const res = await api.tabs.sendMessage(tab.id, { type: 'loadText', name: f.name, text: await f.text() }).catch((err) => ({ ok: false, error: err.message }));
    await tabState();
    $('tabSub').textContent = res && res.ok ? `Loaded ${res.lines} lines.` : 'Could not load: ' + ((res && res.error) || 'unknown error');
  };

  // ------------------------------------------------------------ Anki deck for the language being learned
  // Saved per language (ankiDeckByLang), "" = the default deck.
  let ankiDecks = null;
  function deckRow() {
    const lang = SL.normLang(S.targetLang);
    const own = String((S.ankiDeckByLang || {})[lang] || '').trim();
    const def = String(S.ankiDeck || '').trim() || 'Subling';
    const sel = $('deckSel');
    $('deckLabel').textContent = `${shortName(lang)} deck`;
    $('deckLabel').title = `${SL.langName(lang)} deck`;
    const names = [...new Set((ankiDecks || []).concat(own ? [own] : []))].filter((d) => d !== def).sort((a, b) => a.localeCompare(b));
    sel.innerHTML =
      `<option value="">${SL.esc(def)} (default)</option>` +
      names.map((d) => `<option value="${SL.esc(d)}">${SL.esc(d)}</option>`).join('') +
      '<option value="__new">New deck…</option>';
    sel.value = own && own !== def ? own : '';
    sel.disabled = !ankiDecks;
    sel.title = ankiDecks ? '' : 'Open Anki to choose a deck';
    $('deckRow').hidden = false;
  }
  async function setDeck(v) {
    const lang = SL.normLang(S.targetLang);
    const next = Object.assign({}, S.ankiDeckByLang || {});
    if (v) next[lang] = v;
    else delete next[lang];
    S = await SL.setSettings({ ankiDeckByLang: next });
    deckRow();
  }
  $('deckSel').onchange = (e) => {
    if (e.target.value !== '__new') return setDeck(e.target.value);
    // Popups can't show prompt(): type the name in place of the menu.
    const inp = $('deckNew');
    inp.value = `${SL.langName(S.targetLang)}::Subling`;
    $('deckSel').hidden = true;
    inp.hidden = false;
    inp.focus();
    inp.select();
  };
  function endNewDeck(keep) {
    const inp = $('deckNew');
    if (inp.hidden) return;
    const v = inp.value.replace(/\s+/g, ' ').trim();
    inp.hidden = true;
    $('deckSel').hidden = false;
    if (keep && v) {
      ankiDecks = (ankiDecks || []).concat(v);
      setDeck(v);
    } else deckRow();
  }
  $('deckNew').onkeydown = (e) => {
    if (e.key === 'Enter') endNewDeck(true);
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endNewDeck(false);
    }
  };
  $('deckNew').onblur = () => endNewDeck(true);

  async function anki() {
    const pending = await SL.send('anki.queue').catch(() => 0);
    try {
      const v = await SL.send('anki.call', { action: 'version' });
      ankiDecks = await SL.send('anki.call', { action: 'deckNames' }).catch(() => null);
      $('ankiDot').className = 'dot ok';
      $('ankiTitle').textContent = 'Anki connected';
      $('ankiSub').textContent = pending ? `${pending} card${pending > 1 ? 's' : ''} waiting to be sent.` : `AnkiConnect v${v}`;
      deckRow();
      if (pending) {
        $('ankiAction').hidden = false;
        $('ankiAction').onclick = async () => {
          $('ankiAction').disabled = true;
          const r = await SL.send('anki.flush').catch((e) => ({ error: e.message }));
          $('ankiSub').textContent = r.error ? r.error : `Sent ${r.sent}. ${r.pending ? r.pending + ' still waiting.' : ''}${r.failed ? ` ${r.failed} failed: ${r.errors[0]}` : ''}`;
          $('ankiAction').hidden = !r.pending;
          $('ankiAction').disabled = false;
        };
      }
    } catch (e) {
      deckRow();
      $('ankiDot').className = 'dot ' + (pending ? 'warn' : '');
      $('ankiTitle').textContent = 'Anki not connected';
      $('ankiSub').textContent = pending
        ? `${pending} card${pending > 1 ? 's' : ''} saved here. They are sent when Anki is open.`
        : /refused|permission|denied/i.test(e.message)
          ? 'Open Settings → Anki and press Connect.'
          : 'Open Anki with the AnkiConnect add-on.';
      $('ankiAction').hidden = false;
      $('ankiAction').textContent = 'Set up';
      $('ankiAction').onclick = () => openOptions('anki');
    }
  }

  // ------------------------------------------------------------ places
  document.querySelector('.places').onclick = async (e) => {
    const b = e.target.closest('button[data-go]');
    if (!b || b.disabled) return;
    const go = b.dataset.go;
    if (go === 'transcript') {
      if (hasPlayer) await api.tabs.sendMessage(tab.id, { type: 'panel' }).catch(() => {});
      return close();
    }
    if (go === 'bookmarks') return openPage('library/library.html#bookmarks');
    if (go === 'words') return openPage('library/library.html#words');
    if (go === 'reader') return openPage('reader/reader.html');
    openOptions({ cards: 'anki', sync: 'sync', settings: '' }[go]);
  };
  $('guide').onclick = (e) => {
    e.preventDefault();
    openOptions('welcome');
  };
  $('feedback').onclick = () => setTimeout(close, 50);

  // ------------------------------------------------------------ theme
  const THEMES = { auto: ['Auto', 'i-auto', 'Appearance follows the system'], light: ['Light', 'i-sun', 'Light appearance'], dark: ['Dark', 'i-moon', 'Dark appearance'] };
  function renderTheme() {
    const t = THEMES[S.theme] ? S.theme : 'auto';
    $('themeLabel').textContent = THEMES[t][0];
    $('themeIcon').setAttribute('href', '#' + THEMES[t][1]);
    $('themeBtn').title = THEMES[t][2] + ' — click to change';
  }
  $('themeBtn').onclick = async () => {
    const order = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(S.theme) + 1) % order.length] || 'auto';
    S.theme = next;
    SL.applyPageTheme(next);
    renderTheme();
    S = await SL.setSettings({ theme: next });
  };

  // ------------------------------------------------------------ language (only through the flag + sheet)
  $('langBtn').onclick = () =>
    SL.LangSheet.open({
      full: true,
      showNative: true,
      onChange: (next) => {
        S = next;
        renderAll();
        loadWordCounts();
        tabState();
      },
    });

  // ------------------------------------------------------------ live updates
  function renderAll() {
    renderHeader();
    renderKnown();
    renderControls();
    renderTheme();
    $('enabled').checked = S.enabled;
    document.body.classList.toggle('off', !S.enabled);
    if (!$('deckRow').hidden) deckRow();
  }
  SL.onSettings((s) => {
    S = s;
    renderAll();
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('w:'))) loadWordCounts();
  });

  renderAll();
  loadWordCounts();
  tabState();
  captureRow();
  anki();
})();
