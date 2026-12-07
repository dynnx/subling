/* Subling — lookup card: dictionary, translations, examples, word status, Anki. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const esc = SL.esc;
  const W = () => SL.Words;

  let el = null;
  let cur = null; // current lookup state
  let onKey = null;

  const STATUS = [
    [0, 'New', '1'],
    [1, 'Learning', '2'],
    [2, 'Known', '3'],
    [3, 'Ignore', '4'],
  ];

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
    if (onKey) {
      window.removeEventListener('keydown', onKey, true);
      onKey = null;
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
    cur = st;

    const root = SL.root();
    el = document.createElement('div');
    el.className = 'sl-card';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Word lookup');
    el.dir = 'ltr';
    el.addEventListener('mousedown', (e) => e.stopPropagation());
    el.addEventListener('click', onClick);
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    root.appendChild(el);

    onKey = (e) => handleKey(e);
    window.addEventListener('keydown', onKey, true);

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
    const w = Math.min(400, vw - 16);
    el.style.width = w + 'px';
    const r = rect || { left: vw / 2, right: vw / 2, top: vh / 2, bottom: vh / 2, width: 0, height: 0 };
    let left = r.left + (r.width || 0) / 2 - w / 2;
    left = Math.max(8, Math.min(vw - w - 8, left));
    el.style.left = left + 'px';
    const spaceAbove = r.top - 12;
    const spaceBelow = vh - r.bottom - 12;
    if (spaceAbove >= spaceBelow) {
      el.style.top = '';
      el.style.bottom = vh - r.top + 10 + 'px';
      el.style.maxHeight = Math.max(200, spaceAbove - 8) + 'px';
    } else {
      el.style.bottom = '';
      el.style.top = r.bottom + 10 + 'px';
      el.style.maxHeight = Math.max(200, spaceBelow - 8) + 'px';
    }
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

    let h = '';
    h += `<div class="hd">
      <div class="hw-row">
        ${st.tokens ? `<button class="ib sm" data-act="shrink" title="Shorter selection (←)">${SL.icon('minus', 14)}</button>` : ''}
        <div class="hw" ${rtl ? 'dir="rtl"' : ''}><span class="word">${esc(st.word)}</span>${reading ? `<span class="reading">${esc(reading)}</span>` : ''}</div>
        ${st.tokens ? `<button class="ib sm" data-act="grow" title="Add the next word (→)">${SL.icon('plus', 14)}</button>` : ''}
        <button class="ib" data-act="speak" title="Listen (P)">${SL.icon('speaker')}</button>
        <span class="sp"></span>
        <button class="ib" data-act="close" title="Close (Esc)">${SL.icon('close')}</button>
      </div>
      <div class="seg" role="radiogroup" aria-label="Word status">
        ${STATUS.map(([v, label, key]) => `<button role="radio" aria-checked="${status === v}" class="${status === v ? 'on' : ''} s${v}" data-status="${v}" title="${label} (${key})">${label}</button>`).join('')}
      </div>
    </div>`;

    h += `<div class="bd">`;

    // Base form
    if (g && g.base && SL.normWord(g.base, st.lang) !== SL.normWord(st.word, st.lang)) {
      h += `<div class="base">Base form <button class="lnk" data-act="lookup" data-word="${esc(g.base)}">${esc(g.base)}</button></div>`;
    }

    // Translation chips
    if (g) {
      const terms = g.dict.length ? g.dict : [];
      h += `<section class="sec"><div class="gloss">${esc(g.translation)}</div>`;
      for (const d1 of terms.slice(0, 4)) {
        h += `<div class="pos-row"><span class="pos">${esc(d1.pos)}</span>${d1.terms.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>`;
      }
      h += `</section>`;
    } else if (d.googleErr) {
      h += `<section class="sec muted">Translation unavailable: ${esc(d.googleErr)}</section>`;
    } else {
      h += `<section class="sec"><div class="sk"></div><div class="sk short"></div></section>`;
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
    }

    // Wiktionary
    if (d.wiki && d.wiki.entries && d.wiki.entries.length) {
      h += `<section class="sec"><h4>Wiktionary${d.wiki.word !== st.word ? ` · ${esc(d.wiki.word)}` : ''}</h4>`;
      for (const e of d.wiki.entries.slice(0, 3)) {
        h += `<div class="pos">${esc(e.pos)}</div><ol>`;
        for (const def of e.defs.slice(0, 4)) {
          h += `<li>${esc(def.text)}`;
          for (const ex of def.examples.slice(0, 1)) h += `<div class="ex-mini" ${rtl ? 'dir="rtl"' : ''}>${esc(ex.text)}${ex.translation ? `<span> — ${esc(ex.translation)}</span>` : ''}</div>`;
          h += `</li>`;
        }
        h += `</ol>`;
      }
      h += `</section>`;
    }

    // Monolingual definitions from Google
    if (g && g.defs && g.defs.length) {
      h += `<details class="sec"><summary><h4>Definitions in ${esc(SL.langName(st.lang))}</h4></summary>`;
      for (const dd of g.defs.slice(0, 3)) {
        h += `<div class="pos">${esc(dd.pos)}</div><ol ${rtl ? 'dir="rtl"' : ''}>`;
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
        h += `<button class="ex row" data-act="seek" data-time="${c.start}" ${rtl ? 'dir="rtl"' : ''}><span class="t">${SL.fmtTime(c.start)}</span><span>${highlight(c.text, st.word)}</span></button>`;
      }
      h += `</section>`;
    }
    if (s.exTatoeba) {
      if (d.tatoeba && d.tatoeba.length) {
        h += `<section class="sec"><h4>Example sentences</h4>`;
        for (const ex of d.tatoeba.slice(0, 5)) {
          h += `<div class="ex"><div ${rtl ? 'dir="rtl"' : ''}>${highlight(ex.text, st.word)} <button class="ib xs" data-act="say" data-text="${esc(ex.text)}" title="Listen">${SL.icon('speaker', 14)}</button></div>${ex.translation ? `<div class="tr">${esc(ex.translation)}</div>` : ''}</div>`;
        }
        h += `</section>`;
      } else if (!d.tatoebaDone) {
        h += `<section class="sec"><h4>Example sentences</h4><div class="sk"></div></section>`;
      }
    }
    if (s.exGoogle && g && g.examples && g.examples.length && !(d.tatoeba && d.tatoeba.length >= 3)) {
      h += `<section class="sec"><h4>More examples</h4>${g.examples
        .slice(0, 3)
        .map((x) => `<div class="ex" ${rtl ? 'dir="rtl"' : ''}>${highlight(x, st.word)}</div>`)
        .join('')}</section>`;
    }

    // Sentence
    if (st.sentence) {
      h += `<section class="sec sent"><h4>Sentence</h4><div class="s" ${rtl ? 'dir="rtl"' : ''}>${highlight(st.sentence, st.word)}</div>${
        d.sentenceTr ? `<div class="tr">${esc(d.sentenceTr)}</div>` : '<div class="sk short"></div>'
      }</section>`;
    }

    if (s.externalLinks) {
      h += `<div class="links">${links(st.word, st.lang)
        .map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`)
        .join('')}</div>`;
    }
    h += `</div>`;

    const added = st.added;
    h += `<div class="ft">
      <button class="btn primary" data-act="anki" ${st.adding ? 'disabled' : ''}>${SL.icon(added ? 'check' : 'cards', 16)}<span>${st.adding ? esc(st.adding) : added ? esc(added) : 'Add to Anki'}</span><kbd>E</kbd></button>
      <button class="btn" data-act="copy" title="Copy word">${SL.icon('copy', 16)}</button>
    </div>`;

    const scroll = el.querySelector('.bd') ? el.querySelector('.bd').scrollTop : 0;
    el.innerHTML = h;
    const bd = el.querySelector('.bd');
    if (bd) bd.scrollTop = scroll;
  }

  function highlight(text, word) {
    const e = esc(text);
    if (!word) return e;
    const w = esc(word);
    const i = e.toLocaleLowerCase().indexOf(w.toLocaleLowerCase());
    if (i < 0) return e;
    return e.slice(0, i) + '<mark>' + e.slice(i, i + w.length) + '</mark>' + e.slice(i + w.length);
  }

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

    SL.send('lookup.google', { word, sl: st.lang, tl: st.native })
      .then((r) => {
        set('google', r);
        // If Wiktionary has nothing for the inflected form, try the base form.
        if (r.base && s.dictWiktionary && st.data.wiki && !st.data.wiki.entries.length) {
          SL.send('lookup.wiktionary', { word: r.base, lang: st.lang }).then((w) => w.entries.length && set('wiki', w), () => {});
        }
      })
      .catch((e) => set('googleErr', e.message));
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
      SL.send('lookup.jisho', { word }).then((j) => set('jisho', j), () => set('jisho', []));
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
      else SL.send('translate', { text: st.sentence, sl: st.lang, tl: st.native }).then((r) => set('sentenceTr', r.text), () => {});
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
      st.added = res.queued ? 'Saved — sends when Anki opens' : 'Added to Anki';
      SL.toast(res.queued ? 'Anki is closed. The card is saved and will be sent when Anki is open.' : 'Card added to Anki', res.queued ? 'warn' : 'ok');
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
    render();
    load();
  }

  function onClick(e) {
    const b = e.target.closest('[data-act],[data-status]');
    if (!b) return;
    if (b.tagName === 'A') return;
    e.preventDefault();
    e.stopPropagation();
    if (b.dataset.status != null) return setStatus(+b.dataset.status);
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

  function handleKey(e) {
    if (!el || SL.isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let used = true;
    if (k === 'Escape') close();
    else if (k === '1' || k === '2' || k === '3' || k === '4') setStatus(+k - 1);
    else if (k.toLowerCase() === 'e' || k === 'Enter') addToAnki();
    else if (k.toLowerCase() === 'p') speak();
    else if (k === 'ArrowRight') changeSelection(e.shiftKey ? 'shrinkLeft' : 'grow');
    else if (k === 'ArrowLeft') changeSelection(e.shiftKey ? 'growLeft' : 'shrink');
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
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

  SL.Card = { open, close, isOpen, position, addToAnki, current: () => cur, rerender: render };
  SL.Words && SL.Words.on(() => el && render());
})(typeof globalThis !== 'undefined' ? globalThis : self);
