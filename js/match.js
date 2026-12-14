/*
 * A game as a list of actions, shared by local and online play.
 * An action is { from, to }; placing the goat has from === null.
 * A history entry is { state, move }, where move is what led to the state.
 */
(function (root) {
  'use strict';

  const R = typeof module !== 'undefined' && module.exports ? require('./rules.js') : root.Rules;

  /** Whose hand is needed next. The goat's player places the goat. */
  const actor = (state) => (state.goat === null ? 'goat' : state.turn);

  const start = (first) => [{ state: R.newGame(first), move: null }];

  /** The entry an action leads to, or null if the action is not legal. */
  function step(history, action) {
    const { state } = history[history.length - 1];
    if (!action || R.outcome(state)) return null;
    if (state.goat === null) {
      if (action.from !== null || !R.GOAT_STARTS.includes(action.to)) return null;
      return { state: R.placeGoat(state, action.to), move: null };
    }
    const move = R.legalMoves(state).find((m) => m.from === action.from && m.to === action.to);
    return move ? { state: R.applyMove(state, move), move } : null;
  }

  /** History for a list of actions, or null if any of them is illegal. */
  function replay(first, actions) {
    const history = start(first);
    for (const action of actions) {
      const entry = step(history, action);
      if (!entry) return null;
      history.push(entry);
    }
    return history;
  }

  const api = { actor, start, step, replay };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Match = api;
})(this);
