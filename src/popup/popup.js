/* Subling — toolbar popup. */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const $ = (id) => document.getElementById(id);
  let S = await SL.getSettings();

  $('version').textContent = 'v' + api.runtime.getManifest().version;

  // Languages
  const opts = SL.LANGS.slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => `<option value="${l.code}">${SL.esc(l.name)}${l.native !== l.name ? ' — ' + SL.esc(l.native) : ''}</option>`)
    .join('');
  $('targetLang').innerHTML = opts;
  $('nativeLang').innerHTML = opts;
  $('targetLang').value = S.targetLang;
  $('nativeLang').value = S.nativeLang;
  $('targetLang').onchange = async (e) => {
    S = await SL.setSettings({ targetLang: e.target.value });
    stats();
    deckRow();
  };
  $('nativeLang').onchange = async (e) => (S = await SL.setSettings({ nativeLang: e.target.value }));

  $('enabled').checked = S.enabled;
  $('enabled').onchange = async (e) => (S = await SL.setSettings({ enabled: e.target.checked }));
  $('pageHighlight').checked = S.pageHighlight;
  $('pageHighlight').onchange = async (e) => (S = await SL.setSettings({ pageHighlight: e.target.checked }));

  // Current tab
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try {
    host = new URL(tab.url).hostname;
  } catch {}
  $('hostName').textContent = host || 'this site';
  if (!/^https?:/.test((tab && tab.url) || '')) $('siteOn').closest('label').hidden = true;
  $('siteOn').checked = !(S.disabledSites || []).includes(host);
  $('siteOn').disabled = !host;
  $('siteOn').onchange = async (e) => {
    const list = new Set(S.disabledSites || []);
    if (e.target.checked) list.delete(host);
    else list.add(host);
    S = await SL.setSettings({ disabledSites: [...list] });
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

  async function tabState() {
    if (!tab || !/^https?:|^file:/.test(tab.url || '')) {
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
      $('tabTitle').textContent = 'Reload the page to use Subling here';
      $('tabSub').textContent = 'Subling was installed or updated after this page opened.';
      return;
    }
    if (st.noPlayer) {
      $('tabTitle').textContent = 'No video on this page';
      $('tabSub').innerHTML = `Hold <kbd>${SL.esc(S.pageLookupKey)}</kbd> and point at any word to look it up.`;
      return;
    }
    const p = st.tracks.find((t) => t.id === st.primary);
    $('tabDot').className = 'dot ' + (p ? 'ok' : 'warn');
    if (p) {
      $('tabTitle').textContent = `${SL.langName(p.lang) || 'Subtitles'} · ${p.cues} lines`;
      const sec = st.secondary === 'machine' ? 'machine translation' : st.secondary === 'off' ? 'no translation' : (st.tracks.find((t) => t.id === st.secondary) || {}).label || '';
      $('tabSub').textContent = [st.stats ? `${st.stats.pct}% of words known, ${st.stats.newWords} new` : '', sec ? 'Translation: ' + sec : ''].filter(Boolean).join(' · ');
    } else {
      $('tabTitle').textContent = 'Video found, no subtitles yet';
      $('tabSub').textContent = `Turn on ${SL.langName(S.targetLang)} subtitles in the player, or load a subtitle file.`;
    }
    $('tabActions').hidden = false;
  }

  $('openPanel').onclick = async () => {
    await api.tabs.sendMessage(tab.id, { type: 'panel' }).catch(() => {});
    window.close();
  };
  $('file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const res = await api.tabs.sendMessage(tab.id, { type: 'loadText', name: f.name, text: await f.text() }).catch((err) => ({ ok: false, error: err.message }));
    $('tabSub').textContent = res && res.ok ? `Loaded ${res.lines} lines.` : 'Could not load: ' + ((res && res.error) || 'unknown error');
    tabState();
  };

  async function stats() {
    const key = 'w:' + SL.normLang(S.targetLang);
    const got = await api.storage.local.get([key, 'history']);
    const words = got[key] || {};
    let known = 0;
    let learning = 0;
    for (const v of Object.values(words)) {
      if (v === 2) known++;
      else if (v === 1) learning++;
    }
    $('known').textContent = known.toLocaleString();
    $('learning').textContent = learning.toLocaleString();
    $('looked').textContent = (got.history || []).filter((h) => SL.sameLang(h.lang, S.targetLang)).length.toLocaleString();
  }

  // Deck for the language being learned; saved per language (ankiDeckByLang), "" = the default deck.
  let ankiDecks = null;
  function deckRow() {
    const lang = SL.normLang(S.targetLang);
    const own = String((S.ankiDeckByLang || {})[lang] || '').trim();
    const def = String(S.ankiDeck || '').trim() || 'Subling';
    const sel = $('deckSel');
    $('deckLabel').textContent = `${SL.langName(lang)} deck`;
    $('deckLabel').title = $('deckLabel').textContent;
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
          : 'Open Anki with the AnkiConnect add-on (code 2055492159).';
      $('ankiAction').hidden = false;
      $('ankiAction').textContent = 'Set up';
      $('ankiAction').onclick = () => SL.send('openOptions', { hash: 'anki' }).then(() => window.close());
    }
  }

  $('settings').onclick = (e) => {
    e.preventDefault();
    SL.send('openOptions', {}).then(() => window.close());
  };
  $('words').onclick = (e) => {
    e.preventDefault();
    SL.send('openOptions', { hash: 'words' }).then(() => window.close());
  };
  $('help').onclick = (e) => {
    e.preventDefault();
    SL.send('openOptions', { hash: 'shortcuts' }).then(() => window.close());
  };

  tabState();
  stats();
  anki();
})();
