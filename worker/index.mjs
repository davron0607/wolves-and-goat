/*
 * Totals of the games played by everyone, at /api/stats.
 *
 *   GET   the totals
 *   POST  one finished game, as its list of moves
 *
 * The moves are replayed with the game's own rules, so only a complete, legal
 * game is counted and the winner is never taken on trust.
 */
import M from '../js/match.js';
import R from '../js/rules.js';

const SIDES = ['goat', 'wolves'];
const MODES = ['ai', 'two', 'online'];
const LEVELS = ['easy', 'medium', 'hard'];
const MAX_BYTES = 8000;

const reply = (status, body, headers = {}) => new Response(
  body === null ? null : JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json', ...headers } });

/** The row to store for a reported game, or null if it does not hold up. */
export function check(game) {
  if (!game || typeof game !== 'object') return null;
  const { id, mode, level, first, actions } = game;
  if (typeof id !== 'string' || !/^[a-z0-9]{10,20}$/.test(id)) return null;
  if (!MODES.includes(mode) || !SIDES.includes(first)) return null;
  if (mode === 'ai' && !LEVELS.includes(level)) return null;
  if (!Array.isArray(actions) || actions.length > 200) return null;
  const history = M.replay(first, actions);
  const end = history && R.outcome(history[history.length - 1].state);
  if (!end) return null;
  return {
    id, mode, level: mode === 'ai' ? level : '', first,
    winner: end.winner, moves: history.filter((entry) => entry.move).length,
  };
}

async function totals(db) {
  const { results } = await db.prepare('SELECT mode, level, winner, games FROM totals').all();
  return reply(200, { totals: results }, { 'cache-control': 'no-store' });
}

async function record(request, db) {
  // Turns away other web pages. It cannot stop someone forging requests by hand.
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403, null);
  const text = await request.text();
  if (text.length > MAX_BYTES) return reply(413, null);
  let row;
  try { row = check(JSON.parse(text)); } catch (e) { row = null; }
  if (!row) return reply(400, null);
  await db.prepare('INSERT OR IGNORE INTO games VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(row.id, Date.now(), row.mode, row.level, row.first, row.winner, row.moves)
    .run();
  return reply(204, null);
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/stats') return reply(404, null);
    if (request.method === 'GET') return totals(env.DB);
    if (request.method === 'POST') return record(request, env.DB);
    return reply(405, null, { allow: 'GET, POST' });
  },
};
