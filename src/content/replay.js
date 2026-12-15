/* Subling — the last minute of a live stream's sound, kept in memory, to hear a line again.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  SL.Replay = {
    /** 16 kHz mono blocks as the tap hears them (made.js): start in video time, Int16Array, speed. */
    feed: (videoTime, pcm, rate) => {},
    has: (start, end) => false,
    /** Play a stretch over the (lowered) stream. */
    play: async (start, end) => false,
    /** A WAV data: URL of a stretch, for a card; null when it is gone. */
    clip: (start, end) => null,
    clear: () => {},
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
