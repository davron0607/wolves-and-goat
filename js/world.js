/*
 * The totals of everyone's games, kept by the Worker in worker/.
 * A failure here never gets in the way of playing.
 */
(function (root) {
  'use strict';

  const URL_PATH = '/api/stats';

  async function load() {
    const response = await fetch(URL_PATH);
    if (!response.ok) throw new Error('No totals: ' + response.status);
    return (await response.json()).totals;
  }

  /** Sends one finished game: { id, mode, level, first, actions }. */
  async function report(game) {
    const response = await fetch(URL_PATH, {
      method: 'POST', body: JSON.stringify(game), keepalive: true,
      headers: { 'content-type': 'application/json' },
    });
    if (!response.ok) throw new Error('Game not counted: ' + response.status);
  }

  /** Rows of the table from the Worker's totals, the last one adding them all up. */
  function rows(totals) {
    const list = ['easy', 'medium', 'hard', 'two', 'online', 'all']
      .map((key) => ({ key, games: 0, goat: 0, wolves: 0 }));
    for (const { mode, level, winner, games } of totals) {
      const own = list.find((row) => row.key === (mode === 'ai' ? level : mode));
      for (const row of [own, list[list.length - 1]]) {
        if (!row || (winner !== 'goat' && winner !== 'wolves')) continue;
        row.games += games;
        row[winner] += games;
      }
    }
    return list;
  }

  const api = { load, report, rows };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.World = api;
})(this);
