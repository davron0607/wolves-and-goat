/*
 * The little scene in the result popup, staged with the woodcut pieces.
 *
 *   trapped: four wolves close in around the goat
 *   broke:   the goat leaps the dashed line and taunts the wolves from beyond it
 *   edge, stuck: the goat dances while leaves fall
 *
 * Positions are percentages of the stage: x is the actor's middle, y its feet.
 */
(function (root) {
  'use strict';

  const FRAMES = 14;
  const CYCLE = { goat: 700, wolf: 850 };

  let still = false; // reduced motion: show only the final picture
  let stage = null;
  let timers = [];

  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const at = (x, y) => ({ left: `${x}%`, bottom: `${y}%` });

  function actor(kind, facing, x, y, size = 1) {
    const el = document.createElement('div');
    el.className = `actor ${kind}`;
    el.dataset.kind = kind;
    el.innerHTML = '<img class="still" alt=""><i class="motion"></i>';
    el.style.setProperty('--size', size);
    el.style.zIndex = 100 - Math.round(y); // nearer the front covers what is behind
    Object.assign(el.style, at(x, y));
    face(el, facing);
    stage.appendChild(el);
    return el;
  }

  function face(el, facing) {
    const { kind } = el.dataset;
    el.querySelector('.still').src = `assets/pieces/${kind}-${facing}.svg`;
    el.querySelector('.motion').style.backgroundImage = `url(assets/sprites/${kind}-${facing}.png)`;
  }

  /** Runs the walk or bound frames; without `loops` they go on until halted. */
  function stride(el, loops = Infinity) {
    el.classList.add('moving');
    el.querySelector('.motion').animate(
      [{ backgroundPositionX: '0%' }, { backgroundPositionX: '100%' }],
      { duration: CYCLE[el.dataset.kind], iterations: loops, easing: `steps(${FRAMES}, jump-none)` });
  }

  function halt(el) {
    el.querySelector('.motion').getAnimations().forEach((a) => a.cancel());
    el.classList.remove('moving');
  }

  /** Slides an actor to (x, y) and leaves it there. */
  function travel(el, x, y, ms, easing = 'ease-out') {
    const from = { left: el.style.left, bottom: el.style.bottom };
    Object.assign(el.style, at(x, y));
    el.animate([from, at(x, y)], { duration: ms, easing });
  }

  function walk(el, x, y, ms) {
    if (still) {
      Object.assign(el.style, at(x, y));
      return;
    }
    stride(el);
    travel(el, x, y, ms);
    later(() => halt(el), ms);
  }

  /** Repeated jumps on the spot. */
  function hop(el, height, ms) {
    el.animate(
      [{ translate: '0 0' }, { translate: `0 -${height}%`, offset: 0.45 }, { translate: '0 0' }],
      { duration: ms, iterations: Infinity, easing: 'ease-in-out' });
  }

  function surrounded() {
    const goat = actor('goat', 'right', 50, 24);
    const pack = [
      // facing, where from, where to
      ['right', [-20, 46], [27, 42], 0.82],
      ['left', [120, 46], [73, 42], 0.82],
      ['right', [-24, 6], [21, 8], 1.05],
      ['left', [124, 6], [79, 8], 1.05],
    ];
    pack.forEach(([facing, from, to, size]) => {
      walk(actor('wolf', facing, from[0], from[1], size), to[0], to[1], 2200);
    });
    if (still) return;
    // The goat looks for a way out on both sides, then shakes.
    [500, 1000, 1500, 2000].forEach((ms, i) => later(() => face(goat, i % 2 ? 'right' : 'left'), ms));
    later(() => goat.animate(
      [{ translate: '-1.5% 0' }, { translate: '1.5% 0' }],
      { duration: 90, iterations: Infinity, direction: 'alternate' }), 2200);
  }

  function escape() {
    const line = document.createElement('div');
    line.className = 'stage-line';
    stage.appendChild(line);

    const wolves = [actor('wolf', 'right', 16, 40, 0.85), actor('wolf', 'right', 14, 6, 1.05)];
    const goat = actor('goat', 'right', 29, 22);
    if (still) {
      Object.assign(goat.style, at(79, 18));
      face(goat, 'left');
      return;
    }
    later(() => {
      stride(goat, 2);
      travel(goat, 79, 18, 1400, 'ease-in-out');
      hop(goat, 34, 700);
      walk(wolves[0], 38, 40, 1900);
      walk(wolves[1], 36, 6, 1900);
    }, 500);
    later(() => {
      goat.getAnimations().forEach((a) => a.cancel());
      halt(goat);
      face(goat, 'left'); // looks back at them
      hop(goat, 14, 620);
    }, 1900);
  }

  function celebrate() {
    actor('wolf', 'left', 15, 32, 0.72);
    actor('wolf', 'right', 85, 32, 0.72);
    const goat = actor('goat', 'right', 50, 4, 1.1);
    if (still) return;

    stride(goat);
    hop(goat, 12, CYCLE.goat);
    let turns = 0;
    const turn = () => {
      face(goat, ++turns % 2 ? 'left' : 'right');
      later(turn, CYCLE.goat * 2);
    };
    later(turn, CYCLE.goat * 2);

    for (let i = 0; i < 24; i++) {
      const leaf = document.createElement('span');
      leaf.className = 'leaf';
      leaf.style.left = `${(i * 41 + 7) % 100}%`; // spread out without clumping
      leaf.style.animationDelay = `${((i * 7) % 24) / 9}s`;
      leaf.style.animationDuration = `${2.4 + (i % 5) * 0.35}s`;
      stage.appendChild(leaf);
    }
  }

  function clear() {
    timers.forEach(clearTimeout);
    timers = [];
    if (stage) {
      stage.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      stage.textContent = '';
    }
  }

  /** Stages the scene for how the game ended (an outcome's `reason`). */
  function play(element, reason, reducedMotion) {
    clear();
    stage = element;
    still = reducedMotion;
    if (reason === 'trapped') surrounded();
    else if (reason === 'broke') escape();
    else celebrate();
  }

  root.Victory = { play, clear };
})(this);
