const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/stats.js');

test('counts wins by piece and by the person at this screen', () => {
  let list = [];
  list = S.add(list, { winner: 'goat', side: 'goat', moves: 10 });
  list = S.add(list, { winner: 'wolves', side: 'goat', moves: 20 });
  list = S.add(list, { winner: 'wolves', side: 'wolves', moves: 21 });
  list = S.add(list, { winner: 'goat', side: null, moves: 9 });
  assert.deepStrictEqual(S.summarize(list),
    { games: 4, goat: 2, wolves: 2, won: 2, lost: 1, average: 15 });
});

test('an empty session is all zeros', () => {
  assert.deepStrictEqual(S.summarize([]),
    { games: 0, goat: 0, wolves: 0, won: 0, lost: 0, average: 0 });
});

test('drops anything in storage that is not a result', () => {
  const good = { winner: 'goat', side: null, moves: 3 };
  assert.deepStrictEqual(S.clean('junk'), []);
  assert.deepStrictEqual(S.clean([null, { winner: 'cat' }, good, { ...good, moves: -1 }]), [good]);
});

test('lays out everyone\'s totals by mode with a sum', () => {
  const rows = require('../js/world.js').rows([
    { mode: 'ai', level: 'easy', winner: 'goat', games: 3 },
    { mode: 'ai', level: 'easy', winner: 'wolves', games: 2 },
    { mode: 'online', level: '', winner: 'wolves', games: 4 },
  ]);
  assert.deepStrictEqual(rows.find((r) => r.key === 'easy'), { key: 'easy', games: 5, goat: 3, wolves: 2 });
  assert.deepStrictEqual(rows.find((r) => r.key === 'two'), { key: 'two', games: 0, goat: 0, wolves: 0 });
  assert.deepStrictEqual(rows.at(-1), { key: 'all', games: 9, goat: 3, wolves: 6 });
});
