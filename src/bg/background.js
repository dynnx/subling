/* Subling — background: routes messages from pages, popup and settings. */
if (typeof importScripts === 'function' && typeof window === 'undefined') {
  importScripts('../shared/langs.js', '../shared/settings.js', 'net.js', 'translate.js', 'dict.js', 'anki.js', 'sync.js');
}

(function (g) {
  const SL = g.SL;
  const api = SL.api;

  // ---------- words (serialized so tabs never overwrite each other) ----------
  let chain = Promise.resolve();
  function serial(fn) {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  }

  // w:<lang> = { word: status }; wt:<lang> = { word: ms of last change }, removals keep their time
  // (sync needs it to know which device changed a word last; see docs/SYNC.md). Both are written
  // in one set() so listeners can tell these writes from direct ones.
  function setWords(lang, words, status) {
    return serial(async () => {
      const l = SL.normLang(lang);
      const key = 'w:' + l;
      const tkey = 'wt:' + l;
      const got = await api.storage.local.get([key, tkey]);
      const cur = got[key] || {};
      const times = got[tkey] || {};
      const now = Date.now();
      let changed = false;
      for (const w of words) {
        const k = SL.normWord(w, lang);
        if (!k) continue;
        const was = cur[k] || 0;
        if (!status) delete cur[k];
        else cur[k] = status;
        if (was !== (status || 0)) {
          times[k] = now;
          changed = true;
        }
      }
      if (changed) await api.storage.local.set({ [key]: cur, [tkey]: times });
      return Object.keys(cur).length;
    });
  }
  SL.wordsSerial = serial;

  function addHistory(entry) {
    return serial(async () => {
      const h = (await api.storage.local.get('history')).history || [];
      const k = SL.normWord(entry.word, entry.lang);
      const next = [Object.assign({ at: Date.now() }, entry)].concat(h.filter((x) => !(SL.normWord(x.word, x.lang) === k && x.lang === entry.lang)));
      await api.storage.local.set({ history: next.slice(0, 500) });
    });
  }

  // ---------- screenshots ----------
  async function capture(sender, rect, vw, maxW) {
    if (!sender.tab) throw new Error('Screenshots only work in a tab.');
    rect = rect || {};
    const dataUrl = await api.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 92 });
    const blob = await (await fetch(dataUrl)).blob();
    const bmp = await createImageBitmap(blob);
    const scale = vw ? bmp.width / vw : 1;
    let sx = Math.max(0, Math.round(rect.x * scale));
    let sy = Math.max(0, Math.round(rect.y * scale));
    let sw = Math.min(bmp.width - sx, Math.round(rect.w * scale));
    let sh = Math.min(bmp.height - sy, Math.round(rect.h * scale));
    if (!(sw >= 10 && sh >= 10)) {
      sx = 0;
      sy = 0;
      sw = bmp.width;
      sh = bmp.height;
    }
    const outW = Math.min(maxW || 640, sw);
    const outH = Math.round((sh * outW) / sw);
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);
    bmp.close();
    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    return SL.net.blobToB64(out);
  }

  // ---------- offscreen document (Chrome): audio playback + tab audio capture ----------
  let offscreenReady = null;
  async function ensureOffscreen() {
    if (!api.offscreen) return false;
    if (offscreenReady) return offscreenReady;
    offscreenReady = (async () => {
      const url = api.runtime.getURL('offscreen/offscreen.html');
      const ctx = api.runtime.getContexts ? await api.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] }) : [];
      if (!ctx.length) {
        await api.offscreen.createDocument({
          url: 'offscreen/offscreen.html',
          reasons: ['AUDIO_PLAYBACK', 'USER_MEDIA'],
          justification: 'Play pronunciation audio and record a subtitle line from the tab for Anki cards.',
        });
      }
      return true;
    })().catch((e) => {
      offscreenReady = null;
      throw e;
    });
    return offscreenReady;
  }

  async function playAudio(b64, mime) {
    if (api.offscreen) {
      await ensureOffscreen();
      return api.runtime.sendMessage({ target: 'offscreen', type: 'play', data: b64, mime });
    }
    // Firefox background page can play audio itself.
    const a = new Audio(`data:${mime || 'audio/mpeg'};base64,${b64}`);
    await a.play();
    return { ok: true };
  }

  async function tabAudioStart(tabId) {
    if (!api.tabCapture || !api.offscreen) throw new Error('Tab audio capture is not available in this browser.');
    await ensureOffscreen();
    const streamId = await new Promise((resolve, reject) => {
      api.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
        const err = api.runtime.lastError;
        if (!err && id) return resolve(id);
        const msg = (err && err.message) || '';
        // Chrome only lets an extension record a tab after the user invokes it there
        // (the Alt+Shift+E command or the toolbar button); in-page keys don't count.
        if (/not been invoked|activeTab|invoke/i.test(msg)) reject(new Error('Press Alt+Shift+E (or click the Subling button) once on this tab to allow audio recording.'));
        else reject(new Error(msg || 'Could not capture this tab.'));
      });
    });
    const res = await api.runtime.sendMessage({ target: 'offscreen', type: 'rec.start', streamId });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Could not start recording.');
    return true;
  }

  async function tabAudioStop() {
    const res = await api.runtime.sendMessage({ target: 'offscreen', type: 'rec.stop' });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Recording failed.');
    return res.data;
  }

  // ---------- fetching subtitle files for pages ----------
  // Cookies are sent only to Netflix's subtitle hosts, which need them; any other
  // page-supplied URL is fetched anonymously so pages can't read cross-origin as the user.
  const CRED_HOSTS = /(^|\.)(nflxvideo\.net|nflxso\.net|netflix\.com)$/i;
  async function fetchText(url, init) {
    let u;
    try {
      u = new URL(url);
    } catch {
      throw new Error('Bad URL');
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) URLs can be fetched.');
    const credentials = u.protocol === 'https:' && CRED_HOSTS.test(u.hostname) ? 'include' : 'omit';
    const res = await SL.net.fetchT(u.href, Object.assign({}, init || {}, { credentials }), 20000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  }

  // ---------- message router ----------
  const handlers = {
    async translate(m) {
      return SL.translate(m.text, m.sl, m.tl, { translit: m.translit });
    },
    async translateBatch(m) {
      return SL.translateBatch(m.lines || [], m.sl, m.tl);
    },
    async readings(m) {
      const words = (m.words || []).slice(0, 40);
      const out = new Array(words.length).fill('');
      for (let i = 0; i < words.length; i += 4) {
        await Promise.all(
          words.slice(i, i + 4).map(async (w, j) => {
            try {
              out[i + j] = (await SL.translate(w, m.lang, 'en', { translit: true, provider: 'google' })).translit || '';
            } catch {}
          })
        );
      }
      return out;
    },
    async 'lookup.google'(m) {
      return SL.dict.googleWord(m.word, m.sl, m.tl);
    },
    async 'lookup.wiktionary'(m) {
      return SL.dict.wiktionary(m.word, m.lang);
    },
    async 'lookup.jisho'(m) {
      return SL.dict.jisho(m.word);
    },
    async 'examples.tatoeba'(m) {
      return SL.dict.tatoeba(m.word, m.lang, m.native);
    },
    async 'tts.play'(m) {
      const b64 = await SL.dict.ttsAudio(m.text, m.lang);
      await playAudio(b64, 'audio/mpeg');
      return true;
    },
    async 'audio.play'(m) {
      await playAudio(m.data, m.mime);
      return true;
    },
    async fetchText(m) {
      return fetchText(m.url, m.init);
    },
    async 'words.set'(m) {
      return setWords(m.lang, m.words || [m.word], m.status);
    },
    async 'history.add'(m) {
      await addHistory(m.entry);
      return true;
    },
    async capture(m, sender) {
      return capture(sender, m.rect, m.vw, m.maxW);
    },
    async 'tabAudio.start'(m, sender) {
      if (!sender.tab) throw new Error('Audio recording only works in a tab.');
      return tabAudioStart(sender.tab.id);
    },
    async 'tabAudio.stop'() {
      return tabAudioStop();
    },
    async 'anki.connect'() {
      return SL.anki.connect();
    },
    async 'anki.call'(m) {
      const allowed = ['deckNames', 'modelNames', 'modelFieldNames', 'version', 'guiBrowse', 'findNotes'];
      if (!allowed.includes(m.action)) throw new Error('Not allowed: ' + m.action);
      return SL.anki.call(m.action, m.params || {});
    },
    async 'anki.add'(m) {
      const res = await SL.anki.add(m.note);
      updateBadge();
      return res;
    },
    async 'anki.flush'() {
      const res = await SL.anki.flush();
      updateBadge();
      return res;
    },
    async 'anki.queue'() {
      return (await SL.anki.queue()).length;
    },
    async 'anki.exportQueue'() {
      return SL.anki.exportQueueTSV();
    },
    async 'anki.clearQueue'() {
      await SL.anki.clearQueue();
      updateBadge();
      return true;
    },
    async 'anki.importKnown'(m) {
      const res = await SL.anki.importKnown(m);
      if (res.learning.length) await setWords(m.lang, res.learning, 1);
      if (res.known.length) await setWords(m.lang, res.known, 2);
      return { known: res.known.length, learning: res.learning.length, notes: res.notes };
    },
    async 'sync.now'() {
      return SL.sync.now({ manual: true });
    },
    async 'sync.status'() {
      return SL.sync.status();
    },
    async 'sync.config.set'(m) {
      return SL.sync.setConfig({ token: m.token });
    },
    async 'sync.disconnect'() {
      return SL.sync.disconnect();
    },
    async openOptions(m) {
      const url = api.runtime.getURL('options/options.html' + (m.hash ? '#' + m.hash : ''));
      await api.tabs.create({ url });
      return true;
    },
  };

  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target === 'offscreen') return false;
    const h = handlers[msg.type];
    if (!h) return false;
    Promise.resolve()
      .then(() => h(msg, sender))
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  });

  // ---------- badge shows cards waiting for Anki ----------
  async function updateBadge() {
    try {
      const n = (await SL.anki.queue()).length;
      await api.action.setBadgeBackgroundColor({ color: '#ff9f0a' });
      await api.action.setBadgeText({ text: n ? String(n) : '' });
    } catch {}
  }

  // ---------- context menu, commands, install ----------
  function menus() {
    if (!api.contextMenus) return;
    api.contextMenus.removeAll(() => {
      api.contextMenus.create({ id: 'sl-lookup', title: 'Look up “%s” with Subling', contexts: ['selection'] });
      api.contextMenus.create({ id: 'sl-anki', title: 'Add “%s” to Anki', contexts: ['selection'] });
    });
  }

  if (api.contextMenus) {
    api.contextMenus.onClicked.addListener((info, tab) => {
      if (!tab || tab.id == null) return;
      const type = info.menuItemId === 'sl-anki' ? 'ctx.anki' : 'ctx.lookup';
      api.tabs.sendMessage(tab.id, { type, text: info.selectionText }, { frameId: info.frameId || 0 }).catch(() => {});
    });
  }

  if (api.commands) {
    api.commands.onCommand.addListener(async (command, tab) => {
      tab = tab || (await api.tabs.query({ active: true, currentWindow: true }))[0];
      if (!tab) return;
      api.tabs.sendMessage(tab.id, { type: 'command', command }).catch(() => {});
    });
  }

  api.runtime.onInstalled.addListener((d) => {
    menus();
    updateBadge();
    if (d.reason === 'install') api.tabs.create({ url: api.runtime.getURL('options/options.html#welcome') });
  });
  api.runtime.onStartup && api.runtime.onStartup.addListener(() => {
    menus();
    updateBadge();
  });

  // Sync with the gist: on start, 30 s after a change, every 15 minutes (see bg/sync.js).
  SL.sync.install({ onCards: updateBadge });

  // Retry queued Anki cards every few minutes.
  if (api.alarms) {
    // Only create once: re-creating on every service-worker wake restarts the 5-minute period.
    Promise.resolve(api.alarms.get('sl-flush'))
      .then((a) => a || api.alarms.create('sl-flush', { periodInMinutes: 5 }))
      .catch(() => {});
    api.alarms.onAlarm.addListener(async (a) => {
      if (a.name !== 'sl-flush') return;
      if ((await SL.anki.queue()).length) {
        await SL.anki.flush().catch(() => {});
        updateBadge();
      }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
