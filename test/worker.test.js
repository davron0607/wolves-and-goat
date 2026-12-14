const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const M = require('../js/match.js');
const R = require('../js/rules.js');

const load = () => import('../worker/index.mjs');

/** Cloudflare's D1 interface over an in-memory SQLite with the real schema. */
function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind: (...next) => { values = next; return statement; },
        run: async () => sqlite.prepare(sql).run(...values),
        all: async () => ({ results: sqlite.prepare(sql).all(...values).map((r) => ({ ...r })) }),
      };
      return statement;
    },
  };
}

/** A whole game, always taking the first legal move. */
function finishedGame() {
  const history = M.start('goat');
  const actions = [{ from: null, to: 0 }];
  history.push(M.step(history, actions[0]));
  while (!R.outcome(history[history.length - 1].state)) {
    const move = R.legalMoves(history[history.length - 1].state)[0];
    actions.push(move);
    history.push(M.step(history, move));
  }
  return { actions, winner: R.outcome(history[history.length - 1].state).winner };
}

const URL_ = 'https://wolvesandgoat.uz/api/stats';
const post = (body, origin = 'https://wolvesandgoat.uz') => new Request(URL_,
  { method: 'POST', headers: { origin }, body: JSON.stringify(body) });

test('counts a finished game once, whatever the sender says about the winner', async () => {
  const { default: worker } = await load();
  const env = { DB: database() };
  const { actions, winner } = finishedGame();
  const game = { id: 'abcdefghij', mode: 'ai', level: 'easy', first: 'goat', actions };
  for (let i = 0; i < 2; i++) {
    assert.strictEqual((await worker.fetch(post({ ...game, winner: 'nobody' }), env)).status, 204);
  }
  await worker.fetch(post({ ...game, id: 'abcdefghik' }), env);
  const { totals } = await (await worker.fetch(new Request(URL_), env)).json();
  assert.deepStrictEqual(totals, [{ mode: 'ai', level: 'easy', winner, games: 2 }]);
});

test('refuses unfinished, illegal and foreign reports', async () => {
  const { default: worker, check } = await load();
  const env = { DB: database() };
  const { actions } = finishedGame();
  const game = { id: 'abcdefghij', mode: 'two', first: 'goat', actions };
  assert.ok(check(game));
  assert.strictEqual(check({ ...game, actions: actions.slice(0, -1) }), null);
  assert.strictEqual(check({ ...game, actions: [...actions, actions[1]] }), null);
  assert.strictEqual(check({ ...game, mode: 'ai' }), null); // needs a strength
  assert.strictEqual(check({ ...game, id: 'x' }), null);
  assert.strictEqual((await worker.fetch(post(game, 'https://example.com'), env)).status, 403);
  assert.strictEqual((await worker.fetch(post('junk'), env)).status, 400);
});
