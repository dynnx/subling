/* Subling — spaced repetition for Subling's own cards (docs/CARDS.md).
 * The Anki way, kept small: new → learning steps (1 min, 10 min) → review days that grow by the
 * card's ease; Again sends a review card back to a 10-minute relearning step.
 *
 * srs = { state: 'new'|'learning'|'review'|'relearning', due (ms), ivl (days), ease, step, reps, lapses, last (ms) }
 * SL.srs.next(srs, grade, now) → new srs (grade 1 Again, 2 Hard, 3 Good, 4 Easy)
 * SL.srs.preview(srs, now) → { 1: ms, 2: ms, 3: ms, 4: ms } how long until each answer comes back
 * SL.srs.fmt(ms) → '<1m', '10m', '1d', '3.5mo'
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const MIN = 60e3;
  const DAY = 864e5;
  const LEARN = [1, 10]; // minutes
  const RELEARN = [10];
  const GRAD = 1; // days after the last learning step
  const EASY = 4; // days when a new card is answered Easy
  const START_EASE = 2.5;
  const MIN_EASE = 1.3;
  const MAX_IVL = 36500;

  function fresh() {
    return { state: 'new', due: 0, ivl: 0, ease: START_EASE, step: 0, reps: 0, lapses: 0, last: 0 };
  }

  function clean(s) {
    const f = fresh();
    if (!s || typeof s !== 'object') return f;
    const states = ['new', 'learning', 'review', 'relearning'];
    return {
      state: states.includes(s.state) ? s.state : 'new',
      due: Number.isFinite(+s.due) ? +s.due : 0,
      ivl: Number.isFinite(+s.ivl) && +s.ivl >= 0 ? +s.ivl : 0,
      ease: Number.isFinite(+s.ease) && +s.ease >= MIN_EASE ? +s.ease : START_EASE,
      step: Number.isInteger(+s.step) && +s.step >= 0 ? +s.step : 0,
      reps: Number.isInteger(+s.reps) && +s.reps >= 0 ? +s.reps : 0,
      lapses: Number.isInteger(+s.lapses) && +s.lapses >= 0 ? +s.lapses : 0,
      last: Number.isFinite(+s.last) ? +s.last : 0,
    };
  }

  // A little spread on review days so cards made together don't stay together forever.
  // Deterministic per (due day, interval), so preview and answer agree.
  function fuzz(ivl, seed) {
    if (ivl < 3) return ivl;
    const span = Math.max(1, Math.round(ivl * 0.05));
    const r = ((Math.sin(seed * 12.9898) * 43758.5453) % 1 + 1) % 1;
    return ivl + Math.round((r * 2 - 1) * span);
  }
  const capIvl = (d) => Math.min(MAX_IVL, Math.max(1, Math.round(d)));

  /** A card answered on day `now`: when it is due next. Review days are counted from local midnight
   *  (a card due "in 1 day" is due all of tomorrow, as in Anki). */
  function dayDue(now, days) {
    const d = new Date(now);
    d.setHours(4, 0, 0, 0); // a day starts at 4 am, so late-night study counts for the evening
    if (new Date(now).getHours() < 4) d.setDate(d.getDate() - 1);
    d.setDate(d.getDate() + days);
    return d.getTime();
  }

  function next(prev, grade, now = Date.now()) {
    const s = clean(prev);
    const gr = Math.min(4, Math.max(1, Math.round(+grade) || 1));
    const out = Object.assign({}, s, { reps: s.reps + 1, last: now });
    const seed = Math.floor(now / DAY) + s.reps;

    const graduate = (days) => {
      out.state = 'review';
      out.step = 0;
      out.ivl = capIvl(fuzz(days, seed));
      out.due = dayDue(now, out.ivl);
      return out;
    };
    const stepTo = (steps, i, state) => {
      out.state = state;
      out.step = i;
      out.due = now + steps[i] * MIN;
      return out;
    };

    if (s.state === 'new' || s.state === 'learning') {
      const step = s.state === 'new' ? 0 : Math.min(s.step, LEARN.length - 1);
      if (gr === 1) return stepTo(LEARN, 0, 'learning');
      if (gr === 2) {
        // Hard: repeat this step, a bit longer (halfway to the next one on the first step).
        out.state = 'learning';
        out.step = step;
        const a = LEARN[step];
        const b = LEARN[step + 1] || a * 1.5;
        out.due = now + Math.round(step === 0 ? (a + b) / 2 : a) * MIN;
        return out;
      }
      if (gr === 4) return graduate(EASY);
      // Good: the next step, or graduate after the last one.
      if (s.state === 'new') return stepTo(LEARN, Math.min(1, LEARN.length - 1), 'learning');
      if (step + 1 < LEARN.length) return stepTo(LEARN, step + 1, 'learning');
      return graduate(GRAD);
    }

    if (s.state === 'relearning') {
      if (gr === 1) return stepTo(RELEARN, 0, 'relearning');
      if (gr === 2) return stepTo(RELEARN, Math.min(s.step, RELEARN.length - 1), 'relearning');
      if (gr === 4) return graduate(Math.max(s.ivl, 1) + 1);
      if (s.step + 1 < RELEARN.length) return stepTo(RELEARN, s.step + 1, 'relearning');
      return graduate(Math.max(s.ivl, 1));
    }

    // review
    const late = Math.max(0, (now - s.due) / DAY);
    if (gr === 1) {
      out.lapses = s.lapses + 1;
      out.ease = Math.max(MIN_EASE, s.ease - 0.2);
      out.ivl = Math.max(1, Math.round(s.ivl * 0.5));
      return stepTo(RELEARN, 0, 'relearning');
    }
    let ivl;
    if (gr === 2) {
      out.ease = Math.max(MIN_EASE, s.ease - 0.15);
      ivl = Math.max(s.ivl + 1, s.ivl * 1.2);
    } else if (gr === 3) {
      ivl = Math.max(s.ivl + 1, (s.ivl + late / 2) * s.ease);
    } else {
      out.ease = s.ease + 0.15;
      ivl = Math.max(s.ivl + 2, (s.ivl + late) * s.ease * 1.3);
    }
    return graduate(ivl);
  }

  /** How long each answer puts the card away: minutes while learning, the interval in days after
   *  (as Anki shows it on its buttons). */
  function preview(prev, now = Date.now()) {
    const o = {};
    for (const gr of [1, 2, 3, 4]) {
      const n = next(prev, gr, now);
      o[gr] = n.state === 'review' ? n.ivl * DAY : Math.max(0, n.due - now);
    }
    return o;
  }

  function fmt(ms) {
    const m = ms / MIN;
    if (m < 1) return '<1m';
    if (m < 60) return Math.round(m) + 'm';
    const h = m / 60;
    if (h < 20) return Math.round(h) + 'h';
    const d = ms / DAY;
    if (d < 30) return Math.max(1, Math.round(d)) + 'd';
    if (d < 365) return +(d / 30).toFixed(1) + 'mo';
    return +(d / 365).toFixed(1) + 'y';
  }

  /** The local day a time belongs to (days start at 4 am), YYYY-MM-DD. */
  function studyDay(now = Date.now()) {
    const d = new Date(now);
    if (d.getHours() < 4) d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** End of the current study day (the next 4 am). Review cards due before it are due today. */
  function dayEnd(now = Date.now()) {
    return dayDue(now, 1);
  }

  SL.srs = { fresh, clean, next, preview, fmt, studyDay, dayEnd, LEARN, RELEARN };
})(typeof globalThis !== 'undefined' ? globalThis : this);
