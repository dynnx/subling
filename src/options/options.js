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
    if (page === 'anki') {
      refreshAnki();
      // After this script has finished setting up (show() first runs before the preview code below).
      setTimeout(() => {
        renderLangDecks();
        renderPreview();
      });
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));

  $('#ver').textContent = 'v' + api.runtime.getManifest().version;
  const isFirefox = /firefox/i.test(navigator.userAgent);
  if (isFirefox) $('#shortcutsUrl').textContent = 'about:addons → ⚙ → Manage Extension Shortcuts';

  // ---------------------------------------------------------------- browser shortcuts (manifest commands)
  async function renderCommands() {
    const box = $('#cmdTable');
    if (!box) return;
    let cmds = [];
    try {
      cmds = (await api.commands.getAll()).filter((c) => c.name && !c.name.startsWith('_'));
    } catch {}
    const mac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
    const caps = (sc) => (mac && !/\+/.test(sc) ? [...sc] : sc.split('+')).map((k) => `<kbd>${SL.esc(k)}</kbd>`).join(mac ? '' : ' + ');
    box.innerHTML = cmds.length
      ? cmds.map((c) => `<tr><td>${c.shortcut ? caps(c.shortcut) : '<span class="none small">Not set</span>'}</td><td>${SL.esc(c.description || c.name)}</td></tr>`).join('')
      : '<tr><td class="small muted">Shortcuts can be set in the browser\'s extension settings.</td></tr>';
  }
  renderCommands();
  window.addEventListener('focus', renderCommands);
  $('#cmdOpen').onclick = () => {
    if (isFirefox) return toast('Open about:addons → ⚙ → Manage Extension Shortcuts');
    api.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => toast('Open chrome://extensions/shortcuts'));
  };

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
    fillLangDecks();
  }

  // ---------------------------------------------------------------- decks per language
  let deckLangs = [];
  async function renderLangDecks() {
    const local = await api.storage.local.get(null).catch(() => ({}));
    const counts = {};
    for (const [k, v] of Object.entries(local)) {
      if (k.startsWith('w:') && v && typeof v === 'object') counts[k.slice(2)] = Object.keys(v).length;
    }
    const langs = new Set([SL.normLang(S.targetLang)]);
    Object.keys(counts).forEach((l) => counts[l] && langs.add(l));
    Object.keys(S.ankiDeckByLang || {}).forEach((l) => langs.add(l));
    deckLangs = [...langs].filter(Boolean).sort((a, b) => (a === SL.normLang(S.targetLang) ? -1 : b === SL.normLang(S.targetLang) ? 1 : SL.langName(a).localeCompare(SL.langName(b))));
    $('#langDecks').innerHTML = deckLangs
      .map(
        (l) => `<label class="f lang-deck"><span class="lname">${SL.esc(SL.langName(l))}${
          counts[l] ? ` <span class="small muted">${counts[l].toLocaleString()} word${counts[l] === 1 ? '' : 's'}</span>` : ''
        }${l === SL.normLang(S.targetLang) ? ' <span class="small muted">· learning now</span>' : ''}</span><input type="text" list="deckList" class="w280" autocomplete="off" data-lang-deck="${SL.esc(l)}"></label>`
      )
      .join('');
    $$('[data-lang-deck]').forEach((el) =>
      el.addEventListener('change', () => {
        const next = Object.assign({}, S.ankiDeckByLang || {});
        const v = el.value.trim();
        if (v) next[el.dataset.langDeck] = v;
        else delete next[el.dataset.langDeck];
        save({ ankiDeckByLang: next });
        toast(v ? `${SL.langName(el.dataset.langDeck)} cards go to “${v}”` : `${SL.langName(el.dataset.langDeck)} cards go to the default deck`);
      })
    );
    fillLangDecks();
  }
  function fillLangDecks() {
    $$('[data-lang-deck]').forEach((el) => {
      if (el === document.activeElement) return;
      el.value = (S.ankiDeckByLang || {})[el.dataset.langDeck] || '';
      el.placeholder = String(S.ankiDeck || '').trim() || 'Subling';
    });
  }

  // ---------------------------------------------------------------- card preview
  const pv = { card: 'Sentence', side: 'back', theme: 'light', width: 'desk' };
  const PV_IMG =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#a9c1d3"/><circle cx="470" cy="110" r="38" fill="#f4e3b5"/><path d="M0 250 L130 170 L250 235 L380 150 L520 230 L640 185 L640 360 L0 360Z" fill="#6f8b78"/><path d="M0 300 L640 270 L640 360 L0 360Z" fill="#4d6656"/><rect x="0" y="0" width="640" height="360" fill="none" stroke="#00000010"/></svg>'
    );
  const SAMPLES = {
    ja: ['毎朝、駅前のパン屋で朝ごはんを食べる。', '食べる', 'たべる', 'I eat breakfast at the bakery by the station every morning.', ['verb', 'eat'], ['to eat', 'to live on (e.g. a salary)']],
    'zh-CN': ['我很喜欢在这家咖啡馆看书。', '喜欢', 'xǐhuan', 'I really like reading in this café.', ['verb', 'like, be fond of'], ['to like', 'to be fond of']],
    'zh-TW': ['我很喜歡在這家咖啡館看書。', '喜歡', 'xǐhuan', 'I really like reading in this café.', ['verb', 'like, be fond of'], ['to like', 'to be fond of']],
    ko: ['오늘은 친구랑 같이 영화를 보기로 했어요.', '친구', 'chingu', "Today I decided to watch a movie with a friend.", ['noun', 'friend'], ['friend', 'pal']],
    es: ['El perro se comió la comida de la cocina antes de que llegáramos.', 'perro', '', 'The dog ate the food from the kitchen before we arrived.', ['noun', 'dog, hound'], ['dog (animal)', '(colloquial) lazy person']],
    fr: ['On a pris le train de nuit pour arriver avant le lever du soleil.', 'lever', '', 'We took the night train to arrive before sunrise.', ['noun', 'rising, rise'], ['rising (of the sun)', 'getting up']],
    de: ['Wir haben uns am Bahnhof getroffen und sind zusammen gelaufen.', 'getroffen', '', 'We met at the station and walked together.', ['verb', 'met, hit'], ['past participle of treffen: to meet', 'to hit (a target)']],
    it: ['Abbiamo cenato in una piccola trattoria vicino al porto.', 'vicino', '', 'We had dinner at a small trattoria near the harbour.', ['adverb', 'near, nearby'], ['near, close to', 'neighbour (noun)']],
    pt: ['A gente ficou conversando até tarde na varanda.', 'varanda', '', 'We stayed talking until late on the balcony.', ['noun', 'balcony, porch'], ['balcony', 'veranda, porch']],
    ru: ['Мы долго гуляли по набережной после ужина.', 'гуляли', 'gulyali', 'We walked along the embankment for a long time after dinner.', ['verb', 'walked, strolled'], ['to walk, to stroll', 'to have fun']],
  };
  function sampleFields() {
    const l = SL.normLang(S.targetLang);
    const lang = SAMPLES[l] ? l : SAMPLES[l.split('-')[0]] ? l.split('-')[0] : 'es';
    const [sentence, word, reading, tr, [pos, terms], defs] = SAMPLES[lang];
    const i = sentence.indexOf(word);
    return {
      Sentence: SL.esc(sentence.slice(0, i)) + '<b>' + SL.esc(word) + '</b>' + SL.esc(sentence.slice(i + word.length)),
      SentenceTranslation: SL.esc(tr),
      Word: SL.esc(word),
      Reading: SL.esc(SL.anki.furiganaReading(word, reading, lang)),
      Definition: `<div><i>${SL.esc(pos)}</i> ${SL.esc(terms)}</div><ol>${defs.map((d) => `<li>${SL.esc(d)}</li>`).join('')}</ol>`,
      Image: S.ankiScreenshot ? `<img src="${PV_IMG}">` : '',
      SentenceAudio: S.ankiAudio ? '[sound:sentence.webm]' : '',
      WordAudio: S.ankiWordAudio ? '[sound:word.mp3]' : '',
      Source: `<a href="#">${SL.esc(SL.langName(lang))} video</a> · 4:12`,
      Notes: '',
      WordCard: '1',
    };
  }
  function renderPreview() {
    if (!SL.anki || !SL.anki.renderCard) return;
    const builtin = !S.ankiFieldMap || S.ankiModel === SL.anki.BUILTIN;
    $('#designNote').hidden = builtin;
    $('#designModel').textContent = S.ankiModel || '';
    const wordBtn = $('[data-pv="card"] [data-v="Word"]');
    wordBtn.disabled = !S.ankiWordCard;
    wordBtn.title = S.ankiWordCard ? '' : 'Turn on “Also make a word card” first';
    if (!S.ankiWordCard && pv.card === 'Word') pv.card = 'Sentence';
    $$('.seg').forEach((g) => $$('button', g).forEach((b) => b.classList.toggle('on', pv[g.dataset.pv] === b.dataset.v)));
    const c = SL.anki.renderCard(pv.card, sampleFields());
    const night = pv.theme === 'night';
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}.replay-button{display:inline-flex}.replay-button svg{width:40px;height:40px}</style><style>${SL.anki.TEMPLATE.css}</style><style>/* the frame grows to fit, so vh would feed back */.sl-img img{max-height:${pv.width === 'phone' ? 260 : 340}px}.sl-ctx .sl-img img{max-height:${pv.width === 'phone' ? 200 : 240}px}</style></head><body class="card card1${night ? ' nightMode' : ''}"><div id="qa">${c[pv.side]}</div></body></html>`;
    const fr = $('#cardPreview');
    fr.srcdoc = html;
    $('.pv-stage').classList.toggle('phone', pv.width === 'phone');
    $('.pv-stage').classList.toggle('night', night);
    $('#pvNote').textContent =
      pv.card === 'Word'
        ? 'Word cards are made only while “Also make a word card” is on.'
        : 'Sample card. Audio plays on the back; the screenshot and audio follow your settings below.';
  }
  $('#cardPreview').addEventListener('load', () => {
    try {
      const d = $('#cardPreview').contentDocument;
      $('#cardPreview').style.height = Math.min(1400, Math.max(160, d.documentElement.scrollHeight)) + 'px';
    } catch {}
  });
  $$('.seg').forEach((g) =>
    $$('button', g).forEach((b) =>
      b.addEventListener('click', () => {
        pv[g.dataset.pv] = b.dataset.v;
        renderPreview();
      })
    )
  );

  fill();

  async function save(patch) {
    S = Object.assign(await SL.setSettings(patch), pending);
    fill();
    if ($('#anki').classList.contains('on')) renderPreview();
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
    const { syncConfig } = await api.storage.local.get('syncConfig');
    const synced = !!(syncConfig && syncConfig.token);
    const name = SL.langName(lang);
    const msg = synced
      ? `Delete every saved ${name} word? Sync is on, so this clears ${name} on every device that syncs with you. This can't be undone.`
      : `Delete every saved ${name} word? This can't be undone.`;
    if (!confirm(msg)) return;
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
  // Never in a backup file, never restored from one: the sync token and sync bookkeeping,
  // word change times (wt:<lang>, re-stamped when words are written) and the Anki queue.
  const notBackedUp = (k) => k === 'ankiQueue' || k === 'syncConfig' || k === 'syncState' || k === 'syncSettingsTs' || k.startsWith('wt:') || k.startsWith('sync');
  $('#bExport').onclick = async () => {
    const local = await api.storage.local.get(null);
    for (const k of Object.keys(local)) if (notBackedUp(k)) delete local[k];
    const data = { app: 'subling', version: 1, exportedAt: new Date().toISOString(), settings: S, local };
    download(`subling-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
  };
  $('#bImport').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'subling') throw new Error('Not a Subling backup');
      if (data.local && typeof data.local === 'object') {
        const local = {};
        for (const [k, v] of Object.entries(data.local)) if (!notBackedUp(k)) local[k] = v;
        // Bookmarks merge with the ones here (newer entry per id wins, as in sync).
        if (local.bookmarks && typeof local.bookmarks === 'object') {
          const cur = (await api.storage.local.get('bookmarks')).bookmarks || {};
          const merged = Object.assign({}, cur);
          for (const [id, b] of Object.entries(local.bookmarks)) if (b && (!cur[id] || (b.ts || 0) > (cur[id].ts || 0))) merged[id] = b;
          local.bookmarks = merged;
        }
        // Words go in without their change times: sync stamps every restored word as changed now.
        await api.storage.local.set(local);
      }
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
    if ($('#anki').classList.contains('on')) renderPreview();
  });
})();
