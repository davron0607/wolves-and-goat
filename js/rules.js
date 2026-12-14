/*
 * Rules of "Wolves and the Goat". No DOM here, so Node can test it.
 *
 * Only the 32 dark squares are used. A square is an index 0..31:
 * index = rank * 4 + floor(file / 2), where rank 0 is row 1 and file 0 is "a".
 * The goat starts on rank 0, the wolves on rank 7 and walk towards rank 0.
 */
(function (root) {
  'use strict';

  const WOLF_START = [28, 29, 30, 31];
  const GOAT_STARTS = [0, 1, 2, 3];

  const rankOf = (sq) => sq >> 2;
  const fileOf = (sq) => (sq % 4) * 2 + (rankOf(sq) % 2);
  const nameOf = (sq) => 'abcdefgh'[fileOf(sq)] + (rankOf(sq) + 1);

  function squareAt(file, rank) {
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return -1;
    if ((file + rank) % 2 !== 0) return -1;
    return rank * 4 + (file >> 1);
  }

  // Diagonal neighbours of every square, split by direction.
  const UP = [];
  const DOWN = [];
  for (let sq = 0; sq < 32; sq++) {
    const step = (dr) =>
      [-1, 1].map((df) => squareAt(fileOf(sq) + df, rankOf(sq) + dr)).filter((s) => s >= 0);
    UP.push(step(1));
    DOWN.push(step(-1));
  }
  const ANY = UP.map((up, sq) => up.concat(DOWN[sq]));

  /* A state is { goat: square | null, wolves: [4 squares, ascending], turn: 'goat' | 'wolves' }.
   * goat === null means the goat's player has not picked a starting square yet.
   * Until then `first` remembers who moves once the goat is on the board. */
  function newGame(first = 'goat') {
    return { goat: null, wolves: WOLF_START.slice(), turn: 'goat', first };
  }

  function placeGoat(state, sq) {
    if (state.goat !== null || !GOAT_STARTS.includes(sq)) {
      throw new Error('Illegal goat placement: ' + sq);
    }
    return { goat: sq, wolves: state.wolves.slice(), turn: state.first };
  }

  const isFree = (state, sq) => sq !== state.goat && !state.wolves.includes(sq);

  /** Legal moves for the side to move, as { from, to }. */
  function legalMoves(state) {
    if (state.goat === null) return [];
    const moves = [];
    if (state.turn === 'goat') {
      for (const to of ANY[state.goat]) {
        if (isFree(state, to)) moves.push({ from: state.goat, to });
      }
    } else {
      for (const from of state.wolves) {
        for (const to of DOWN[from]) {
          if (isFree(state, to)) moves.push({ from, to });
        }
      }
    }
    return moves;
  }

  function applyMove(state, move) {
    if (state.turn === 'goat') {
      return { goat: move.to, wolves: state.wolves.slice(), turn: 'wolves' };
    }
    const wolves = state.wolves.map((w) => (w === move.from ? move.to : w)).sort((a, b) => a - b);
    return { goat: state.goat, wolves, turn: 'goat' };
  }

  /** Rank of the rearmost wolf. Once the goat is level with it, no wolf can catch the goat. */
  const packLine = (state) => Math.max(...state.wolves.map(rankOf));

  /** null while the game is running, otherwise { winner, reason }. */
  function outcome(state) {
    if (state.goat === null) return null;
    if (rankOf(state.goat) === 7) return { winner: 'goat', reason: 'edge' };
    if (rankOf(state.goat) >= packLine(state)) return { winner: 'goat', reason: 'broke' };
    if (legalMoves(state).length === 0) {
      return state.turn === 'goat'
        ? { winner: 'wolves', reason: 'trapped' }
        : { winner: 'goat', reason: 'stuck' };
    }
    return null;
  }

  const api = {
    WOLF_START, GOAT_STARTS, rankOf, fileOf, nameOf, squareAt,
    newGame, placeGoat, legalMoves, applyMove, packLine, outcome,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(this);
