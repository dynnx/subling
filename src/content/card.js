/* Subling — lookup card: dictionary, translations, examples, word status, Anki. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const esc = SL.esc;
  const W = () => SL.Words;

  let el = null; // the card (.sl-card)
  let inner = null; // everything render() rebuilds (display:contents)
  let menuEl = null; // status / deck menu; survives re-renders so the filter keeps focus
  let cur = null; // current lookup state
  let offKeys = null;

  // [value, label, key, colour]
  const STATUS = [
    [0, 'New', '1', 'var(--sl-new,#4ea1ff)'],
    [1, 'Learning', '2', 'var(--sl-learning,#ffb02e)'],
    [2, 'Known', '3', '#30d158'],
    [3, 'Ignored', '4', '#8e8e93'],
  ];

  const CHEV = '<svg class="ico" width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>';
  const BOOKMARK = (on) =>
    `<svg class="ico" width="16" height="16" viewBox="0 0 20 20" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8a1 1 0 0 1 1 1V17l-5-3.6L5 17V4.5a1 1 0 0 1 1-1z"/></svg>`;

  /** Anki deck for a learning language (falls back to the general deck). */
  function deckFor(lang) {
    const S = SL.S || {};
    const map = S.ankiDeckByLang || {};
    return map[SL.normLang(lang)] || S.ankiDeck || 'Subling';
  }

  // Deck names from Anki, fetched once per page session (only successful answers are kept).
  let deckList = null;
  let deckReq = null;
  function loadDecks() {
    if (deckList) return Promise.resolve(deckList);
    if (!deckReq) {
      deckReq = SL.send('anki.call', { action: 'deckNames' })
        .then((list) => {
          deckList = (Array.isArray(list) ? list : []).slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          return deckList;
        })
        .finally(() => {
          deckReq = null;
        });
    }
    return deckReq;
  }

  function links(word, lang) {
    const q = encodeURIComponent(word);
    const base = SL.normLang(lang);
    const l2 = base.split('-')[0];
    const list = [
      ['Images', `https://www.google.com/search?tbm=isch&q=${q}`],
      ['Wiktionary', `https://en.wiktionary.org/wiki/${q}`],
      ['Forvo', `https://forvo.com/word/${q}/#${l2}`],
      ['YouGlish', `https://youglish.com/pronounce/${q}/${encodeURIComponent(SL.langName(lang).toLowerCase().replace(/ \(.*\)/, ''))}`],
      ['Reverso', `https://context.reverso.net/translation/${encodeURIComponent(SL.langName(lang).toLowerCase().replace(/ \(.*\)/, ''))}-english/${q}`],
    ];
    if (base === 'ja') list.push(['Jisho', `https://jisho.org/search/${q}`], ['Weblio', `https://www.weblio.jp/content/${q}`]);
    if (base.startsWith('zh')) list.push(['MDBG', `https://www.mdbg.net/chinese/dictionary?wdqb=${q}`], ['Pleco', `https://www.pleco.com/`]);
    if (base === 'ko') list.push(['Naver', `https://korean.dict.naver.com/koendict/#/search?query=${q}`]);
    if (base === 'ru') list.push(['OpenRussian', `https://en.openrussian.org/ru/${q}`]);
    if (base === 'de') list.push(['DWDS', `https://www.dwds.de/wb/${q}`]);
    if (base === 'fr') list.push(['Larousse', `https://www.larousse.fr/dictionnaires/francais/${q}`]);
    if (base === 'es') list.push(['RAE', `https://dle.rae.es/${q}`], ['SpanishDict', `https://www.spanishdict.com/translate/${q}`]);
    if (base === 'it') list.push(['Treccani', `https://www.treccani.it/vocabolario/ricerca/${q}`]);
    if (base === 'pt') list.push(['Priberam', `https://dicionario.priberam.org/${q}`]);
    return list;
  }

  function close() {
    if (!el) return;
    el.remove();
    el = null;
    inner = null;
    menuEl = null;
    if (offKeys) {
      offKeys();
      offKeys = null;
    }
    const c = cur;
    cur = null;
    if (c && c.onClose) c.onClose();
  }

  function isOpen() {
    return !!el;
  }

  function phrase(st) {
    if (!st.tokens) return st.word;
    return st.tokens
      .slice(st.a, st.b + 1)
      .map((t) => t.t)
      .join('')
      .trim();
  }

  /** Card keys go through the shared keyboard hub (priority 100) when it exists. */
  function bindKeys() {
    if (SL.keys && SL.keys.add) {
      offKeys = SL.keys.add((e) => handleKey(e), 100);
      return;
    }
    const h = (e) => {
      if (SL.isTyping(e)) return;
      if (handleKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', h, true);
    offKeys = () => window.removeEventListener('keydown', h, true);
  }

  /**
   * opts: { word, lang, native, sentence, tokens, index, rect, player, cue, title, url, time, onClose }
   */
  function open(opts) {
    close();
    const st = Object.assign({}, opts);
    st.lang = SL.normLang(st.lang);
    st.native = SL.normLang(st.native || SL.S.nativeLang);
    if (st.tokens && st.index != null) {
      st.a = st.index;
      st.b = st.index;
    }
    st.word = phrase(st) || st.word;
    st.gen = 0;
    st.data = {};
    st.menu = null;
    cur = st;

    const root = SL.root();
    el = document.createElement('div');
    el.className = 'sl-card';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Word lookup');
    el.dir = 'ltr';
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      // Buttons never take focus from a mouse click, so Space / Enter keep their card and
      // player meaning afterwards; Tab still reaches them for keyboard use.
      if (e.button === 0 && e.target.closest && e.target.closest('button,summary')) e.preventDefault();
    });
    el.addEventListener('click', onClick);
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    inner = document.createElement('div');
    inner.className = 'cin';
    el.appendChild(inner);
    root.appendChild(el);

    bindKeys();

    render();
    position(st.rect);
    load();
    SL.send('history.add', { entry: { word: st.word, lang: st.lang, sentence: st.sentence || '', title: st.title || document.title, url: st.url || location.href } }).catch(() => {});
    if (SL.S.ttsOnLookup) speak();
  }

  function position(rect) {
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(380, vw - 16);
    el.style.width = w + 'px';
    const r = rect || { left: vw / 2, right: vw / 2, top: vh / 2, bottom: vh / 2, width: 0, height: 0 };
    let left = r.left + (r.width || 0) / 2 - w / 2;
    left = Math.max(8, Math.min(vw - w - 8, left));
    el.style.left = left + 'px';
    const spaceAbove = r.top - 12;
    const spaceBelow = vh - r.bottom - 12;
    // Never taller than the window; on small players the body scrolls and the footer stays.
    const cap = (space) => Math.max(Math.min(180, vh - 16), Math.min(space - 8, vh - 16, 560));
    // When neither side has room (tiny window), the card slides over the word but stays on screen.
    if (spaceAbove >= spaceBelow) {
      const m = cap(spaceAbove);
      el.style.top = '';
      el.style.bottom = Math.max(8, Math.min(vh - r.top + 10, vh - 8 - m)) + 'px';
      el.style.maxHeight = m + 'px';
    } else {
      const m = cap(spaceBelow);
      el.style.bottom = '';
      el.style.top = Math.max(8, Math.min(r.bottom + 10, vh - 8 - m)) + 'px';
      el.style.maxHeight = m + 'px';
    }
    el.classList.toggle('compact', parseFloat(el.style.maxHeight) < 300 || w < 330);
    placeMenu();
  }

  function statusOf(st) {
    return W().lang === st.lang ? W().status(SL.normWord(st.word, st.lang)) : 0;
  }

  function render() {
    if (!el || !cur) return;
    const st = cur;
    const d = st.data;
    const s = SL.S;
    const g = d.google;
    const status = statusOf(st);
    const reading = (d.jisho && d.jisho[0] && d.jisho[0].reading && d.jisho[0].reading !== st.word ? d.jisho[0].reading : '') || (g && g.translit && g.translit.toLowerCase() !== st.word.toLowerCase() ? g.translit : '');
    st.reading = reading;
    const rtl = SL.langInfo(st.lang).rtl;
    const dirAttr = rtl ? 'dir="rtl"' : '';

    // Header: word · reading · listen · status   …   selection · keys · close
    const [, sLabel, , sColor] = STATUS[status] || STATUS[0];
    let h = '';
    h += `<div class="hd">
      <div class="hl">
        <div class="hw"><span class="word" ${dirAttr}>${esc(st.word)}</span>${reading ? `<span class="reading">${esc(reading)}</span>` : ''}</div>
        <button class="ib play" data-act="speak" title="Listen (P)" aria-label="Listen">${SL.icon('speaker', 17)}</button>
        <button class="pill s${status}${st.menu === 'status' ? ' open' : ''}" data-act="statusmenu" style="--c:${sColor}" aria-haspopup="menu" aria-expanded="${st.menu === 'status'}" title="Word status (1–4)"><i class="dot"></i><span>${sLabel}</span>${CHEV}</button>
      </div>
      <div class="hr">
      ${
        st.tokens
          ? `<span class="span-ctl"><button class="ib sm" data-act="shrink" title="Shorter selection (←)" aria-label="Shorter selection">${SL.icon('minus', 13)}</button><button class="ib sm" data-act="grow" title="Add the next word (→)" aria-label="Add the next word">${SL.icon('plus', 13)}</button></span>`
          : ''
      }
        <button class="ib sm help${st.menu === 'keys' ? ' open' : ''}" data-act="keys" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" aria-haspopup="dialog" aria-expanded="${st.menu === 'keys'}">?</button>
        <button class="ib sm" data-act="close" title="Close (Esc)" aria-label="Close">${SL.icon('close', 15)}</button>
      </div>
    </div>`;

    h += `<div class="bd">`;

    // Translation first
    if (g) {
      const terms = g.dict.length ? g.dict : [];
      h += `<section class="sec tr-sec"><div class="gloss">${esc(g.translation)}</div>`;
      for (const d1 of terms.slice(0, 4)) {
        h += `<div class="pos-row"><span class="pos">${esc(d1.pos)}</span>${d1.terms.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>`;
      }
      if (g.base && SL.normWord(g.base, st.lang) !== SL.normWord(st.word, st.lang)) {
        h += `<div class="base">Base form <button class="lnk" data-act="lookup" data-word="${esc(g.base)}">${esc(g.base)}</button></div>`;
      }
      h += `</section>`;
    } else if (d.googleErr) {
      h += `<section class="sec tr-sec unav"><div class="ut">Translation unavailable<button class="lnk retry" data-act="retry">Try again</button></div><div class="why">${esc(shortErr(d.googleErr))}</div></section>`;
    } else {
      h += `<section class="sec tr-sec"><div class="sk big"></div><div class="sk short"></div></section>`;
    }

    // Jisho
    if (d.jisho && d.jisho.length) {
      h += `<section class="sec"><h4>Jisho</h4>`;
      for (const j of d.jisho.slice(0, 2)) {
        const tags = [j.common ? 'common' : '', ...(j.jlpt || [])].filter(Boolean);
        h += `<div class="jentry"><div class="jhw">${esc(j.word)} <span class="reading">${esc(j.reading)}</span>${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div><ol>`;
        for (const sense of j.senses.slice(0, 4)) h += `<li>${sense.pos ? `<span class="pos">${esc(sense.pos)}</span> ` : ''}${esc(sense.defs.join('; '))}</li>`;
        h += `</ol></div>`;
      }
      h += `</section>`;
    } else if (s.dictJisho && st.lang === 'ja' && d.jisho === undefined) {
      h += `<section class="sec"><h4>Jisho</h4><div class="sk"></div><div class="sk short"></div></section>`;
    }

    // Wiktionary
    if (d.wiki && d.wiki.entries && d.wiki.entries.length) {
      h += `<section class="sec"><h4>Wiktionary${d.wiki.word !== st.word ? ` · ${esc(d.wiki.word)}` : ''}</h4>`;
      for (const e of d.wiki.entries.slice(0, 3)) {
        h += `<div class="pos">${esc(e.pos)}</div><ol>`;
        for (const def of e.defs.slice(0, 4)) {
          h += `<li>${esc(def.text)}`;
          for (const ex of def.examples.slice(0, 1)) h += `<div class="ex-mini" ${dirAttr}>${esc(ex.text)}${ex.translation ? `<span> — ${esc(ex.translation)}</span>` : ''}</div>`;
          h += `</li>`;
        }
        h += `</ol>`;
      }
      h += `</section>`;
    } else if (s.dictWiktionary && d.wiki === undefined) {
      h += `<section class="sec"><h4>Wiktionary</h4><div class="sk"></div><div class="sk short"></div></section>`;
    }

    // Monolingual definitions from Google
    if (g && g.defs && g.defs.length) {
      h += `<details class="sec" ${st.defsOpen ? 'open' : ''}><summary><h4>Definitions in ${esc(SL.langName(st.lang))}</h4></summary>`;
      for (const dd of g.defs.slice(0, 3)) {
        h += `<div class="pos">${esc(dd.pos)}</div><ol ${dirAttr}>`;
        for (const e of dd.entries) h += `<li>${esc(e.gloss)}${e.example ? `<div class="ex-mini">${esc(e.example)}</div>` : ''}</li>`;
        h += `</ol>`;
      }
      h += `</details>`;
    }

    // Examples
    const inVideo = st.player ? st.player.examplesFor(st.word, st.cue) : [];
    if (inVideo.length) {
      h += `<section class="sec"><h4>In this video</h4>`;
      for (const c of inVideo.slice(0, 4)) {
        h += `<button class="ex row" data-act="seek" data-time="${c.start}" ${dirAttr}><span class="t">${SL.fmtTime(c.start)}</span><span>${highlight(c.text, st.word)}</span></button>`;
      }
      h += `</section>`;
    }
    if (s.exTatoeba) {
      if (d.tatoeba && d.tatoeba.length) {
        h += `<section class="sec"><h4>Example sentences</h4>`;
        for (const ex of d.tatoeba.slice(0, 5)) {
          h += `<div class="ex"><div ${dirAttr}>${highlight(ex.text, st.word)} <button class="ib xs" data-act="say" data-text="${esc(ex.text)}" title="Listen" aria-label="Listen">${SL.icon('speaker', 14)}</button></div>${ex.translation ? `<div class="tr">${esc(ex.translation)}</div>` : ''}</div>`;
        }
        h += `</section>`;
      } else if (!d.tatoebaDone) {
        h += `<section class="sec"><h4>Example sentences</h4><div class="sk"></div><div class="sk short"></div></section>`;
      }
    }
    if (s.exGoogle && g && g.examples && g.examples.length && !(d.tatoeba && d.tatoeba.length >= 3)) {
      h += `<section class="sec"><h4>More examples</h4>${g.examples
        .slice(0, 3)
        .map((x) => `<div class="ex" ${dirAttr}>${highlight(x, st.word)}</div>`)
        .join('')}</section>`;
    }

    // Sentence
    if (st.sentence) {
      h += `<section class="sec sent"><h4>Sentence</h4><div class="s" ${dirAttr}>${highlight(st.sentence, st.word)}</div>${
        d.sentenceTr ? `<div class="tr">${esc(d.sentenceTr)}</div>` : d.sentenceTrErr ? '' : '<div class="sk short"></div>'
      }</section>`;
    }

    if (s.externalLinks) {
      h += `<div class="links">${links(st.word, st.lang)
        .map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`)
        .join('')}</div>`;
    }
    h += `</div>`;

    // Actions: Add to Anki (prominent) · deck · bookmark · copy
    const added = st.added;
    const deck = deckFor(st.lang);
    const bkey = SL.esc(String((SL.S.keyBookmark || 'b')).toUpperCase());
    const bmOn = !!st.bm;
    h += `<div class="ft">
      <button class="btn primary" data-act="anki" ${st.adding ? 'disabled' : ''}>${SL.icon(added ? 'check' : 'cards', 16)}<span class="lbl">${st.adding ? esc(st.adding) : added ? esc(added) : 'Add to Anki'}</span><kbd>E</kbd></button>
      <button class="btn deck${st.menu === 'deck' ? ' open' : ''}" data-act="deck" aria-haspopup="menu" aria-expanded="${st.menu === 'deck'}" title="Anki deck for ${esc(SL.langName(st.lang))}: ${esc(deck)}"><span class="dn">${esc(shortDeck(deck))}</span>${CHEV}</button>
      <button class="btn icon bm${bmOn ? ' on' : ''}" data-act="bookmark" aria-pressed="${bmOn}" ${st.bmBusy ? 'disabled' : ''} title="${bmOn ? 'Remove bookmark' : st.player && st.cue ? 'Bookmark this line' : 'Bookmark this sentence'} (${bkey})" aria-label="${bmOn ? 'Remove bookmark' : 'Bookmark'}">${BOOKMARK(bmOn)}</button>
      <button class="btn icon" data-act="copy" title="Copy word" aria-label="Copy word">${SL.icon('copy', 16)}</button>
    </div>`;

    const bd = inner.querySelector('.bd');
    const scroll = bd ? bd.scrollTop : 0;
    const det = inner.querySelector('details.sec');
    if (det) st.defsOpen = det.open;
    inner.innerHTML = h;
    const bd2 = inner.querySelector('.bd');
    if (bd2) bd2.scrollTop = scroll;
    if (st.menu === 'status') renderStatusMenu();
    placeMenu();
  }

  function shortDeck(name) {
    // "Languages::Spanish::Mining" → "Mining"; the full path is in the title and the menu.
    const parts = String(name).split('::');
    return parts[parts.length - 1] || name;
  }

  function highlight(text, word) {
    const e = esc(text);
    if (!word) return e;
    const w = esc(word);
    const i = e.toLocaleLowerCase().indexOf(w.toLocaleLowerCase());
    if (i < 0) return e;
    return e.slice(0, i) + '<mark>' + e.slice(i, i + w.length) + '</mark>' + e.slice(i + w.length);
  }

  // ---------------- menus (status, deck) ----------------
  function ensureMenu(kind) {
    if (!menuEl) {
      menuEl = document.createElement('div');
      el.appendChild(menuEl);
    }
    menuEl.setAttribute('role', kind === 'keys' ? 'dialog' : 'menu');
    if (menuEl.dataset.kind !== kind) {
      menuEl.dataset.kind = kind;
      delete menuEl.dataset.now;
      menuEl.textContent = '';
    }
    menuEl.className = 'cmenu ' + kind;
    return menuEl;
  }

  function closeMenu() {
    if (!cur || !cur.menu) return false;
    cur.menu = null;
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    render();
    return true;
  }

  /**
   * Menus never cover the card's other controls: the status and keys menus hang below the
   * header (status left-aligned under its pill, keys right-aligned under "?"), the deck menu
   * stands on top of the footer, right-aligned to the deck button. Only one is open at a time.
   * When the preferred side has no room they flip to the outside of the card.
   */
  function placeMenu() {
    if (!menuEl || !cur || !cur.menu || !inner || !el) return;
    const kind = cur.menu;
    const btn = inner.querySelector(kind === 'deck' ? '[data-act="deck"]' : kind === 'keys' ? '[data-act="keys"]' : '[data-act="statusmenu"]');
    const hd = inner.querySelector('.hd');
    const ft = inner.querySelector('.ft');
    if (!btn || !hd || !ft) return;
    const r = btn.getBoundingClientRect();
    const hr = hd.getBoundingClientRect();
    const fr = ft.getBoundingClientRect();
    const cr = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    menuEl.style.maxHeight = '';
    const mw = menuEl.offsetWidth || 220;
    const mh = menuEl.offsetHeight || 160;
    const left = kind === 'status' ? r.left : r.right - mw;
    menuEl.style.left = Math.max(8, Math.min(vw - mw - 8, left)) + 'px';
    const GAP = 6;
    const down = (y) => {
      menuEl.style.bottom = '';
      menuEl.style.top = y + 'px';
      menuEl.style.maxHeight = Math.max(96, vh - y - 8) + 'px';
    };
    const up = (y) => {
      menuEl.style.top = '';
      menuEl.style.bottom = vh - y + 'px';
      menuEl.style.maxHeight = Math.max(96, y - 8) + 'px';
    };
    if (kind === 'deck') {
      const want = Math.min(mh, 220);
      if (fr.top - GAP - want >= 8) up(fr.top - GAP);
      else if (vh - cr.bottom - GAP - want >= 8) down(cr.bottom + GAP);
      else if (cr.top - GAP - want >= 8) up(cr.top - GAP);
      else up(fr.top - GAP);
    } else {
      // Below the header, as long as it stays clear of the footer.
      const above = cr.top - GAP - 8;
      const below = vh - cr.bottom - GAP - 8;
      if (hr.bottom + GAP + mh <= fr.top - GAP) down(hr.bottom + GAP);
      else if (above >= mh) up(cr.top - GAP);
      else if (below >= mh) down(cr.bottom + GAP);
      else if (Math.max(above, below) >= 96) (above > below ? up(cr.top - GAP) : down(cr.bottom + GAP));
      else down(hr.bottom + GAP);
    }
  }

  function toggleKeysMenu() {
    const st = cur;
    if (!st) return;
    if (st.menu === 'keys') return closeMenu();
    st.menu = 'keys';
    const m = ensureMenu('keys');
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', 'Keyboard shortcuts');
    const bk = esc(String(SL.S.keyBookmark || 'b').toUpperCase());
    const rows = [
      [['E'], 'Add to Anki'],
      [['1', '–', '4'], 'Set status'],
      [[bk], 'Bookmark line'],
      [['P'], 'Listen'],
      [['→'], 'Add next word'],
      [['←'], 'Remove last word'],
      [['⇧', '←'], 'Add previous word'],
      [['Esc'], 'Close'],
    ];
    if (!st.tokens) rows.splice(4, 3);
    m.innerHTML =
      `<div class="mh">Card keys</div>` +
      rows.map(([keys, label]) => `<div class="kr"><span class="ml">${label}</span><span class="ks">${keys.map((k) => (k === '–' ? '<span class="to">–</span>' : `<kbd>${k}</kbd>`)).join('')}</span></div>`).join('');
    render();
  }

  function renderStatusMenu() {
    const st = cur;
    const m = ensureMenu('status');
    const now = statusOf(st);
    // Rebuild only when the status changed, so keyboard focus survives sections loading in.
    if (m.dataset.now === String(now) && m.firstChild) return;
    m.dataset.now = String(now);
    m.setAttribute('aria-label', 'Word status');
    m.innerHTML = STATUS.map(
      ([v, label, key, color]) =>
        `<button role="menuitemradio" aria-checked="${now === v}" class="mi${now === v ? ' on' : ''}" data-status="${v}" style="--c:${color}"><i class="dot"></i><span class="ml">${label}</span><span class="ck">${now === v ? SL.icon('check', 14) : ''}</span><kbd>${key}</kbd></button>`
    ).join('');
  }

  function toggleStatusMenu() {
    const st = cur;
    if (!st) return;
    if (st.menu === 'status') return closeMenu();
    st.menu = 'status';
    render(); // renders the menu too
    const first = menuEl && menuEl.querySelector('.mi.on');
    if (first) first.focus({ preventScroll: true });
  }

  function toggleDeckMenu() {
    const st = cur;
    if (!st) return;
    if (st.menu === 'deck') return closeMenu();
    st.menu = 'deck';
    st.deckFilter = '';
    st.deckErr = '';
    const m = ensureMenu('deck');
    m.setAttribute('aria-label', 'Anki deck');
    m.innerHTML = `<div class="mh">Deck for ${esc(SL.langName(st.lang))}</div>
      <div class="mf">${SL.icon('search', 14)}<input type="text" placeholder="Filter or new deck name" aria-label="Filter decks" spellcheck="false" autocomplete="off"></div>
      <div class="ml-list" role="group"></div>`;
    const input = m.querySelector('input');
    // Keys typed here belong to this field only; keep them away from the video site.
    for (const t of ['keydown', 'keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());
    input.addEventListener('keydown', onDeckKey);
    input.addEventListener('input', () => {
      st.deckFilter = input.value;
      fillDecks();
    });
    render();
    fillDecks();
    input.focus({ preventScroll: true });
    if (!deckList) {
      loadDecks()
        .then(() => cur === st && st.menu === 'deck' && fillDecks())
        .catch((e) => {
          if (cur !== st || st.menu !== 'deck') return;
          st.deckErr = String((e && e.message) || e);
          fillDecks();
        });
    }
  }

  function deckOptions() {
    const st = cur;
    const saved = deckFor(st.lang);
    const q = (st.deckFilter || '').trim();
    const ql = q.toLocaleLowerCase();
    let names = deckList ? deckList.slice() : [saved];
    if (!names.includes(saved)) names.unshift(saved);
    if (ql) names = names.filter((n) => n.toLocaleLowerCase().includes(ql));
    const exact = q && (deckList || [saved]).some((n) => n.toLocaleLowerCase() === ql);
    return { saved, names, create: q && !exact ? q : '' };
  }

  function fillDecks() {
    const st = cur;
    if (!menuEl || !st || st.menu !== 'deck') return;
    const list = menuEl.querySelector('.ml-list');
    const { saved, names, create } = deckOptions();
    let h = '';
    for (const n of names.slice(0, 200)) {
      const on = n === saved;
      h += `<button role="menuitemradio" aria-checked="${on}" class="mi deck-i${on ? ' on' : ''}" data-deck="${esc(n)}" title="${esc(n)}"><span class="ml">${esc(n)}</span><span class="ck">${on ? SL.icon('check', 14) : ''}</span></button>`;
    }
    if (create) h += `<button role="menuitem" class="mi deck-i new" data-deck="${esc(create)}">${SL.icon('plus', 14)}<span class="ml">New deck “${esc(create)}”</span></button>`;
    if (!deckList && !st.deckErr) h += `<div class="mnote"><span class="sk"></span></div>`;
    if (st.deckErr) h += `<div class="mnote">Anki isn't reachable, so only the saved deck is listed. Open Anki to see all decks, or type a new name.</div>`;
    else if (deckList && !names.length && !create) h += `<div class="mnote">No decks match.</div>`;
    list.innerHTML = h;
    placeMenu();
  }

  function onDeckKey(e) {
    const items = menuEl ? [...menuEl.querySelectorAll('.deck-i')] : [];
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      el && el.focus && el.focus({ preventScroll: true });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = items.find((b) => b.classList.contains('kb')) || (cur.deckFilter ? items[0] : null);
      if (pick) chooseDeck(pick.dataset.deck);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      let i = items.findIndex((b) => b.classList.contains('kb'));
      items.forEach((b) => b.classList.remove('kb'));
      i = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
      items[i].classList.add('kb');
      items[i].scrollIntoView({ block: 'nearest' });
    }
  }

  function chooseDeck(deck) {
    const st = cur;
    if (!st || !deck) return;
    const lang = SL.normLang(st.lang);
    const map = Object.assign({}, SL.S.ankiDeckByLang || {}, { [lang]: deck });
    SL.S = Object.assign({}, SL.S, { ankiDeckByLang: map }); // the next card goes there straight away
    SL.setSettings({ ankiDeckByLang: map }).catch((e) => SL.toast(String(e.message || e), 'error'));
    if (deckList && !deckList.includes(deck)) deckList = deckList.concat(deck).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    st.added = null;
    closeMenu();
    SL.toast(`${SL.langName(lang)} cards go to “${deck}”`, 'ok');
  }

  // ---------------- data ----------------
  async function load() {
    const st = cur;
    if (!st) return;
    const gen = ++st.gen;
    const s = SL.S;
    const word = st.word;
    const alive = () => cur === st && st.gen === gen;
    const set = (k, v) => {
      if (!alive()) return;
      st.data[k] = v;
      render();
    };
    st.data = {};

    loadGoogle(st, set);
    if (s.dictWiktionary) {
      SL.send('lookup.wiktionary', { word, lang: st.lang })
        .then(async (w) => {
          if (!w.entries.length && st.data.google && st.data.google.base) {
            const w2 = await SL.send('lookup.wiktionary', { word: st.data.google.base, lang: st.lang }).catch(() => null);
            if (w2 && w2.entries.length) return set('wiki', w2);
          }
          set('wiki', w);
        })
        .catch(() => set('wiki', { entries: [] }));
    }
    if (s.dictJisho && st.lang === 'ja') {
      SL.send('lookup.jisho', { word }).then((j) => set('jisho', j || []), () => set('jisho', []));
    }
    if (s.exTatoeba) {
      SL.send('examples.tatoeba', { word, lang: st.lang, native: st.native })
        .then((t) => {
          if (!alive()) return;
          st.data.tatoebaDone = true;
          set('tatoeba', t);
        })
        .catch(() => {
          if (!alive()) return;
          st.data.tatoebaDone = true;
          render();
        });
    }
    if (st.sentence) {
      const known = st.sentenceTr || (st.player && st.cue && st.player.translationFor(st.cue));
      if (known) set('sentenceTr', known);
      else
        SL.send('translate', { text: st.sentence, sl: st.lang, tl: st.native }).then(
          (r) => (r && r.text ? set('sentenceTr', r.text) : set('sentenceTrErr', true)),
          () => set('sentenceTrErr', true)
        );
    }
    if (st.bm === undefined) loadBookmark(st);
  }

  function loadGoogle(st, set) {
    const s = SL.S;
    SL.send('lookup.google', { word: st.word, sl: st.lang, tl: st.native })
      .then((r) => {
        set('google', r);
        // If Wiktionary has nothing for the inflected form, try the base form.
        if (r.base && s.dictWiktionary && st.data.wiki && !st.data.wiki.entries.length) {
          SL.send('lookup.wiktionary', { word: r.base, lang: st.lang }).then((w) => w.entries.length && set('wiki', w), () => {});
        }
      })
      .catch((e) => set('googleErr', String((e && e.message) || e || 'no answer')));
  }

  /** "Try again" after a failed translation: only the translation is asked again. */
  function retryGoogle() {
    const st = cur;
    if (!st) return;
    const gen = st.gen;
    st.data.googleErr = null;
    render();
    loadGoogle(st, (k, v) => {
      if (cur !== st || st.gen !== gen) return;
      st.data[k] = v;
      render();
    });
  }

  /** Error text for the "unavailable" state: short, no URLs or stack noise. */
  function shortErr(msg) {
    const m = String(msg || '');
    if (/\b429\b|rate|sorry|too many/i.test(m)) return 'The translation service is busy. Try again in a minute.';
    if (/fetch|network|offline|ERR_/i.test(m)) return 'No connection to the translation service.';
    return m.replace(/https?:\/\/\S+/g, '').replace(/\s+from\s+\S+$/, '').slice(0, 120);
  }

  // ---------------- bookmarks ----------------
  /** What a bookmark of this card points at: the subtitle line (video) or the page sentence. */
  function bmTarget(st) {
    const video = !!(st.player && st.cue);
    const url = video ? location.href : st.url || location.href;
    return {
      video,
      url,
      key: SL.videoKey ? SL.videoKey(url) : url,
      time: video ? st.cue.start : null,
      end: video ? st.cue.end : null,
      text: video ? String(st.cue.text || '').replace(/\s*\n\s*/g, ' ').trim() : st.sentence || st.word,
    };
  }

  function sameBookmark(b, t) {
    if (!b || b.deleted) return false;
    if (t.video) return b.time != null && Math.round(b.time * 10) === Math.round(t.time * 10);
    // Page sentences: matched by text (the time is empty or 0 for them).
    return !b.time && b.text === t.text;
  }

  function loadBookmark(st) {
    const t = bmTarget(st);
    SL.send('bookmarks.list', { key: t.key }).then(
      (list) => {
        if (cur !== st) return;
        const found = (Array.isArray(list) ? list : []).find((b) => sameBookmark(b, t)) || null;
        if ((found && found.id) !== (st.bm && st.bm.id)) {
          st.bm = found;
          render();
        } else st.bm = found;
      },
      () => cur === st && (st.bm = null)
    );
  }

  /** A small JPEG of the current frame (≤192 px wide); '' when the video is DRM / cross-origin. */
  function frameThumb(video) {
    try {
      if (!video || !video.videoWidth || video.readyState < 2) return '';
      const w = Math.min(192, video.videoWidth);
      const h = Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      const url = c.toDataURL('image/jpeg', 0.72);
      return url.length > 32 ? url : '';
    } catch {
      return '';
    }
  }

  async function toggleBookmark() {
    const st = cur;
    if (!st || st.bmBusy) return;
    const t = bmTarget(st);
    st.bmBusy = true;
    render();
    try {
      if (st.bm) {
        await SL.send('bookmarks.remove', { id: st.bm.id });
        if (cur === st) st.bm = null;
        SL.toast('Bookmark removed');
      } else {
        const p = st.player;
        const bookmark = {
          url: t.url,
          title: st.title || document.title,
          site: (p && p.site && p.site.id !== 'generic' && p.site.name) || location.hostname.replace(/^www\./, ''),
          time: t.time,
          end: t.end,
          text: t.text,
          translation: st.data.sentenceTr || (p && st.cue && p.translationFor(st.cue)) || st.sentenceTr || '',
          lang: st.lang,
        };
        const thumb = t.video ? frameThumb(p.video) : '';
        if (thumb) bookmark.thumb = thumb;
        const saved = await SL.send('bookmarks.add', { bookmark });
        if (cur === st) st.bm = saved || { id: '' };
        SL.toast(t.video ? `Bookmarked ${SL.fmtTime ? SL.fmtTime(t.time) : ''}`.trim() : 'Sentence bookmarked', 'ok');
      }
    } catch (e) {
      SL.toast(String((e && e.message) || e), 'error');
    } finally {
      if (cur === st) {
        st.bmBusy = false;
        render();
      }
    }
  }

  function speak(text) {
    const st = cur;
    if (!st) return;
    const t = text || st.word;
    SL.send('tts.play', { text: t, lang: st.lang }).catch(() => {
      try {
        const u = new SpeechSynthesisUtterance(t);
        u.lang = st.lang;
        u.rate = SL.S.ttsRate || 1;
        speechSynthesis.speak(u);
      } catch {}
    });
  }

  async function setStatus(v) {
    const st = cur;
    if (!st) return;
    if (st.menu === 'status') {
      st.menu = null;
      if (menuEl) {
        menuEl.remove();
        menuEl = null;
      }
    }
    await SL.Words.use(st.lang);
    await SL.Words.set(st.word, v, st.lang);
    render();
  }

  function definitionFor(st) {
    const d = st.data;
    const parts = [];
    const g = d.google;
    if (g && g.dict.length) {
      for (const x of g.dict.slice(0, 3)) parts.push(`<div><i>${esc(x.pos)}</i> ${esc(x.terms.slice(0, 5).join(', '))}</div>`);
    } else if (g && g.translation) parts.push(`<div>${esc(g.translation)}</div>`);
    if (d.jisho && d.jisho[0]) {
      parts.push('<ol>' + d.jisho[0].senses.slice(0, 3).map((x) => `<li>${esc(x.defs.join('; '))}</li>`).join('') + '</ol>');
    } else if (d.wiki && d.wiki.entries && d.wiki.entries.length) {
      const e = d.wiki.entries[0];
      parts.push(`<div><i>${esc(e.pos)}</i></div><ol>` + e.defs.slice(0, 3).map((x) => `<li>${esc(x.text)}</li>`).join('') + '</ol>');
    }
    return parts.join('');
  }

  function plainDefinition(st) {
    const g = st.data.google;
    if (g && g.dict.length) return g.dict.map((x) => `${x.pos}: ${x.terms.slice(0, 5).join(', ')}`).join('\n');
    return (g && g.translation) || '';
  }

  async function addToAnki() {
    const st = cur;
    if (!st || st.adding) return;
    if (st.menu) closeMenu();
    st.adding = 'Adding…';
    render();
    try {
      const note = {
        word: st.word,
        lemma: (st.data.google && st.data.google.base) || st.word,
        reading: st.reading || '',
        sentence: st.sentence || '',
        sentenceTranslation: st.data.sentenceTr || '',
        definition: plainDefinition(st),
        definitionHtml: definitionFor(st),
        wordTranslation: (st.data.google && st.data.google.translation) || '',
        lang: st.lang,
        deck: deckFor(st.lang),
        title: st.title || document.title,
        url: st.url || location.href,
        time: st.cue ? st.cue.start : null,
      };
      if (st.player && st.cue) {
        st.adding = 'Recording…';
        render();
        Object.assign(note, await st.player.mediaFor(st.cue, { hideCard: () => el && (el.style.visibility = 'hidden'), showCard: () => el && (el.style.visibility = '') }));
      }
      const res = await SL.send('anki.add', { note });
      if (SL.S.markLearningOnAdd && statusOf(st) === 0) await setStatus(1);
      const deckName = (res && res.deck) || note.deck;
      st.added = res && res.queued ? 'Saved — sends when Anki opens' : 'Added to Anki';
      SL.toast(
        res && res.queued ? `Anki is closed. The card is saved and goes to “${deckName}” when Anki is open.` : `Added to “${deckName}”`,
        res && res.queued ? 'warn' : 'ok'
      );
    } catch (e) {
      SL.toast(String(e.message || e), 'error');
    } finally {
      if (cur === st) {
        st.adding = null;
        render();
      }
    }
  }

  function changeSelection(which) {
    const st = cur;
    if (!st || !st.tokens) return;
    const toks = st.tokens;
    const nextWord = (i, dir) => {
      for (let j = i + dir; j >= 0 && j < toks.length; j += dir) if (toks[j].w) return j;
      return -1;
    };
    if (which === 'grow') {
      const j = nextWord(st.b, 1);
      if (j >= 0) st.b = j;
    } else if (which === 'growLeft') {
      const j = nextWord(st.a, -1);
      if (j >= 0) st.a = j;
    } else if (which === 'shrink') {
      if (st.b > st.a) {
        const j = nextWord(st.b, -1);
        st.b = j >= st.a ? j : st.a;
      }
    } else if (which === 'shrinkLeft') {
      if (st.b > st.a) {
        const j = nextWord(st.a, 1);
        st.a = j <= st.b ? j : st.b;
      }
    }
    const w = phrase(st);
    if (w && w !== st.word) {
      st.word = w;
      st.added = null;
      st.defsOpen = false;
      render();
      load();
    }
  }

  function lookupWord(word) {
    const st = cur;
    if (!st) return;
    st.word = word;
    st.tokens = null;
    st.added = null;
    st.defsOpen = false;
    render();
    load();
  }

  function onClick(e) {
    const b = e.target.closest('[data-act],[data-status],[data-deck]');
    // A click anywhere else in the card closes an open menu.
    if (cur && cur.menu && (!menuEl || !menuEl.contains(e.target)) && !(b && /^(statusmenu|deck|keys)$/.test(b.dataset.act || ''))) closeMenu();
    if (!b) return;
    if (b.tagName === 'A') return;
    e.preventDefault();
    e.stopPropagation();
    if (b.dataset.status != null) return setStatus(+b.dataset.status);
    if (b.dataset.deck != null) return chooseDeck(b.dataset.deck);
    const st = cur;
    switch (b.dataset.act) {
      case 'close':
        return close();
      case 'speak':
        return speak();
      case 'say':
        return speak(b.dataset.text);
      case 'anki':
        return addToAnki();
      case 'statusmenu':
        return toggleStatusMenu();
      case 'deck':
        return toggleDeckMenu();
      case 'keys':
        return toggleKeysMenu();
      case 'bookmark':
        return toggleBookmark();
      case 'retry':
        return retryGoogle();
      case 'copy':
        navigator.clipboard && navigator.clipboard.writeText(st.word).then(() => SL.toast('Copied'), () => {});
        return;
      case 'grow':
        return changeSelection('grow');
      case 'shrink':
        return changeSelection('shrink');
      case 'lookup':
        return lookupWord(b.dataset.word);
      case 'seek':
        if (st.player) st.player.seek(+b.dataset.time, true);
        return;
    }
  }

  /** Returns true when the key was used (the hub then stops it reaching the page). */
  function handleKey(e) {
    if (!el || e.ctrlKey || e.metaKey || e.altKey) return false;
    const k = e.key;
    if (k === 'Escape') {
      if (!closeMenu()) close();
      return true;
    }
    if (k === '1' || k === '2' || k === '3' || k === '4') {
      setStatus(+k - 1);
      return true;
    }
    if (k === 'Enter' || k === ' ') {
      // Enter / Space on a focused control (reached with Tab, or a menu item) presses it.
      // Mouse clicks never focus card buttons (see mousedown in open), so otherwise Enter adds
      // the card and Space goes on to the player.
      const t = e.composedPath ? e.composedPath()[0] : e.target;
      if (t && t.tagName && el.contains(t) && /^(BUTTON|A|SUMMARY)$/.test(t.tagName)) {
        t.click();
        return true;
      }
      if (k === ' ') return false;
      addToAnki();
      return true;
    }
    // keyChar maps non-Latin layouts (Cyrillic, Greek…) to the Latin key in the same place.
    const c = SL.keyChar ? SL.keyChar(e) : k.toLowerCase();
    if (c === 'e') {
      addToAnki();
      return true;
    }
    if (c === 'p') {
      speak();
      return true;
    }
    if (c === String(SL.S.keyBookmark || 'b').toLowerCase()) {
      toggleBookmark();
      return true;
    }
    if (k === '?') {
      toggleKeysMenu();
      return true;
    }
    if (k === 'ArrowRight') {
      changeSelection(e.shiftKey ? 'shrinkLeft' : 'grow');
      return true;
    }
    if (k === 'ArrowLeft') {
      changeSelection(e.shiftKey ? 'growLeft' : 'shrink');
      return true;
    }
    if (cur && cur.menu === 'status' && (k === 'ArrowDown' || k === 'ArrowUp')) {
      const items = [...menuEl.querySelectorAll('.mi')];
      const i = items.indexOf(menuEl.getRootNode().activeElement);
      const n = k === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
      items[n].focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  // Close when clicking elsewhere.
  document.addEventListener(
    'mousedown',
    (e) => {
      if (!el) return;
      const path = e.composedPath();
      if (path.includes(el)) return;
      if (cur && cur.keepOpenOn && path.some((n) => cur.keepOpenOn(n))) return;
      close();
    },
    true
  );

  window.addEventListener('resize', () => placeMenu());

  // Bookmarks changed elsewhere (another tab, the library, sync): refresh the button.
  try {
    SL.api.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.type !== 'bookmarks.changed' || !el || !cur) return;
      if (msg.key && msg.key !== bmTarget(cur).key) return;
      loadBookmark(cur);
    });
  } catch {}

  SL.deckFor = SL.deckFor || deckFor;
  SL.Card = { open, close, isOpen, position, addToAnki, toggleBookmark, current: () => cur, rerender: render, deckFor };
  SL.Words && SL.Words.on(() => el && render());
  SL.watchSettings && SL.watchSettings(() => el && render());
})(typeof globalThis !== 'undefined' ? globalThis : self);
