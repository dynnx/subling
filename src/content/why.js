/* Subling — "Why no subtitles?": what the tab check found, said plainly, with the fix to press.
   The check itself runs in the background (bg/background.js, 'tab.check'): it reads Subling's own
   state in every frame of the tab, as the menu's "Check this tab" does. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const name = (c) => (SL.langName && SL.langName(c)) || c || '';
  const same = (a, b) => (SL.sameLang ? SL.sameLang(a, b) : String(a || '').split('-')[0] === String(b || '').split('-')[0]);

  /**
   * here: this frame's player { tracks: [{ lang, lines }], primary: { lang, lines } | null, target,
   * native, subsOn, canMake, errors }. frames: the tab check's answer (may be empty: Safari and the
   * apps can't run it). ver: this copy's version. Returns { title, steps: [{ text, fix? }] } where a
   * fix is { act, label, code? } for the button that does it.
   */
  function why(here, frames, ver) {
    const T = name(here.target);
    const old = (frames || []).find((f) => f && f.loaded && f.version && ver && f.version !== ver);
    if (old) return { title: 'An older copy of Subling is still running on this page.', steps: [{ text: 'Reload the page to use the new one.', fix: { act: 'reload', label: 'Reload the page' } }] };
    const copies = Math.max(0, ...(frames || []).map((f) => (f && f.overlays) || 0));
    if (copies > 1) return { title: 'Subling is on this page twice.', steps: [{ text: 'Reload the page to start clean.', fix: { act: 'reload', label: 'Reload the page' } }] };
    if (here.subsOn === false) return { title: 'Subtitles are turned off.', steps: [{ text: 'Subling found them; they are only hidden.', fix: { act: 'subs-on', label: 'Show subtitles' } }] };
    const tracks = (here.tracks || []).filter((t) => t && t.lines > 0);
    const steps = [];
    const make = here.canMake ? { text: `Or let Subling write ${T} subtitles from the sound.`, fix: { act: 'made-start', label: 'Make subtitles' } } : null;
    const file = { text: 'Or bring your own subtitle file (.srt or .vtt).', fix: { act: 'load', label: 'Import a file' } };
    let title;
    if (!tracks.length) {
      title = 'This video has no subtitles Subling can read yet.';
      steps.push({ text: 'Turn on the site’s own subtitles (CC) once. Subling reads them from then on.' });
      if (make) steps.push(make);
      steps.push(file);
    } else {
      const p = here.primary;
      const other = (p && !same(p.lang, here.target) ? p : null) || (!p ? tracks.find((t) => !same(t.lang, here.native)) || tracks[0] : null);
      if (!other) return { title: `${T} subtitles are working.`, steps: [] };
      const O = name(other.lang);
      title = p ? `These subtitles are in ${O}, not ${T}.` : `This video has ${O} subtitles, none in ${T}.`;
      steps.push({ text: `Pick ${T} in the site’s subtitle (CC) menu, if it has them.` });
      if (!same(other.lang, here.native)) steps.push({ text: `Or learn ${O} with this video.`, fix: { act: 'learn', label: `Learn ${O}`, code: other.lang } });
      if (make) steps.push(make);
      else steps.push(file);
    }
    const err = (here.errors || []).concat(...(frames || []).map((f) => (f && f.errors) || []))[0];
    if (err && err.msg) steps.push({ text: `Something went wrong on this page (${String(err.msg).slice(0, 90)}). Reloading it often helps.`, fix: { act: 'reload', label: 'Reload' } });
    return { title, steps };
  }

  SL.why = why;
})(typeof globalThis !== 'undefined' ? globalThis : self);
