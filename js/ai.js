/*
 * Computer opponent.
 *
 * easy   - mostly random moves
 * medium - looks a few moves ahead
 * hard   - solves the position exactly. The wolves only move forward, so no
 *          position can repeat and every line ends in a win for one side.
 */
(function (root) {
  'use strict';

  const R = typeof module !== 'undefined' && module.exports ? require('./rules.js') : root.Rules;

  const WIN = 100;

  // choose[n][k] = binomial coefficient, used to number the wolf placements.
  const choose = [];
  for (let n = 0; n <= 32; n++) {
    choose.push([1, 0, 0, 0, 0]);
    for (let k = 1; k <= 4; k++) {
      choose[n][k] = n === 0 ? 0 : choose[n - 1][k - 1] + choose[n - 1][k];
    }
  }
  const PACKS = choose[32][4];

  function keyOf(state) {
    const w = state.wolves;
    const pack = choose[w[0]][1] + choose[w[1]][2] + choose[w[2]][3] + choose[w[3]][4];
    return ((state.goat * PACKS + pack) << 1) | (state.turn === 'goat' ? 0 : 1);
  }

  let memo = null; // 0 = not solved yet

  /**
   * Exact value from the goat's side: positive means the goat wins, negative
   * means the wolves win. The closer to +-100, the sooner the game ends.
   */
  function solve(state) {
    if (!memo) memo = new Int8Array(32 * PACKS * 2);
    const key = keyOf(state);
    if (memo[key] !== 0) return memo[key];

    const end = R.outcome(state);
    let value;
    if (end) {
      value = end.winner === 'goat' ? WIN : -WIN;
    } else {
      const goatToMove = state.turn === 'goat';
      let best = goatToMove ? -Infinity : Infinity;
      for (const move of R.legalMoves(state)) {
        const v = solve(R.applyMove(state, move));
        best = goatToMove ? Math.max(best, v) : Math.min(best, v);
      }
      value = best > 0 ? best - 1 : best + 1; // one ply further from the end
    }
    memo[key] = value;
    return value;
  }

  /** Rough score from the goat's side, for the medium level. */
  function evaluate(state) {
    const rank = R.rankOf(state.goat);
    const ranks = state.wolves.map(R.rankOf);
    const spread = Math.max(...ranks) - Math.min(...ranks); // a ragged pack leaks
    const wolvesBehind = ranks.filter((r) => r <= rank).length;
    const room = R.legalMoves({ goat: state.goat, wolves: state.wolves, turn: 'goat' }).length;
    return rank * 2 + room * 3 + spread * 2 + wolvesBehind * 5;
  }

  function search(state, depth, alpha, beta) {
    const end = R.outcome(state);
    if (end) return end.winner === 'goat' ? 1000 + depth : -1000 - depth;
    if (depth === 0) return evaluate(state);

    const goatToMove = state.turn === 'goat';
    let best = goatToMove ? -Infinity : Infinity;
    for (const move of R.legalMoves(state)) {
      const v = search(R.applyMove(state, move), depth - 1, alpha, beta);
      if (goatToMove) {
        best = Math.max(best, v);
        alpha = Math.max(alpha, v);
      } else {
        best = Math.min(best, v);
        beta = Math.min(beta, v);
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  const pick = (list, random) => list[Math.floor(random() * list.length)];

  /** Picks a random one among the options with the best score for `side`. */
  function bestOf(options, score, side, random) {
    const sign = side === 'goat' ? 1 : -1;
    let top = -Infinity;
    let tied = [];
    for (const option of options) {
      const s = sign * score(option);
      if (s > top) {
        top = s;
        tied = [option];
      } else if (s === top) {
        tied.push(option);
      }
    }
    return pick(tied, random);
  }

  function chooseAmong(options, toState, side, level, random) {
    if (level === 'hard') {
      return bestOf(options, (o) => solve(toState(o)), side, random);
    }
    if (level === 'medium') {
      return bestOf(options, (o) => search(toState(o), 5, -Infinity, Infinity), side, random);
    }
    // easy: take a win in one most of the time, otherwise wander
    const winning = options.find((o) => {
      const end = R.outcome(toState(o));
      return end && end.winner === side;
    });
    if (winning !== undefined && random() < 0.8) return winning;
    return pick(options, random);
  }

  function chooseStart(state, level, random = Math.random) {
    return chooseAmong(R.GOAT_STARTS, (sq) => R.placeGoat(state, sq), 'goat', level, random);
  }

  function chooseMove(state, level, random = Math.random) {
    return chooseAmong(
      R.legalMoves(state), (m) => R.applyMove(state, m), state.turn, level, random);
  }

  const api = { solve, chooseStart, chooseMove };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AI = api;
})(this);
