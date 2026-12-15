/* Subling — what is being watched: the stream's channel, game, title, language and the words its viewers use.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  /** The stream on this page, or null. { site, channel, name, game, title, lang, vod, live } */
  SL.Stream = {
    info: () => null,
    /** Words the recognizer should expect: names, the game's words, what chat keeps writing. At most 100. */
    hints: () => [],
    /** The key its corrections are kept under: 'twitch:<channel>', or '*'. */
    key: () => '*',
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
