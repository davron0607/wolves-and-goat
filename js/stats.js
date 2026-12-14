/*
 * Results of the games finished in one session. No DOM here, so Node can test it.
 *
 * A record is { winner, side, moves }: who won, the side played at this screen
 * (null when both sides were played here), and the number of moves made.
 */
(function (root) {
  'use strict';

  const SIDES = ['goat', 'wolves'];
  const LIMIT = 500;

  const isRecord = (r) => !!r && SIDES.includes(r.winner)
    && (r.side === null || SIDES.includes(r.side))
    && Number.isInteger(r.moves) && r.moves >= 0;

  /** The records in whatever was read from storage. */
  const clean = (list) => (Array.isArray(list) ? list.filter(isRecord).slice(-LIMIT) : []);

  const add = (list, record) => clean(list.concat(record));

  function summarize(list) {
    const count = (test) => list.filter(test).length;
    const moves = list.reduce((sum, r) => sum + r.moves, 0);
    return {
      games: list.length,
      goat: count((r) => r.winner === 'goat'),
      wolves: count((r) => r.winner === 'wolves'),
      won: count((r) => r.side === r.winner),
      lost: count((r) => r.side !== null && r.side !== r.winner),
      average: list.length ? Math.round(moves / list.length) : 0,
    };
  }

  const api = { clean, add, summarize };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Stats = api;
})(this);
