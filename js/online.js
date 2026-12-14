/*
 * Online play between two browsers, over PeerJS (WebRTC).
 *
 * The host (who made the invite link) owns the game. The guest asks to make a
 * move; the host checks it and sends the whole game back. Because every message
 * carries the full game, a player who reconnects is up to date at once.
 *
 * status: connecting | waiting | connected | lost | notfound | full
 */
(function (root) {
  'use strict';

  const M = typeof module !== 'undefined' && module.exports ? require('./match.js') : root.Match;
  const R = typeof module !== 'undefined' && module.exports ? require('./rules.js') : root.Rules;

  const PREFIX = 'wolves-goat-';
  const SIDES = ['goat', 'wolves'];
  const other = (side) => (side === 'goat' ? 'wolves' : 'goat');

  const PING_MS = 3000;
  const RETRY_MS = 3000;
  const HOST_SILENT_MS = 15000;  // guest gives up on a connection
  const GUEST_SILENT_MS = 90000; // generous: background tabs run timers rarely

  /** Unguessable room code without look-alike characters. */
  function makeCode() {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  }

  /**
   * options: Peer (constructor), role ('host' | 'guest'), code, onChange,
   * token (guest: identifies this player across reconnects),
   * side, first, actions (host: the game to start or resume),
   * clock and visible (replaceable in tests).
   */
  function open(options) {
    const { Peer, role, code, onChange, token } = options;
    const clock = options.clock || {
      now: () => Date.now(),
      later: (fn, ms) => setTimeout(fn, ms),
      every: (fn, ms) => setInterval(fn, ms),
      cancel: (id) => { clearTimeout(id); clearInterval(id); },
    };
    const visible = options.visible || (() => true);
    const isHost = role === 'host';

    let hostSide = options.side || 'goat';
    let first = options.first || 'goat';
    let actions = (options.actions || []).slice();
    if (!M.replay(first, actions)) actions = [];

    let status = 'connecting';
    let peer = null;
    let link = null;       // the connection to the opponent
    let lastSeen = 0;
    let guestToken = null; // host: who holds the other seat
    let met = false;       // whether the two have ever been connected
    let synced = false;    // guest: whether the host's game has arrived
    let retryTimer = null;
    let closed = false;

    const view = () => ({
      role,
      code,
      status,
      side: isHost ? hostSide : synced ? other(hostSide) : null,
      first,
      actions: actions.slice(),
    });
    const changed = () => { if (!closed) onChange(view()); };
    const setStatus = (next) => {
      if (status !== next) {
        status = next;
        changed();
      }
    };

    function send(message, conn = link) {
      try {
        if (conn && conn.open) conn.send(message);
      } catch (e) { /* the close event or the silence timeout will follow */ }
    }
    const sync = () => send({ t: 'sync', hostSide, first, actions });
    const over = () => !!R.outcome(M.replay(first, actions).pop().state);

    /** Host only: applies an action if it is legal and it is that side's turn. */
    function accept(action, side) {
      const history = M.replay(first, actions);
      if (M.actor(history[history.length - 1].state) !== side || !M.step(history, action)) {
        return false;
      }
      actions.push({ from: action.from, to: action.to });
      return true;
    }

    function restartAsHost(next = {}) {
      if (SIDES.includes(next.side)) hostSide = next.side;
      if (SIDES.includes(next.first)) first = next.first;
      actions = [];
      sync();
      changed();
    }

    /* ---- host ---- */

    function host() {
      const p = new Peer(PREFIX + code);
      peer = p;
      p.on('open', () => {
        if (p === peer && !link) setStatus(met ? 'lost' : 'waiting');
      });
      p.on('connection', (conn) => {
        conn.on('data', (message) => fromGuest(conn, message));
        conn.on('close', () => { if (conn === link) dropGuest(); });
      });
      // Losing the matchmaking server does not break a running connection.
      p.on('disconnected', () => {
        clock.later(() => { if (!closed && p === peer && !p.destroyed) p.reconnect(); }, RETRY_MS);
      });
      p.on('error', () => {
        // e.g. our id is still held for a moment after a page reload
        if (p !== peer || link || !(p.destroyed || !p.open)) return;
        p.destroy();
        clock.cancel(retryTimer);
        retryTimer = clock.later(() => { if (!closed) host(); }, RETRY_MS);
      });
    }

    function dropGuest() {
      const gone = link;
      link = null;
      if (gone) gone.close();
      setStatus('lost');
    }

    function fromGuest(conn, message) {
      if (closed || !message) return;
      if (message.t === 'hello') {
        const taken = link && link !== conn && message.token !== guestToken
          && clock.now() - lastSeen < GUEST_SILENT_MS;
        if (taken) {
          send({ t: 'full' }, conn);
          clock.later(() => conn.close(), 500);
          return;
        }
        const old = link;
        link = conn;
        if (old && old !== conn) old.close();
        guestToken = message.token;
        lastSeen = clock.now();
        met = true;
        sync();
        setStatus('connected');
        return;
      }
      if (conn !== link) return;
      lastSeen = clock.now();
      if (message.t === 'ping') send({ t: 'pong' });
      else if (message.t === 'bye') dropGuest();
      else if (message.t === 'restart') { if (over()) restartAsHost(); }
      else if (message.t === 'play') {
        const ok = message.ply === actions.length && accept(message.action, other(hostSide));
        sync(); // also corrects a guest that fell out of step
        if (ok) changed();
      }
    }

    /* ---- guest ---- */

    function join() {
      const p = new Peer();
      peer = p;
      let conn = null;
      p.on('open', () => {
        if (p !== peer || conn) return;
        conn = p.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        link = conn;
        conn.on('open', () => {
          if (conn !== link) return;
          lastSeen = clock.now();
          send({ t: 'hello', token });
        });
        conn.on('data', (message) => { if (conn === link) fromHost(message); });
        conn.on('close', () => { if (conn === link) retry(); });
      });
      p.on('error', (error) => {
        if (p !== peer) return;
        retry(error && error.type === 'peer-unavailable' && !met ? 'notfound' : undefined);
      });
      // Give up on an attempt that never gets an answer.
      clock.later(() => { if (p === peer && status !== 'connected') retry(); }, HOST_SILENT_MS);
    }

    function retry(reason) {
      if (closed || status === 'full' || retryTimer) return;
      link = null;
      if (peer) peer.destroy();
      peer = null;
      retryTimer = clock.later(() => {
        retryTimer = null;
        if (!closed) join();
      }, RETRY_MS);
      setStatus(reason || (met ? 'lost' : status));
    }

    function fromHost(message) {
      if (closed || !message) return;
      lastSeen = clock.now();
      if (message.t === 'full') {
        setStatus('full');
        link = null;
        peer.destroy();
      } else if (message.t === 'bye') {
        retry();
      } else if (message.t === 'sync') {
        const valid = SIDES.includes(message.hostSide) && SIDES.includes(message.first)
          && Array.isArray(message.actions) && message.actions.length < 200
          && M.replay(message.first, message.actions);
        if (!valid) return;
        hostSide = message.hostSide;
        first = message.first;
        actions = message.actions;
        synced = true;
        met = true;
        status = 'connected';
        changed();
      }
    }

    /* ---- both ---- */

    const heartbeat = clock.every(() => {
      if (!link || status !== 'connected') return;
      if (isHost) {
        if (clock.now() - lastSeen > GUEST_SILENT_MS) dropGuest();
      } else if (visible() && clock.now() - lastSeen > HOST_SILENT_MS) {
        retry();
      } else {
        send({ t: 'ping' });
      }
    }, PING_MS);

    function play(action) {
      if (status !== 'connected') return;
      if (isHost) {
        if (accept(action, hostSide)) {
          sync();
          changed();
        }
      } else {
        send({ t: 'play', ply: actions.length, action });
      }
    }

    function restart(next) {
      if (isHost) restartAsHost(next);
      else send({ t: 'restart' });
    }

    /** Tells the opponent we are going, e.g. when the page is closed. */
    const goodbye = () => send({ t: 'bye' });

    function leave() {
      goodbye();
      closed = true;
      clock.cancel(heartbeat);
      clock.cancel(retryTimer);
      const p = peer;
      clock.later(() => { if (p) p.destroy(); }, 200); // let the goodbye go out
    }

    if (isHost) host();
    else join();

    return { view, play, restart, goodbye, leave };
  }

  const api = { open, makeCode };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Online = api;
})(this);
