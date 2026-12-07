/* Subling — settings page. */
(async function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  let S = await SL.getSettings();

  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------------------------------------------------------------- navigation
  function show(page) {
    if (!document.getElementById(page)) page = S.onboarded ? 'languages' : 'welcome';
    $$('.page').forEach((p) => p.classList.toggle('on', p.id === page));
    $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === page));
    if (page === 'words') renderWords();
    if (page === 'anki') refreshAnki();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));

  $('#ver').textContent = 'v' + api.runtime.getManifest().version;
  if (/firefox/i.test(navigator.userAgent)) $('#shortcutsUrl').textContent = 'about:addons → ⚙ → Manage Extension Shortcuts';

  // ---------------------------------------------------------------- generic bindings
  const langOpts = SL.LANGS.slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => `<option value="${l.code}">${SL.esc(l.name)}${l.native !== l.name ? ' — ' + SL.esc(l.native) : ''}</option>`)
    .join('');
  $$('select[data-langs]').forEach((s) => (s.innerHTML = langOpts));
  $('#wLang').innerHTML = langOpts;

  function fill() {
    $$('[data-k]').forEach((el) => {
      // Don't yank a slider or colour picker out from under the user's pointer.
      if ((el.type === 'range' || el.type === 'color') && el === document.activeElement) return;
      const v = S[el.dataset.k];
      if (el.type === 'checkbox') el.checked = !!v;
      else if (el.classList.contains('key')) el.value = String(v || '').toUpperCase();
      else el.value = v == null ? '' : v;
    });
    $$('output[data-out]').forEach((o) => {
      const k = o.dataset.out;
      o.textContent = k === 'subtitleScale' ? Math.round(S[k] * 100) + '%' : S[k] + '%';
    });
    $$('[data-show]').forEach((el) => {
      const [k, v] = el.dataset.show.split('=');
      el.hidden = String(S[k]) !== v;
    });
    const pv = $('.preview');
    if (pv) {
      pv.querySelector('.pv-new').style.textDecorationColor = S.colorNew;
      pv.querySelector('.pv-learning').style.textDecorationColor = S.colorLearning;
    }
    renderDisabledSites();
  }
  fill();

  async function save(patch) {
    S = Object.assign(await SL.setSettings(patch), pending);
    fill();
  }

  // Sliders and colour pickers fire 'input' many times a second; storage.sync
  // allows ~120 writes a minute, so those are batched into one write.
  let pending = {};
  let pendingT = 0;
  function saveSoon(patch) {
    Object.assign(pending, patch);
    Object.assign(S, patch);
    fill();
    clearTimeout(pendingT);
    pendingT = setTimeout(saveNow, 300);
  }
  function saveNow() {
    clearTimeout(pendingT);
    const patch = pending;
    pending = {};
    if (Object.keys(patch).length) save(patch);
  }

  $$('[data-k]').forEach((el) => {
    const k = el.dataset.k;
    if (el.classList.contains('key')) {
      el.addEventListener('keydown', (e) => {
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        const key = e.key.toLowerCase();
        if (/[1-4]/.test(key)) return toast('1–4 are used in the dictionary card');
        const clash = Object.keys(S).find((x) => x.startsWith('key') && x !== k && S[x] === key);
        if (clash) return toast(`“${key.toUpperCase()}” is already used`);
        save({ [k]: key });
        toast('Saved');
      });
      return;
    }
    const live = el.type === 'range' || el.type === 'color';
    const read = () => {
      if (el.type === 'checkbox') return el.checked;
      if (el.type === 'number' || el.type === 'range') return parseFloat(el.value) || 0;
      return el.value;
    };
    if (live) el.addEventListener('input', () => saveSoon({ [k]: read() }));
    el.addEventListener('change', () => {
      if (!live) return save({ [k]: read() });
      Object.assign(pending, { [k]: read() });
      saveNow();
    });
  });

  // ---------------------------------------------------------------- welcome
  $$('[data-act="done-welcome"]').forEach((b) =>
    b.addEventListener('click', async () => {
      await save({ onboarded: true });
      location.hash = 'subtitles';
    })
  );

  // ---------------------------------------------------------------- translation test
  $('#trTestBtn').onclick = async () => {
    $('#trTestOut').textContent = 'Translating…';
    try {
      const r = await SL.send('translate', { text: $('#trTest').value, sl: S.targetLang, tl: S.nativeLang, translit: true });
      $('#trTestOut').textContent = r.text + (r.translit ? `  ·  ${r.translit}` : '');
    } catch (e) {
      $('#trTestOut').textContent = 'Error: ' + e.message;
    }
  };

  // ---------------------------------------------------------------- Anki
  let ankiInfo = null;
  async function connectAnki() {
    $$('[data-anki-status]').forEach((e) => (e.textContent = 'Connecting… (check Anki for a permission dialog)'));
    $('#ankiState').textContent = 'Connecting…';
    try {
      ankiInfo = await SL.send('anki.connect');
      setAnkiState(true, `Connected · AnkiConnect v${ankiInfo.version}`);
      $$('[data-anki-status]').forEach((e) => (e.textContent = `Connected (AnkiConnect v${ankiInfo.version})`));
      renderAnkiSelects();
    } catch (e) {
      setAnkiState(false, e.message);
      $$('[data-anki-status]').forEach((x) => (x.textContent = e.message));
    }
  }
  $$('[data-act="anki-connect"]').forEach((b) => b.addEventListener('click', connectAnki));

  function setAnkiState(ok, text) {
    $('#ankiDot').className = 'dot ' + (ok ? 'ok' : 'bad');
    $('#ankiState').textContent = text;
  }

  async function refreshAnki() {
    updateQueue();
    try {
      const decks = await SL.send('anki.call', { action: 'deckNames' });
      const models = await SL.send('anki.call', { action: 'modelNames' });
      const version = await SL.send('anki.call', { action: 'version' });
      ankiInfo = { decks, models, version };
      setAnkiState(true, `Connected · AnkiConnect v${version}`);
    } catch (e) {
      ankiInfo = null;
      setAnkiState(false, /refused|permission|valid api key/i.test(e.message) ? 'Press Connect and allow Subling in Anki' : e.message);
    }
    renderAnkiSelects();
  }

  function renderAnkiSelects() {
    const decks = (ankiInfo && ankiInfo.decks) || [];
    $('#deckList').innerHTML = decks.map((d) => `<option value="${SL.esc(d)}"></option>`).join('');
    const models = ((ankiInfo && ankiInfo.models) || []).filter((m) => m !== 'Subling Sentence');
    const modelSel = $('#modelSel');
    const builtin = !S.ankiFieldMap || S.ankiModel === 'Subling Sentence';
    modelSel.innerHTML =
      `<option value="Subling Sentence" ${builtin ? 'selected' : ''}>Subling Sentence (made for you)</option>` +
      models.map((m) => `<option ${!builtin && m === S.ankiModel ? 'selected' : ''}>${SL.esc(m)}</option>`).join('');
    modelSel.onchange = async () => {
      const m = modelSel.value;
      if (m === 'Subling Sentence') {
        await save({ ankiModel: m, ankiFieldMap: null });
        $('#mapping').hidden = true;
        return;
      }
      const fields = await SL.send('anki.call', { action: 'modelFieldNames', params: { modelName: m } });
      await save({ ankiModel: m, ankiFieldMap: guessMap(fields) });
      renderMapping(fields);
    };
    if (!builtin && ankiInfo) {
      SL.send('anki.call', { action: 'modelFieldNames', params: { modelName: S.ankiModel } }).then(renderMapping, () => {});
    } else $('#mapping').hidden = true;
  }

  function guessMap(fields) {
    const rules = [
      [/^(sentence|expression|front|text|example)$/i, 'sentenceHtml'],
      [/cloze/i, 'sentenceCloze'],
      [/(sentence|example).*(transl|meaning|english)|^back$|translation/i, 'sentenceTranslation'],
      [/^(word|vocab|target|term|key)/i, 'word'],
      [/reading|furigana|pinyin|kana|pronunciation|romaji/i, 'reading'],
      [/defin|meaning|gloss|english/i, 'definition'],
      [/^(sentence.?audio|audio|sound)$/i, 'sentenceAudio'],
      [/word.?audio|vocab.?audio/i, 'wordAudio'],
      [/image|picture|screenshot|pic/i, 'image'],
      [/source|url|link/i, 'source'],
      [/note|extra/i, 'notes'],
    ];
    const used = new Set();
    const map = {};
    for (const f of fields) {
      let src = '';
      for (const [re, s] of rules) {
        if (re.test(f) && !used.has(s)) {
          src = s;
          break;
        }
      }
      if (src) used.add(src);
      map[f] = src;
    }
    if (fields[0] && !map[fields[0]]) map[fields[0]] = 'sentenceHtml';
    return map;
  }

  function renderMapping(fields) {
    const map = S.ankiFieldMap || guessMap(fields);
    const opts = Object.entries(SL.SOURCE_LABELS);
    $('#mapBody').innerHTML = fields
      .map(
        (f) => `<tr><td>${SL.esc(f)}</td><td><select data-field="${SL.esc(f)}">${opts
          .map(([v, l]) => `<option value="${v}" ${map[f] === v ? 'selected' : ''}>${SL.esc(l)}</option>`)
          .join('')}</select></td></tr>`
      )
      .join('');
    $('#mapping').hidden = false;
    $$('#mapBody select').forEach((sel) =>
      sel.addEventListener('change', () => {
        const next = Object.assign({}, S.ankiFieldMap || map);
        for (const f of fields) if (!(f in next)) next[f] = '';
        next[sel.dataset.field] = sel.value;
        save({ ankiFieldMap: next });
      })
    );
  }

  async function updateQueue() {
    const n = await SL.send('anki.queue').catch(() => 0);
    $('#queueCount').textContent = `${n} card${n === 1 ? '' : 's'}`;
  }
  $('#qSend').onclick = async () => {
    try {
      const r = await SL.send('anki.flush');
      toast(`Sent ${r.sent}${r.pending ? `, ${r.pending} still waiting` : ''}${r.failed ? `, ${r.failed} failed (${r.errors[0]})` : ''}`);
    } catch (e) {
      toast(e.message);
    }
    updateQueue();
  };
  $('#qExport').onclick = async () => {
    download('subling-cards.txt', await SL.send('anki.exportQueue'), 'text/plain');
  };
  $('#qClear').onclick = async () => {
    if (!confirm('Delete the cards waiting to be sent?')) return;
    await SL.send('anki.clearQueue');
    updateQueue();
  };

  // ---------------------------------------------------------------- words
  const STATUS = { 1: 'Learning', 2: 'Known', 3: 'Ignored' };
  $('#wLang').value = S.targetLang;
  $('#wLang').onchange = renderWords;
  $('#wSearch').oninput = renderWords;
  $('#wFilter').onchange = renderWords;

  async function wordsFor(lang) {
    const key = 'w:' + SL.normLang(lang);
    return (await api.storage.local.get(key))[key] || {};
  }

  async function renderWords() {
    const lang = $('#wLang').value;
    const words = await wordsFor(lang);
    const entries = Object.entries(words);
    const counts = { 1: 0, 2: 0, 3: 0 };
    entries.forEach(([, s]) => counts[s]++);
    $('#wCounts').textContent = `${counts[2].toLocaleString()} known · ${counts[1].toLocaleString()} learning · ${counts[3].toLocaleString()} ignored`;
    const q = $('#wSearch').value.trim().toLowerCase();
    const f = $('#wFilter').value;
    const list = entries.filter(([w, s]) => (!q || w.includes(q)) && (!f || String(s) === f)).sort((a, b) => a[0].localeCompare(b[0], lang));
    const shown = list.slice(0, 600);
    $('#wTable').innerHTML = shown.length
      ? shown
          .map(
            ([w, s]) => `<div class="wrow"><span class="w">${SL.esc(w)}</span><select data-w="${SL.esc(w)}">${Object.entries(STATUS)
              .map(([v, l]) => `<option value="${v}" ${String(s) === v ? 'selected' : ''}>${l}</option>`)
              .join('')}</select><button class="x" data-del="${SL.esc(w)}" title="Remove (back to New)">✕</button></div>`
          )
          .join('')
      : `<div class="wrow"><span class="muted">${entries.length ? 'No words match.' : 'No words yet. Mark words while you watch, or import them below.'}</span></div>`;
    $('#wMore').textContent = list.length > shown.length ? `Showing ${shown.length} of ${list.length.toLocaleString()}. Search to find others.` : '';
    $$('#wTable select').forEach((sel) => (sel.onchange = () => SL.send('words.set', { lang, words: [sel.dataset.w], status: +sel.value }).then(renderWords)));
    $$('#wTable [data-del]').forEach((b) => (b.onclick = () => SL.send('words.set', { lang, words: [b.dataset.del], status: 0 }).then(renderWords)));
    renderHistory();
  }

  function parseWordList(text) {
    return text
      .split(/\r?\n/)
      .map((l) => l.split(/[\t,;]/)[0].replace(/^"|"$/g, '').trim())
      .filter((w) => w && w.length < 60 && !/^word$/i.test(w));
  }

  async function importWords(list) {
    const lang = $('#wLang').value;
    if (!list.length) return toast('No words found');
    const n = await SL.send('words.set', { lang, words: list, status: +$('#wImportStatus').value });
    toast(`Added ${list.length.toLocaleString()} words (${n.toLocaleString()} in the list)`);
    renderWords();
  }
  $('#wImportBtn').onclick = () => importWords(parseWordList($('#wImportText').value)).then(() => ($('#wImportText').value = ''));
  $('#wImportFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (f) importWords(parseWordList(await f.text()));
    e.target.value = '';
  };
  $('#wExport').onclick = async () => {
    const lang = $('#wLang').value;
    const words = await wordsFor(lang);
    const rows = Object.entries(words).map(([w, s]) => `"${w.replace(/"/g, '""')}",${STATUS[s] || s}`);
    download(`subling-words-${lang}.csv`, 'word,status\n' + rows.join('\n'), 'text/csv');
  };
  $('#wReset').onclick = async () => {
    const lang = $('#wLang').value;
    if (!confirm(`Delete every saved ${SL.langName(lang)} word? This can't be undone.`)) return;
    await api.storage.local.remove('w:' + SL.normLang(lang));
    renderWords();
  };
  $('#aiBtn').onclick = async () => {
    $('#aiOut').textContent = 'Reading Anki…';
    try {
      const r = await SL.send('anki.importKnown', { query: $('#aiQuery').value, field: $('#aiField').value.trim(), lang: $('#wLang').value });
      $('#aiOut').textContent = `Read ${r.notes} notes: ${r.known} known, ${r.learning} learning.`;
      renderWords();
    } catch (e) {
      $('#aiOut').textContent = e.message;
    }
  };

  async function renderHistory() {
    const h = (await api.storage.local.get('history')).history || [];
    const lang = $('#wLang').value;
    const list = h.filter((x) => SL.sameLang(x.lang, lang)).slice(0, 100);
    $('#history').innerHTML = list.length
      ? list
          .map(
            (x) =>
              `<div class="hrow"><b>${SL.esc(x.word)}</b><span class="small muted">${SL.esc((x.sentence || '').slice(0, 140))}</span>${
                x.url ? ` <a class="small" href="${SL.esc(x.url)}" target="_blank" rel="noopener">${SL.esc((x.title || '').slice(0, 50))}</a>` : ''
              }</div>`
          )
          .join('')
      : '<div class="muted small">Nothing yet.</div>';
  }

  // ---------------------------------------------------------------- disabled sites
  function renderDisabledSites() {
    const box = $('#disabledSites');
    if (!box) return;
    const list = S.disabledSites || [];
    box.innerHTML = list.length
      ? list.map((h) => `<span class="chip">${SL.esc(h)}<button data-site="${SL.esc(h)}" title="Turn Subling back on here">✕</button></span>`).join('')
      : '<span class="small muted">None. Turn Subling off for a site from the toolbar button.</span>';
    $$('[data-site]', box).forEach((b) => (b.onclick = () => save({ disabledSites: list.filter((x) => x !== b.dataset.site) })));
  }

  // ---------------------------------------------------------------- backup
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('#bExport').onclick = async () => {
    const local = await api.storage.local.get(null);
    delete local.ankiQueue;
    const data = { app: 'subling', version: 1, exportedAt: new Date().toISOString(), settings: S, local };
    download(`subling-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
  };
  $('#bImport').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'subling') throw new Error('Not a Subling backup');
      if (data.local) await api.storage.local.set(data.local);
      if (data.settings) await save(data.settings);
      $('#bOut').textContent = 'Restored.';
    } catch (err) {
      $('#bOut').textContent = 'Could not restore: ' + err.message;
    }
    e.target.value = '';
  };
  $('#bReset').onclick = async () => {
    if (!confirm('Reset all settings?')) return;
    await api.storage.sync.set({ settings: { onboarded: true } });
    S = await SL.getSettings();
    fill();
    toast('Settings reset');
  };

  SL.onSettings((s) => {
    S = Object.assign(s, pending);
    fill();
  });
})();
