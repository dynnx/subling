/* Subling — the small part that runs in every frame of every page (the extension's own world, at
 * document_start). The rest of the content scripts (content/load.json, about 860 KB) are added
 * only when this frame needs them:
 *   - a video big enough to watch (200 × 110 or more, like main.js bestVideo), or
 *   - subtitles the page downloaded (content/inject.js reports them), or
 *   - a word to look up: the look-up key (Shift) held, the right-click menu, colours on page text, or
 *     a chat Subling reads (Twitch, Kick, YouTube live chat).
 * Never where Subling is turned off, for the site or everywhere: turning it on in the menu or the
 * settings starts it. Only on YouTube a video still loads it, for the button in the player's toolbar (main.js).
 * The background adds the files (background.js 'content.load'); main.js then asks the page for
 * the subtitles it already reported (inject.js 'replay').
 * The iPhone, Mac and Safari builds list every file in the manifest instead (scripts/build.mjs).
 */
(function (g) {
  'use strict';
  if (g.__sublingBoot) return;
  g.__sublingBoot = true;
  // "Subling's content script is in this frame" (Check this tab, background.js refreshOpenTabs).
  g.__sublingContent = true;
  // Pointer movement wakes the video bar. These listeners go on window in the capture phase here, at
  // document_start, ahead of any the page adds: a player that stops mouse events in its own window
  // listener still lets them run. main.js picks them up through __sublingWake once it has loaded.
  const wakeOpts = { capture: true, passive: true };
  window.addEventListener('mousemove', (e) => g.__sublingWake && g.__sublingWake(e), wakeOpts);
  window.addEventListener('pointerdown', (e) => e.pointerType !== 'mouse' && g.__sublingWake && g.__sublingWake(e, 4000), wakeOpts);
  // The same for the keyboard: core.js's key hub runs ahead of the site's own shortcuts.
  const early = (g.__sublingEarly = { keydown: [], keypress: [], keyup: [] });
  for (const type of Object.keys(early)) window.addEventListener(type, (e) => early[type].forEach((fn) => fn(e)), true);
  const api = g.chrome || g.browser;
  if (!api || !api.runtime || !api.storage) return;

  const host = location.hostname;
  const CHAT = [/(^|\.)twitch\.tv$/, /(^|\.)kick\.com$/];
  const isChat = () => CHAT.some((re) => re.test(host)) || (/(^|\.)youtube\.com$/.test(host) && /^\/live_chat/.test(location.pathname));
  // The few settings this file needs, with their defaults (shared/settings.js DEFAULTS).
  const BASE = { enabled: true, disabledSites: [], pageLookup: true, pageLookupKey: 'Shift', pageHighlight: false, chatLookup: true, renderMode: 'full' };
  let S = null;
  let state = 'idle'; // idle | loading | loaded | failed
  let loading = null;
  const SL = (g.SL = g.SL || {});

  const siteOff = () => !!S && (S.disabledSites || []).includes(host);
  const off = () => !S || siteOff() || (!S.enabled && !/(^|\.)youtube\.com$/.test(host));
  const ran = () => !!g.__sublingRan; // main.js started
  const answers = () => !!g.__sublingAnswers; // main.js answers messages itself
  const alive = () => {
    try {
      return !!api.runtime.id;
    } catch {
      return false;
    }
  };

  function load(why) {
    if (loading) return loading;
    if (ran()) return Promise.resolve(true);
    state = 'loading';
    stopWatching();
    // The full settings come from shared/settings.js; this frame's short copy (for Check this tab)
    // must not stand in for them meanwhile.
    delete SL.S;
    loading = Promise.resolve()
      .then(() => api.runtime.sendMessage({ type: 'content.load', why }))
      .then((r) => {
        if (!r || !r.ok) throw new Error((r && r.error) || 'not loaded');
        state = 'loaded';
        return true;
      })
      .catch(() => {
        // The extension was updated or reloaded (this copy is cut off), or the page refused it.
        state = 'failed';
        return false;
      });
    return loading;
  }

  /** Waits for main.js to have its settings, then runs fn (a look-up from the right-click menu). */
  function whenReady(fn, tries = 60) {
    if (SL.S && SL.Reader && ran()) return fn();
    if (tries > 0) setTimeout(() => whenReady(fn, tries - 1), 50);
  }

  // ---------------------------------------------------------------- what needs the rest
  function bigVideo(v) {
    const r = v.getBoundingClientRect();
    return r.width >= 200 && r.height >= 110;
  }
  let ticks = 0;
  function videoHere() {
    const vids = document.getElementsByTagName('video');
    for (let i = 0; i < vids.length; i++) if (bigVideo(vids[i])) return true;
    // Some players keep the <video> inside an open shadow root: looked for less often.
    if (!vids.length && ticks % 5 === 0) {
      const all = document.querySelectorAll('*');
      for (let i = 0; i < all.length && i < 6000; i++) {
        const sr = all[i].shadowRoot;
        if (!sr) continue;
        for (const v of sr.querySelectorAll('video')) if (bigVideo(v)) return true;
      }
    }
    return false;
  }

  /** Does this frame need the rest now? */
  function wanted() {
    if (off()) return '';
    if (S.enabled && S.pageHighlight && S.renderMode !== 'light') return 'colours';
    if (S.enabled && S.chatLookup !== false && isChat()) return 'chat';
    if (document.documentElement && videoHere()) return 'video';
    return '';
  }

  let timer = 0;
  function check() {
    timer = 0;
    if (state !== 'idle' || ran() || !alive()) return;
    if (!document.hidden) {
      ticks++;
      const why = wanted();
      if (why) return load(why);
    }
    if (off()) return; // settings.onChanged starts it again
    // Often at first, while the page builds its player; then now and then.
    timer = setTimeout(check, ticks < 15 ? 1000 : 2500);
  }
  function soon() {
    if (state !== 'idle') return;
    clearTimeout(timer);
    timer = setTimeout(check, 150);
  }
  function stopWatching() {
    clearTimeout(timer);
    timer = 0;
  }

  // A video starting or getting its size (media events don't bubble; capture sees them).
  for (const ev of ['play', 'loadedmetadata', 'resize']) document.addEventListener(ev, (e) => e.target && e.target.tagName === 'VIDEO' && soon(), true);
  document.addEventListener('DOMContentLoaded', soon, { once: true });
  document.addEventListener('visibilitychange', () => !document.hidden && soon());

  // Subtitles, Netflix or Tubi tracks the page downloaded (inject.js): main.js asks for them again.
  document.addEventListener('subling:page', (e) => {
    if (state !== 'idle' || ran() || off() || !S.enabled) return;
    const d = String(e.detail || '');
    if (/^\{"kind":"(subs|netflix-tracks|tubi-tracks)"/.test(d)) load('subtitles');
  });

  // The look-up key held over a page: Reader (reader.js) takes it from the next pointer move.
  const KEYS = { Shift: 'Shift', Alt: 'Alt', Control: 'Control' };
  const typing = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
  window.addEventListener(
    'keydown',
    (e) => {
      if (state !== 'idle' || ran() || !S || !S.enabled || !S.pageLookup || siteOff()) return;
      if (e.key !== KEYS[S.pageLookupKey || 'Shift'] || e.repeat || typing(e.target)) return;
      load('lookup');
    },
    { capture: true, passive: true }
  );

  // ---------------------------------------------------------------- messages before the rest runs
  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type || answers()) return false; // main.js answers
    const top = window === window.top;
    switch (msg.type) {
      case 'state':
        // Same answer as main.js without a player: a frame with one answers first.
        if (!top) return false;
        setTimeout(() => sendResponse({ ok: true, noPlayer: true, host, site: '' }), 250);
        return true;
      case 'ctx.lookup':
      case 'ctx.anki':
        // Right-click → Look up / Add card: asked for by hand, so it works even where Subling is off.
        if (top || document.hasFocus()) load('menu').then((ok) => ok && whenReady(() => SL.Reader.lookupSelection(msg.text, msg.type === 'ctx.anki')));
        return false;
      case 'toast':
        if (top && msg.text) load('toast').then((ok) => ok && whenReady(() => SL.toast && SL.toast(String(msg.text), msg.kind || '')));
        return false;
    }
    return false;
  });

  // ---------------------------------------------------------------- settings
  function apply(stored) {
    S = Object.assign({}, BASE, stored || {});
    // Check this tab (popup) reads SL.S for "off on this site" before the rest runs.
    if (state === 'idle') SL.S = S;
    if (state === 'idle') soon();
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) apply(changes.settings.newValue);
  });
  Promise.resolve()
    .then(() => api.storage.sync.get('settings'))
    .then((r) => apply(r && r.settings), () => apply(null));
})(typeof globalThis !== 'undefined' ? globalThis : self);
