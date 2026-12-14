// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/rules.js');
const AI = require('../js/ai.js');

const sq = (name) => R.squareAt('abcdefgh'.indexOf(name[0]), Number(name[1]) - 1);
const state = (goat, wolves, turn) =>
  ({ goat: sq(goat), wolves: wolves.map(sq).sort((a, b) => a - b), turn });
const targets = (s) => R.legalMoves(s).map((m) => R.nameOf(m.to)).sort();

// Deterministic pseudo-random numbers so that failures can be replayed.
function seeded(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function playOut(goatLevel, wolfLevel, random, first) {
  let s = R.newGame(first);
  s = R.placeGoat(s, AI.chooseStart(s, goatLevel, random));
  for (let ply = 0; ply < 80; ply++) {
    const end = R.outcome(s);
    if (end) return end;
    const move = AI.chooseMove(s, s.turn === 'goat' ? goatLevel : wolfLevel, random);
    s = R.applyMove(s, move);
  }
  throw new Error('game did not end');
}

test('setup: wolves on row 8, four starting squares on row 1', () => {
  assert.deepStrictEqual(R.newGame().wolves.map(R.nameOf), ['b8', 'd8', 'f8', 'h8']);
  assert.deepStrictEqual(R.GOAT_STARTS.map(R.nameOf), ['a1', 'c1', 'e1', 'g1']);
  assert.throws(() => R.placeGoat(R.newGame(), sq('b2')));
});

test('either side can be given the first move', () => {
  assert.strictEqual(R.placeGoat(R.newGame(), sq('a1')).turn, 'goat');
  const s = R.placeGoat(R.newGame('wolves'), sq('a1'));
  assert.strictEqual(s.turn, 'wolves');
  assert.strictEqual(R.applyMove(s, R.legalMoves(s)[0]).turn, 'goat');
});

test('goat moves diagonally both ways', () => {
  assert.deepStrictEqual(targets(state('d4', ['b8', 'd8', 'f8', 'h8'], 'goat')),
    ['c3', 'c5', 'e3', 'e5']);
});

test('wolves move forward only and cannot enter occupied squares', () => {
  const s = state('c5', ['b6', 'd8', 'f8', 'h8'], 'wolves');
  assert.deepStrictEqual(targets(s), ['a5', 'c7', 'e7', 'e7', 'g7', 'g7']);
});

test('trapped goat loses', () => {
  const s = state('a1', ['b2', 'd8', 'f8', 'h8'], 'goat');
  assert.deepStrictEqual(R.outcome(s), { winner: 'wolves', reason: 'trapped' });
});

test('goat wins on the far row and when level with the rearmost wolf', () => {
  assert.strictEqual(R.outcome(state('a7', ['b8', 'd8', 'f8', 'h8'], 'goat')), null);
  assert.strictEqual(R.outcome(state('c7', ['b6', 'd6', 'f6', 'h6'], 'wolves')).reason, 'broke');
  assert.strictEqual(R.outcome(state('a5', ['b4', 'd4', 'f4', 'h6'], 'goat')), null);
  assert.strictEqual(R.outcome(state('a5', ['b4', 'd4', 'f4', 'h4'], 'goat')).reason, 'broke');
  assert.strictEqual(R.outcome(state('c7', ['b8', 'e7', 'f4', 'h4'], 'goat')), null);
});

test('the wolves win with perfect play from every starting square', () => {
  for (const start of R.GOAT_STARTS) {
    for (const first of ['goat', 'wolves']) {
      assert.ok(AI.solve(R.placeGoat(R.newGame(first), start)) < 0, `${R.nameOf(start)}, ${first} first`);
    }
  }
});

test('perfect wolves beat every goat level', () => {
  const random = seeded(1);
  for (const level of ['easy', 'medium', 'hard']) {
    for (let game = 0; game < 10; game++) {
      const first = game % 2 ? 'wolves' : 'goat';
      assert.strictEqual(playOut(level, 'hard', random, first).winner, 'wolves', level);
    }
  }
});

test('a perfect goat punishes weak wolves', () => {
  const random = seeded(2);
  let goatWins = 0;
  for (let game = 0; game < 20; game++) {
    if (playOut('hard', 'easy', random).winner === 'goat') goatWins++;
  }
  assert.ok(goatWins >= 18, `goat won ${goatWins}/20`);
});
