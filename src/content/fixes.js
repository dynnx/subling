/* Subling — words the recognizer gets wrong, corrected once and remembered (settings.madeFixes).
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  SL.Fixes = {
    /** Recognized text with the channel's corrections, then everyone's. */
    apply: (text, lang, key) => text,
    /** Remember `right` for `heard` on this channel ('*': everywhere). */
    add: async (heard, right, lang, key) => {},
    remove: async (heard, lang, key) => {},
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
