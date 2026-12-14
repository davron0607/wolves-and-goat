(function () {
  'use strict';

  const R = window.Rules;
  const M = window.Match;
  const S = window.Stats;
  const $ = (id) => document.getElementById(id);
  const STORE = 'wolves-goat-settings';
  const ROOM = 'wolves-goat-room';   // the room this tab hosts
  const TOKEN = 'wolves-goat-token'; // who this tab is, when it joins a room
  const TALLY = 'wolves-goat-stats'; // results of this tab's session
  const PEERJS = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  const MOTION = {
    goat: { frames: 14, ms: 700 },
    wolf: { frames: 14, ms: 850 },
  };
  const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PEERJS_HASH = 'sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
  const CHOICES = {
    mode: ['ai', 'two'], side: ['goat', 'wolves'],
    first: ['goat', 'wolves'], level: ['easy', 'medium', 'hard'], lang: ['en', 'ru'],
  };

  const settings = {
    mode: 'ai', side: 'goat', first: 'goat', level: 'medium',
    lang: navigator.language.startsWith('ru') ? 'ru' : 'en',
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    for (const key in CHOICES) {
      if (CHOICES[key].includes(saved[key])) settings[key] = saved[key];
    }
  } catch (e) { /* storage blocked or corrupt: keep defaults */ }

  let past = M.start(settings.first); // [{ state, move }]
  let selected = null;
  let aiTimer = null;
  let boardFlipped = null;
  let finaleKey = null;
  let finaleTimer = null;

  /* Online play. `net` mirrors the session: { role, code, status, side, first, actions }. */
  let online = false;
  let session = null;
  let net = null;
  let netProblem = null; // 'needsWeb' or 'failed' when online play cannot start
  let attempt = 0;       // ignores a library load that finishes after leaving

  const current = () => past[past.length - 1].state;
  const mySide = () => (online ? net && net.side : settings.side);
  const isGuest = () => online && !!net && net.role === 'guest';
  const flipped = () => (online || settings.mode === 'ai') && mySide() === 'wolves';
  const isComputerTurn = (state) =>
    !online && settings.mode === 'ai' && !R.outcome(state) && state.turn !== settings.side;

  /** Whether the person at this screen may not act right now. */
  function isLocked(state) {
    if (R.outcome(state) || isComputerTurn(state)) return true;
    return online && (!net || net.status !== 'connected' || M.actor(state) !== net.side);
  }

  /** Screen column and row (0..7, from the top left) of a board file and rank. */
  const toScreen = (file, rank) => (flipped() ? [7 - file, rank] : [file, 7 - rank]);

  const squareButtons = new Map(); // square index -> button

  function buildBoard() {
    boardFlipped = flipped();
    const grid = $('squares');
    grid.textContent = '';
    squareButtons.clear();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = boardFlipped ? 7 - col : col;
        const rank = boardFlipped ? row : 7 - row;
        const sq = R.squareAt(file, rank);
        const el = document.createElement(sq < 0 ? 'div' : 'button');
        el.className = 'square ' + (sq < 0 ? 'light' : 'dark');
        if (sq >= 0) {
          el.type = 'button';
          el.addEventListener('click', () => onSquare(sq));
          squareButtons.set(sq, el);
        }
        if (row === 7) addCoord(el, 'file', 'abcdefgh'[file]);
        if (col === 0) addCoord(el, 'rank', String(rank + 1));
        grid.appendChild(el);
      }
    }
    $('pieces').textContent = '';
  }

  function addCoord(el, kind, text) {
    const span = document.createElement('span');
    span.className = 'coord ' + kind;
    span.textContent = text;
    span.setAttribute('aria-hidden', 'true');
    el.appendChild(span);
  }

  /* Piece elements are kept between renders so that moves animate. */
  function renderPieces(state, move) {
    const layer = $('pieces');
    const wanted = state.wolves.map((sq) => ({ kind: 'wolf', sq }));
    if (state.goat !== null) wanted.push({ kind: 'goat', sq: state.goat });

    const free = Array.from(layer.children);
    const take = (test) => {
      const i = free.findIndex(test);
      return i < 0 ? null : free.splice(i, 1)[0];
    };
    // First keep the pieces that stayed put, then move the others.
    const placed = wanted.map((w) => ({
      ...w, el: take((e) => e.dataset.kind === w.kind && Number(e.dataset.sq) === w.sq),
    }));
    for (const p of placed) {
      if (p.el) continue;
      const from = move && move.to === p.sq ? move.from : move && move.from === p.sq ? move.to : null;
      p.el = take((e) => e.dataset.kind === p.kind && Number(e.dataset.sq) === from)
        || take((e) => e.dataset.kind === p.kind);
    }
    free.forEach((e) => e.remove());

    for (const p of placed) {
      const [col, row] = toScreen(R.fileOf(p.sq), R.rankOf(p.sq));
      const place = `translate(${col * 100}%, ${row * 100}%)`;
      if (!p.el) {
        p.el = document.createElement('div');
        p.el.className = `piece ${p.kind}`;
        p.el.dataset.kind = p.kind;
        p.el.innerHTML = '<img class="still" alt=""><i class="motion"></i>';
        layer.appendChild(p.el);
        face(p.el, col < 4 ? 'right' : 'left'); // look towards the middle
      } else if (Number(p.el.dataset.sq) !== p.sq) {
        const before = toScreen(R.fileOf(Number(p.el.dataset.sq)), R.rankOf(Number(p.el.dataset.sq)));
        if (col !== before[0]) face(p.el, col > before[0] ? 'right' : 'left');
        animateMove(p.el);
      }
      p.el.dataset.sq = p.sq;
      p.el.style.transform = place;
    }
  }

  function face(el, direction) {
    el.dataset.face = direction;
    el.querySelector('.still').src = `assets/pieces/${el.dataset.kind}-${direction}.svg`;
  }

  /** Plays the goat's bound or the wolf's stalk while the piece slides to its square. */
  function animateMove(el) {
    if (stillness.matches) return;
    const motion = el.querySelector('.motion');
    const { frames, ms } = MOTION[el.dataset.kind];
    motion.getAnimations().forEach((a) => a.cancel());
    motion.style.backgroundImage = `url(assets/sprites/${el.dataset.kind}-${el.dataset.face}.png)`;
    motion.style.backgroundSize = `${frames * 100}% 100%`;
    el.classList.add('moving');
    const run = motion.animate(
      [{ backgroundPositionX: '0%' }, { backgroundPositionX: '100%' }],
      { duration: ms, easing: `steps(${frames}, jump-none)` });
    run.onfinish = () => el.classList.remove('moving');
  }

  /** Opens the result popup once the last move has landed. */
  function renderFinale(state, t) {
    const end = R.outcome(state);
    const key = end ? `${past.length}-${end.reason}` : null;
    const popup = $('victory');
    // Online, the guest can only restart while connected.
    $('again').disabled = online && !(net && (net.role === 'host' || net.status === 'connected'));
    if (key === finaleKey) return;
    finaleKey = key;
    clearTimeout(finaleTimer);
    if (popup.open) popup.close();
    window.Victory.clear();
    if (!end) return;
    finaleTimer = setTimeout(() => {
      const text = window.I18N[settings.lang];
      $('victory-title').textContent = text['pop_' + end.reason];
      $('victory-reason').textContent = text['win_' + end.reason];
      popup.dataset.winner = end.winner;
      popup.showModal();
      window.Victory.play($('stage'), end.reason, stillness.matches);
    }, 900);
  }

  /* ---- everyone's games ---- */

  let world = null; // the totals' rows, 'failed', or null while loading

  function refreshWorld() {
    window.World.load()
      .then((totals) => { world = window.World.rows(totals); })
      .catch(() => { world = 'failed'; })
      .then(() => renderWorld(window.I18N[settings.lang]));
  }

  /** Adds the game just finished to everyone's totals. Online, only the host sends it. */
  function shareResult() {
    if (online && net.role !== 'host') {
      setTimeout(refreshWorld, 2000); // once the host's report has arrived
      return;
    }
    const placed = { from: null, to: past[1].state.goat };
    window.World.report({
      id: window.Online.makeCode(),
      mode: online ? 'online' : settings.mode,
      level: settings.level,
      first: past[0].state.first,
      actions: [placed, ...past.slice(2).map((entry) => entry.move)],
    }).then(refreshWorld).catch(() => { /* not counted: the game goes on */ });
  }

  function renderWorld(t) {
    const rows = Array.isArray(world) ? world : null;
    $('world-note').textContent = rows ? t.worldNote : world ? t.worldFailed : t.worldLoading;
    $('world-table').hidden = !rows;
    if (!rows) return;
    const body = $('world-rows');
    body.textContent = '';
    for (const row of rows) {
      const line = body.appendChild(document.createElement('tr'));
      line.appendChild(document.createElement('th')).textContent = t['row_' + row.key];
      line.firstChild.scope = 'row';
      for (const key of ['games', 'goat', 'wolves']) {
        line.appendChild(document.createElement('td')).textContent = row[key].toLocaleString(settings.lang);
      }
    }
  }

  /* ---- session statistics ---- */

  let tally = { games: [], counted: false }; // counted: this game is already in the list
  const savedTally = tabStore(TALLY);
  if (savedTally) tally = { games: S.clean(savedTally.games), counted: !!savedTally.counted };

  /** Adds a finished game to the session, once: a take-back does not rewrite the result. */
  function recordResult(state) {
    const end = R.outcome(state);
    const connected = online && !!net && net.status === 'connected';
    if (!end) {
      // Online there is no undo, so an unfinished game is always a new one.
      if (!connected || !tally.counted) return;
      tally.counted = false;
    } else {
      if (tally.counted) return;
      const side = online ? mySide() : settings.mode === 'ai' ? settings.side : null;
      if (online && !side) return;
      const moves = past.filter((entry) => entry.move).length;
      tally = { games: S.add(tally.games, { winner: end.winner, side, moves }), counted: true };
      shareResult();
    }
    tabStore(TALLY, tally);
  }

  function renderStats(t) {
    const sum = S.summarize(tally.games);
    const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
    $('stats-empty').hidden = sum.games > 0;
    $('stats-body').hidden = sum.games === 0;
    $('score-goat').textContent = sum.goat;
    $('score-wolves').textContent = sum.wolves;

    const marks = $('marks');
    marks.textContent = '';
    for (const { winner } of tally.games.slice(-24)) {
      const img = marks.appendChild(document.createElement('img'));
      img.src = `assets/pieces/${winner === 'goat' ? 'goat' : 'wolf'}-right.svg`;
      img.alt = winner === 'goat' ? t.goat1 : t.wolves1;
    }

    const lines = [fill(t.statGames, sum), fill(t.statLength, sum)];
    if (sum.won + sum.lost) lines.splice(1, 0, fill(t.statYou, sum));
    $('stat-lines').textContent = '';
    for (const line of lines) {
      $('stat-lines').appendChild(document.createElement('li')).textContent = line;
    }
    $('victory-score').textContent = fill(t.statScore, sum);
  }

  function targetsFor(state) {
    if (isLocked(state)) return new Set();
    if (state.goat === null) return new Set(R.GOAT_STARTS);
    const from = state.turn === 'goat' ? state.goat : selected;
    return new Set(R.legalMoves(state).filter((m) => m.from === from).map((m) => m.to));
  }

  function statusText(state, t) {
    if (online) {
      if (netProblem) return t['net_' + netProblem];
      if (!net) return t.net_connecting;
      if (net.status !== 'connected') return t['net_' + net.status];
    }
    const end = R.outcome(state);
    if (end) return t['win_' + end.reason];
    if (isComputerTurn(state)) return t.thinking;
    if (online && M.actor(state) !== net.side) return t.opponentTurn;
    if (state.goat === null) return flipped() ? t.placeGoatTop : t.placeGoat;
    if (online || settings.mode === 'ai') {
      return mySide() === 'goat' ? t.yourTurnGoat : t.yourTurnWolves;
    }
    return state.turn === 'goat' ? t.goatTurn : t.wolvesTurn;
  }

  function render() {
    if (flipped() !== boardFlipped) buildBoard();
    const t = window.I18N[settings.lang];
    const { state, move } = past[past.length - 1];
    const targets = targetsFor(state);
    const movable = new Set(
      !isLocked(state) && state.turn === 'wolves' ? R.legalMoves(state).map((m) => m.from) : []);

    for (const [sq, el] of squareButtons) {
      el.classList.toggle('target', targets.has(sq));
      el.classList.toggle('selected', sq === selected);
      el.classList.toggle('last', !!move && (move.from === sq || move.to === sq));
      const active = targets.has(sq) || movable.has(sq);
      el.classList.toggle('active', active);
      el.setAttribute('aria-disabled', String(!active));
      let label = R.nameOf(sq);
      if (sq === state.goat) label += ', ' + t.goatPiece;
      else if (state.wolves.includes(sq)) label += ', ' + t.wolf;
      el.setAttribute('aria-label', label);
    }

    renderPieces(state, move);
    recordResult(state);
    renderStats(t);
    renderWorld(t);
    renderFinale(state, t);

    // The goat wins by crossing the dashed line into the rearmost wolf's row.
    const line = $('line');
    line.hidden = state.goat === null || !!R.outcome(state);
    const rank = R.packLine(state);
    line.style.top = `${(flipped() ? rank : 8 - rank) * 12.5}%`;

    const status = $('status');
    status.textContent = statusText(state, t);
    status.classList.toggle('over', !!R.outcome(state));

    renderControls(state, t);
    renderLog();
  }

  function renderControls(state, t) {
    const shown = {
      mode: online ? 'online' : settings.mode,
      side: mySide(),
      first: online && net ? net.first : settings.first,
      level: settings.level,
      lang: settings.lang,
    };
    document.querySelectorAll('[data-setting]').forEach((group) => {
      group.querySelectorAll('button').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.value === shown[group.dataset.setting]));
      });
    });
    document.querySelectorAll('input[name="first"]').forEach((radio) => {
      radio.checked = radio.value === shown.first;
    });

    const computer = !online && settings.mode === 'ai';
    $('side-field').hidden = !computer && !online;
    $('level-field').hidden = !computer;
    // Only the player who made the room chooses sides and who starts.
    $('side-field').disabled = isGuest();
    $('first-field').disabled = isGuest();

    $('undo').hidden = online;
    $('undo').disabled = undoIndex() < 0;
    // Online, the guest can only ask for a new game once this one is over.
    const canRestart = net && (net.role === 'host'
      || (net.status === 'connected' && !!R.outcome(state)));
    $('new').disabled = online && !canRestart;

    const hosting = online && !!net && net.role === 'host';
    $('invite').hidden = !hosting;
    if (hosting) $('link').value = inviteLink(net.code);

    $('level-note').textContent =
      settings.level === 'hard' && settings.side === 'goat' ? t.perfectGoatNote : '';
  }

  function renderLog() {
    const list = $('log');
    list.textContent = '';
    let item = null;
    for (const { state, move } of past) {
      if (!move) continue;
      const mover = state.turn === 'wolves' ? 'goat' : 'wolves';
      // A numbered line holds one move by each side, starting with whoever went first.
      if (mover === past[0].state.first || !item) {
        item = list.appendChild(document.createElement('li'));
      }
      const span = item.appendChild(document.createElement('span'));
      span.textContent = `${R.nameOf(move.from)}–${R.nameOf(move.to)}`;
    }
    list.scrollTop = list.scrollHeight;
  }

  function renderText() {
    const t = window.I18N[settings.lang];
    document.documentElement.lang = settings.lang;
    document.title = t.title;
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t[el.dataset.t]; });
    document.querySelectorAll('[data-t-label]').forEach((el) => {
      el.setAttribute('aria-label', t[el.dataset.tLabel]);
    });
    const rules = $('rules');
    rules.textContent = '';
    for (const text of t.rules) rules.appendChild(document.createElement('li')).textContent = text;
    render();
  }

  /* ---- local play ---- */

  function act(action) {
    const entry = M.step(past, action);
    if (!entry) return;
    past.push(entry);
    selected = null;
    render();
    scheduleComputer();
  }

  function scheduleComputer() {
    clearTimeout(aiTimer);
    if (!isComputerTurn(current())) return;
    // The pause lets the player follow the move and lets the status repaint.
    aiTimer = setTimeout(() => {
      const state = current();
      act(state.goat === null
        ? { from: null, to: window.AI.chooseStart(state, settings.level) }
        : window.AI.chooseMove(state, settings.level));
    }, 950); // long enough for the previous move to finish
  }

  function onSquare(sq) {
    const state = current();
    if (isLocked(state)) return;

    if (targetsFor(state).has(sq)) {
      const from = state.goat === null ? null : state.turn === 'goat' ? state.goat : selected;
      if (online) {
        selected = null;
        session.play({ from, to: sq });
        render();
      } else {
        act({ from, to: sq });
      }
      return;
    }
    if (state.turn === 'wolves' && state.wolves.includes(sq)) {
      selected = selected === sq ? null : sq;
      render();
    }
  }

  /** History position to return to: the last one where a human was to move. */
  function undoIndex() {
    for (let i = past.length - 2; i >= 0; i--) {
      if (settings.mode === 'two' || past[i].state.turn === settings.side) return i;
    }
    return -1;
  }

  function undo() {
    const i = undoIndex();
    if (online || i < 0) return;
    past.length = i + 1;
    selected = null;
    render();
    scheduleComputer();
  }

  function newGame() {
    if (online) {
      if (session) session.restart();
      return;
    }
    clearTimeout(aiTimer);
    past = M.start(settings.first);
    selected = null;
    tally.counted = false;
    tabStore(TALLY, tally);
    boardFlipped = null; // rebuild so that pieces do not slide back
    render();
    scheduleComputer();
  }

  /* ---- online play ---- */

  const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

  let library = null;
  function loadPeer() {
    if (window.Peer) return Promise.resolve(window.Peer);
    library = library || new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PEERJS;
      script.integrity = PEERJS_HASH;
      script.crossOrigin = 'anonymous';
      script.onload = () => resolve(window.Peer);
      script.onerror = () => {
        library = null;
        script.remove();
        reject(new Error('PeerJS did not load'));
      };
      document.head.appendChild(script);
    });
    return library;
  }

  /** Reads (or, with a value, writes) something that survives a reload of this tab. */
  function tabStore(key, value) {
    try {
      if (value === undefined) return JSON.parse(sessionStorage.getItem(key));
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* storage blocked: a reload will not resume the room */ }
    return null;
  }

  function onNetChange(view) {
    const history = M.replay(view.first, view.actions);
    if (history.length !== past.length) selected = null;
    if (history.length < past.length) boardFlipped = null;
    net = view;
    past = history;
    if (view.role === 'host') {
      tabStore(ROOM, { code: view.code, side: view.side, first: view.first, actions: view.actions });
    }
    render();
  }

  /** Joins the room in `code`, or makes a new room without one. */
  function goOnline(code) {
    clearTimeout(aiTimer);
    online = true;
    net = null;
    netProblem = location.protocol === 'file:' ? 'needsWeb' : null;
    past = M.start(settings.first);
    selected = null;
    boardFlipped = null;
    render();
    if (netProblem) return;

    const mine = ++attempt;
    loadPeer().then((Peer) => {
      if (mine !== attempt) return;
      const saved = tabStore(ROOM);
      const resume = code && saved && saved.code === code ? saved : null;
      const hosting = !code || !!resume;
      const room = code || window.Online.makeCode();
      let token = tabStore(TOKEN);
      if (!token) tabStore(TOKEN, token = window.Online.makeCode());

      window.history.replaceState(null, '', `?room=${room}`);
      session = window.Online.open({
        Peer,
        code: room,
        token,
        role: hosting ? 'host' : 'guest',
        side: resume ? resume.side : settings.side,
        first: resume ? resume.first : settings.first,
        actions: resume ? resume.actions : [],
        onChange: onNetChange,
        visible: () => !document.hidden,
      });
      onNetChange(session.view());
    }).catch(() => {
      if (mine !== attempt) return;
      netProblem = 'failed';
      render();
    });
  }

  function goOffline() {
    attempt++;
    if (session) session.leave();
    session = null;
    net = null;
    online = false;
    try { sessionStorage.removeItem(ROOM); } catch (e) { /* nothing stored */ }
    window.history.replaceState(null, '', location.pathname);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText($('link').value);
      $('copy').textContent = window.I18N[settings.lang].copied;
      setTimeout(() => { $('copy').textContent = window.I18N[settings.lang].copyLink; }, 2000);
    } catch (e) {
      $('link').select(); // no clipboard access: leave it ready to copy by hand
    }
  }

  /* ---- controls ---- */

  function saveSettings() {
    try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (e) { /* not saved */ }
  }

  /** A change of side or first move starts a new game. */
  function restartWith(key, value) {
    settings[key] = value;
    saveSettings();
    if (!online) newGame();
    else if (session) session.restart({ [key]: value });
  }

  document.querySelectorAll('input[name="first"]').forEach((radio) => {
    radio.addEventListener('change', () => restartWith('first', radio.value));
  });

  document.querySelectorAll('[data-setting]').forEach((group) => {
    group.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      const key = group.dataset.setting;
      if (!button || button.getAttribute('aria-pressed') === 'true') return;
      const value = button.dataset.value;

      if (key === 'mode' && value === 'online') {
        goOnline();
      } else if (key === 'mode') {
        if (online) goOffline();
        settings.mode = value;
        saveSettings();
        newGame();
      } else if (key === 'side') {
        restartWith(key, value);
      } else {
        settings[key] = value;
        saveSettings();
        // Language and strength apply to the running game.
        if (key === 'lang') renderText();
        else render();
      }
    });
  });

  $('new').addEventListener('click', newGame);
  $('again').addEventListener('click', () => {
    $('victory').close();
    newGame();
  });
  $('see-board').addEventListener('click', () => $('victory').close());
  $('victory').addEventListener('close', () => {
    // the close event arrives late: the popup may already be showing a new result
    if (!$('victory').open) window.Victory.clear();
  });
  $('undo').addEventListener('click', undo);
  $('copy').addEventListener('click', copyLink);
  $('link').addEventListener('focus', () => $('link').select());
  window.addEventListener('pagehide', () => { if (session) session.goodbye(); });

  renderText();
  refreshWorld();
  const invited = new URLSearchParams(location.search).get('room');
  if (invited && /^[a-z0-9]{6,20}$/.test(invited)) goOnline(invited);
  else newGame();
})();
