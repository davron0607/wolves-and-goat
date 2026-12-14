// Online play with a stand-in for PeerJS and a hand-cranked clock.
const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/rules.js');
const Online = require('../js/online.js');

function world() {
  let now = 0;
  let timers = [];
  let nextId = 1;
  const queue = [];
  const peers = new Map();
  const add = (fn, ms, every) => {
    timers.push({ id: nextId, fn, at: now + ms, every });
    return nextId++;
  };
  const clock = {
    now: () => now,
    later: (fn, ms) => add(fn, ms),
    every: (fn, ms) => add(fn, ms, ms),
    cancel: (id) => { timers = timers.filter((t) => t.id !== id); },
  };
  const flush = () => { while (queue.length) queue.shift()(); };

  function emitter() {
    const handlers = {};
    return {
      on(name, fn) { handlers[name] = fn; },
      emit(name, value) { if (handlers[name]) handlers[name](value); },
    };
  }
  function pair() {
    const ends = [emitter(), emitter()];
    ends.forEach((end, i) => {
      const far = ends[1 - i];
      end.open = false;
      end.send = (message) => {
        const copy = JSON.parse(JSON.stringify(message));
        queue.push(() => { if (far.open) far.emit('data', copy); });
      };
      end.close = () => {
        if (!end.open && !far.open) return;
        end.open = far.open = false;
        queue.push(() => { end.emit('close'); far.emit('close'); });
      };
    });
    return ends;
  }

  function Peer(id) {
    const peer = Object.assign(this, emitter());
    peer.id = id || 'anon' + nextId++;
    peer.open = false;
    peer.destroyed = false;
    peer.conns = [];
    queue.push(() => {
      if (peer.destroyed) return;
      if (peers.has(peer.id)) {
        peer.destroyed = true;
        peer.emit('error', { type: 'unavailable-id' });
        return;
      }
      peers.set(peer.id, peer);
      peer.open = true;
      peer.emit('open');
    });
    peer.connect = (target) => {
      const [mine, theirs] = pair();
      peer.conns.push(mine);
      queue.push(() => {
        const host = peers.get(target);
        if (!host) return peer.emit('error', { type: 'peer-unavailable' });
        host.conns.push(theirs);
        mine.open = theirs.open = true;
        host.emit('connection', theirs);
        mine.emit('open');
      });
      return mine;
    };
    peer.destroy = () => {
      if (peer.destroyed) return;
      peer.destroyed = true;
      peer.open = false;
      if (peers.get(peer.id) === peer) peers.delete(peer.id);
      peer.conns.forEach((c) => c.close());
    };
  }

  function pass(ms) {
    const end = now + ms;
    flush();
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      now = t.at;
      if (t.every) t.at += t.every;
      else timers.shift();
      t.fn();
      flush();
    }
    now = end;
  }

  const open = (options) => {
    const session = Online.open({ Peer, clock, code: 'room123', onChange() {}, ...options });
    pass(10);
    return session;
  };
  return { open, pass };
}

const sq = (name) => R.squareAt('abcdefgh'.indexOf(name[0]), Number(name[1]) - 1);
const move = (from, to) => ({ from: from && sq(from), to: sq(to) });
const place = (to) => ({ from: null, to: sq(to) });

test('guest gets the other side and both see every move', () => {
  const w = world();
  const host = w.open({ role: 'host', side: 'wolves', first: 'wolves' });
  assert.strictEqual(host.view().status, 'waiting');
  const guest = w.open({ role: 'guest', token: 'g1' });
  assert.strictEqual(host.view().status, 'connected');
  assert.strictEqual(guest.view().status, 'connected');
  assert.strictEqual(guest.view().side, 'goat');
  assert.strictEqual(guest.view().first, 'wolves');

  guest.play(place('c1'));
  w.pass(10);
  host.play(move('b8', 'a7'));
  w.pass(10);
  guest.play(move('c1', 'd2'));
  w.pass(10);
  assert.strictEqual(host.view().actions.length, 3);
  assert.deepStrictEqual(guest.view().actions, host.view().actions);
});

test('moves out of turn or against the rules are ignored', () => {
  const w = world();
  const host = w.open({ role: 'host', side: 'wolves' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  host.play(place('a1'));        // the goat belongs to the guest
  guest.play(place('b2'));       // not a starting square
  guest.play(place('c1'));
  w.pass(10);
  guest.play(move('b8', 'a7'));  // the guest does not have the wolves
  guest.play(move('c1', 'c3'));  // not a move
  w.pass(10);
  assert.deepStrictEqual(host.view().actions, [place('c1')]);
});

test('a third player is turned away', () => {
  const w = world();
  w.open({ role: 'host' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  const third = w.open({ role: 'guest', token: 'g2' });
  w.pass(30000);
  assert.strictEqual(third.view().status, 'full');
  assert.strictEqual(guest.view().status, 'connected');
});

test('a guest who reloads takes the seat back and sees the game', () => {
  const w = world();
  const host = w.open({ role: 'host', side: 'wolves' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  guest.play(place('c1'));
  w.pass(10);
  guest.leave();
  w.pass(500);
  assert.strictEqual(host.view().status, 'lost');
  const again = w.open({ role: 'guest', token: 'g1' });
  assert.strictEqual(again.view().status, 'connected');
  assert.strictEqual(again.view().actions.length, 1);
});

test('a host who reloads resumes and the guest reconnects', () => {
  const w = world();
  const host = w.open({ role: 'host' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  host.play(place('e1'));
  w.pass(10);
  const saved = host.view();
  host.leave();
  w.pass(1000);
  assert.strictEqual(guest.view().status, 'lost');
  const again = w.open({ role: 'host', side: saved.side, first: saved.first, actions: saved.actions });
  w.pass(30000);
  assert.strictEqual(guest.view().status, 'connected');
  assert.strictEqual(again.view().status, 'connected');
  assert.deepStrictEqual(guest.view().actions, saved.actions);
});

test('opening the link before the host is ready keeps retrying', () => {
  const w = world();
  const guest = w.open({ role: 'guest', token: 'g1' });
  assert.strictEqual(guest.view().status, 'notfound');
  w.open({ role: 'host' });
  w.pass(30000);
  assert.strictEqual(guest.view().status, 'connected');
});

test('only the host can restart a game in progress', () => {
  const w = world();
  const host = w.open({ role: 'host' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  host.play(place('a1'));
  w.pass(10);
  guest.restart();
  w.pass(10);
  assert.strictEqual(host.view().actions.length, 1);
  host.restart({ side: 'wolves' });
  w.pass(10);
  assert.strictEqual(guest.view().side, 'goat');
  assert.strictEqual(guest.view().actions.length, 0);
});

test('a quiet but healthy connection stays up', () => {
  const w = world();
  const host = w.open({ role: 'host' });
  const guest = w.open({ role: 'guest', token: 'g1' });
  w.pass(10 * 60 * 1000);
  assert.strictEqual(host.view().status, 'connected');
  assert.strictEqual(guest.view().status, 'connected');
});
