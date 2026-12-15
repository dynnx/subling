/* Subling — a live stream held back a few seconds (settings.madeDelay), so its lines are ready when they are said.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  SL.Delay = {
    supported: () => false,
    on: false,
    start: async (video, seconds) => false,
    stop: () => {},
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
