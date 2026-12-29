(function () {
  'use strict';
  const B = window.Backgammon;
  const $ = id => document.getElementById(id);
  const svg = $('board'), statusEl = $('status'), mainBtn = $('main'), undoBtn = $('undo');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const upright = matchMedia('(max-width: 640px) and (orientation: portrait)');
  const COLOR = ['light', 'dark'];

  /* ---------- Game state ---------- */

  let mode = 'computer';
  let pos = B.start();
  let turn = 0;
  let phase = 'idle'; // idle | roll | busy | move | done | pass | over
  let rolled = [];    // dice as thrown, four entries for a double
  let left = [];      // dice still to play
  let diceOwner = 0;
  let selected = null;
  let options = new Map();
  let history = [];
  let game = 0;       // goes up with each new game, so old timers can tell they are stale

  let me = 0;          // our side in a game with a friend: the host is 0
  let inStep = false;  // connected, and both devices hold the same game

  const isComputer = p => mode === 'computer' && p === 1;
  const isFriend = p => mode === 'friend' && p !== me;
  // Whether player p may act on this device right now.
  const canPlay = p => (mode === 'friend' ? p === me && inStep : !isComputer(p));
  function name(p) {
    if (mode === 'friend') return p === me ? 'You' : 'Friend';
    return (mode === 'computer' ? ['You', 'Computer'] : ['Light', 'Dark'])[p];
  }
  const says = (p, you, other) => name(p) + ' ' + (name(p) === 'You' ? you : other);

  function random(n) { // 0 .. n-1, without modulo bias
    const a = new Uint8Array(1), limit = 256 - (256 % n);
    const secure = window.crypto && window.crypto.getRandomValues;
    do {
      if (secure) window.crypto.getRandomValues(a);
      else a[0] = Math.floor(Math.random() * 256); // very old browsers
    } while (a[0] >= limit);
    return a[0] % n;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- Which way round the board is shown ----------
   * Each player has a starting orientation and two flips of their own, left to
   * right and top to bottom, remembered per kind of game. The board follows
   * the player whose turn it is; against the computer it always follows the
   * human. The flips count from the starting orientation, so they carry over
   * when a phone is turned. */

  const STORE = 'backgammon.flips';
  const flips = {};
  for (const m of ['computer', 'two', 'friend']) flips[m] = [[false, false], [false, false]];
  try {
    localStorage.removeItem('backgammon.flip'); // from when there was one flip
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    for (const m in flips) {
      if (Array.isArray(saved[m])) flips[m] = [0, 1].map(p => [0, 1].map(axis => !!saved[m][p] && saved[m][p][axis] === true));
    }
  } catch (e) { /* storage blocked or unreadable: start with the defaults */ }

  let viewer = 0, view = [false, false]; // whose view is shown, and its flips
  let flipX = false, flipY = false;      // what that comes to on the screen

  /* Wide: light starts top right and collects bottom right; dark starts top
   * left and collects bottom left. Tall: light collects top right and dark
   * top left, whoever's turn it is. */
  function orient() {
    const base = upright.matches ? [false, true] : viewer === 1 ? [true, true] : [false, false];
    flipX = base[0] !== view[0];
    flipY = base[1] !== view[1];
  }

  function showSideOf(p) {
    viewer = mode === 'computer' ? 0 : p;
    view = flips[mode][viewer].slice();
    layOut();
  }

  function flip(axis) { // 0: left to right, 1: top to bottom
    view[axis] = !view[axis];
    if (mode === 'computer' || (phase !== 'idle' && phase !== 'over')) {
      flips[mode][viewer] = view.slice();
      try { localStorage.setItem(STORE, JSON.stringify(flips)); } catch (e) { /* lasts until reload */ }
    }
    layOut();
    render();
  }

  /* ---------- Board geometry ----------
   * Laid out in (u, v): u runs along the long side, v across. On an upright
   * phone u and v swap, which turns the board on its side. Flips are applied
   * last, to what is seen on the screen. */

  const COL = 50, EDGE = 20, R = 22, DEEP = 222, GAP = 76;
  const V = 2 * EDGE + 2 * DEEP + GAP;
  const BAR_U = EDGE + 6 * COL, RIGHT_U = BAR_U + COL, TRAY_U = RIGHT_U + 6 * COL + 12;
  const TRAY_W = 54, U = TRAY_U + TRAY_W + 12;
  const swap = (u, v) => (upright.matches ? [v, u] : [u, v]);
  function xy(u, v) {
    const [x, y] = swap(u, v), [w, h] = swap(U, V);
    return [flipX ? w - x : x, flipY ? h - y : y];
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function set(e, attrs) {
    for (const k in attrs) e.setAttribute(k, attrs[k]);
  }
  function area(u, v, du, dv) {
    const [width, height] = swap(du, dv), [cx, cy] = xy(u + du / 2, v + dv / 2);
    return { x: cx - width / 2, y: cy - height / 2, width, height };
  }
  const box = (u, v, du, dv, attrs, parent) => el('rect', Object.assign(area(u, v, du, dv), attrs), parent);

  // Fixed parts of the board, each with a function that puts it in its place.
  const fixed = [];
  function fix(e, place) {
    fixed.push(() => set(e, place()));
    return e;
  }
  function layOut() {
    orient();
    for (const f of fixed) f();
    $('flip-x').setAttribute('aria-pressed', String(view[0]));
    $('flip-y').setAttribute('aria-pressed', String(view[1]));
  }
  const fixedBox = (u, v, du, dv, attrs, parent) => fix(el('rect', attrs, parent), () => area(u, v, du, dv));
  const fixedText = (u, v) => fix(el('text', { class: 'num' }, svg), () => {
    const [x, y] = xy(u, v);
    return { x, y };
  });

  // Points are named 1..24 from light's side; light's home is 1-6.
  const isTop = p => p > 12;
  function pointU(p) {
    const c = isTop(p) ? p - 13 : 12 - p;
    return EDGE + c * COL + (c > 5 ? COL : 0);
  }
  // Convert between a player's own numbering and the board's.
  const toBoard = (pl, i) => (pl === 0 ? i : 25 - i);

  function spot(pl, slot, k, n) { // centre of the k-th of n checkers
    if (slot === B.OFF) {
      const v = pl === 0 ? V - EDGE - 8 - k * 14.4 : EDGE + 8 + k * 14.4;
      return xy(TRAY_U + TRAY_W / 2, v);
    }
    const room = DEEP - 2 * R - 2;
    const gap = n > 5 ? room / (n - 1) : 2 * R;
    if (slot === B.BAR) {
      // Waiting checkers sit on the side where they come back in.
      const v = V / 2 + (pl === 0 ? -1 : 1) * (R + 6 + k * gap);
      return xy(BAR_U + COL / 2, v);
    }
    const p = toBoard(pl, slot), d = R + 1 + k * gap;
    return xy(pointU(p) + COL / 2, isTop(p) ? EDGE + d : V - EDGE - d);
  }

  let checkers = [], marks, diceLayer, hits, trayText;

  function build() {
    fix(svg, () => ({ viewBox: '0 0 ' + swap(U, V).join(' ') }));
    fixedBox(0, 0, U, V, { class: 'frame', rx: 12 }, svg);
    fixedBox(EDGE, EDGE, 6 * COL, V - 2 * EDGE, { class: 'felt' }, svg);
    fixedBox(RIGHT_U, EDGE, 6 * COL, V - 2 * EDGE, { class: 'felt' }, svg);
    for (let p = 1; p <= 24; p++) {
      const u = pointU(p), base = isTop(p) ? EDGE : V - EDGE, s = isTop(p) ? 1 : -1;
      const pts = [[u + 2, base], [u + COL - 2, base], [u + COL / 2, base + s * (DEEP - 4)]];
      fix(el('polygon', { class: 'tri ' + (p % 2 ? 'a' : 'b') }, svg), () => ({ points: pts.map(q => xy(...q).join()).join(' ') }));
      fixedText(u + COL / 2, base - s * EDGE / 2).textContent = p;
    }
    trayText = [0, 1].map(pl => {
      fixedBox(TRAY_U, pl === 0 ? V - EDGE - DEEP : EDGE, TRAY_W, DEEP, { class: 'well ' + COLOR[pl], rx: 4 }, svg);
      return fixedText(TRAY_U + TRAY_W / 2, pl === 0 ? V - EDGE / 2 : EDGE / 2);
    });

    // Which way each colour travels: arrows at both ends of the bar, and a
    // checker beside each tray pointing into the one where it collects.
    const line = (pl, pts) => fix(el('polyline', { class: 'way ' + COLOR[pl] }, svg), () => ({ points: pts.map(q => xy(...q).join()).join(' ') }));
    const arrow = (pl, u, v, du, dv) => { // du, dv: a unit step along the arrow
      line(pl, [[u - du * 15, v - dv * 15], [u + du * 15, v + dv * 15]]);
      line(pl, [[u + du * 8 - dv * 6, v + dv * 8 - du * 6], [u + du * 15, v + dv * 15], [u + du * 8 + dv * 6, v + dv * 8 + du * 6]]);
    };
    for (const pl of [0, 1]) {
      const d = pl === 0 ? 1 : -1, shift = pl === 0 ? 0 : 17;
      arrow(pl, BAR_U + COL / 2, EDGE + 2 + shift, -d, 0);
      arrow(pl, BAR_U + COL / 2, V - EDGE - 2 - shift, d, 0);
      const u = TRAY_U + TRAY_W / 2, v = V / 2 + d * 19;
      fix(el('circle', { class: 'home ' + COLOR[pl], r: 9 }, svg), () => {
        const [cx, cy] = xy(u - 13, v);
        return { cx, cy };
      });
      line(pl, [[u + 11, v - d * 9], [u + 11, v + d * 9]]);
      line(pl, [[u + 5, v + d * 3], [u + 11, v + d * 9], [u + 17, v + d * 3]]);
    }

    diceLayer = el('g', {}, svg);
    marks = el('g', {}, svg);
    const layer = el('g', { 'pointer-events': 'none' }, svg);
    checkers = [];
    for (const pl of [0, 1]) {
      for (let k = 0; k < 15; k++) {
        const g = el('g', {}, layer);
        el('circle', { class: 'body', r: R - 1 }, g);
        el('circle', { class: 'groove', r: R - 8 }, g);
        fix(el('rect', { class: 'slab', rx: 3 }, g), () => {
          const [width, height] = swap(46, 12);
          return { x: -width / 2, y: -height / 2, width, height };
        });
        const label = el('text', {}, g);
        checkers.push({ pl, slot: null, g, label });
      }
    }

    hits = [];
    const addHit = (u, v, du, dv, where) => {
      const e = fixedBox(u, v, du, dv, { class: 'hit', role: 'button' }, svg);
      e.addEventListener('click', () => tap(where));
      e.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tap(where); }
      });
      hits.push({ e, where });
    };
    const half = V / 2;
    for (let p = 24; p >= 1; p--) addHit(pointU(p), isTop(p) ? 0 : half, COL, half, { point: p });
    for (const pl of [0, 1]) {
      addHit(BAR_U, pl === 0 ? 0 : half, COL, half, { pl, slot: B.BAR });
      addHit(TRAY_U - 6, pl === 0 ? half : 0, TRAY_W + 18, half, { pl, slot: B.OFF });
    }
  }

  // The mover's own slot number for a tapped area, or null if it is not theirs.
  function slotOf(where) {
    if (where.point) return toBoard(turn, where.point);
    return where.pl === turn ? where.slot : null;
  }

  /* ---------- Drawing ---------- */

  const choosing = () => phase === 'move' && canPlay(turn);

  function render() {
    placeCheckers();
    const steps = choosing() ? B.legalSteps(pos, turn, left) : [];
    const sources = new Set(steps.map(m => m.from));

    for (const c of checkers) {
      const mine = c.top && c.pl === turn;
      c.g.classList.toggle('can', mine && selected === null && sources.has(c.slot));
      c.g.classList.toggle('selected', mine && selected !== null && c.slot === selected);
    }

    marks.textContent = '';
    for (const to of options.keys()) {
      if (to === B.OFF) {
        box(TRAY_U, turn === 0 ? V - EDGE - DEEP : EDGE, TRAY_W, DEEP, { class: 'target', rx: 4 }, marks);
        continue;
      }
      const p = toBoard(turn, to), n = pos[turn][to];
      box(pointU(p) + 1, isTop(p) ? EDGE : V - EDGE - DEEP, COL - 2, DEEP, { class: 'target', rx: 4 }, marks);
      if (n < 5) {
        const [cx, cy] = spot(turn, to, n, n + 1);
        el('circle', { class: 'landing', cx, cy, r: R - 3 }, marks);
      }
    }

    for (const { e, where } of hits) {
      const slot = slotOf(where);
      const isTarget = slot !== null && options.has(slot);
      const live = choosing() && slot !== null && (isTarget || sources.has(slot));
      e.classList.toggle('live', live);
      e.setAttribute('tabindex', live ? '0' : '-1');
      e.setAttribute('aria-disabled', String(!live));
      e.setAttribute('aria-label', describe(where) + (isTarget ? ', move here' : live ? ', can move' : ''));
    }

    [0, 1].forEach(pl => {
      const e = $('player' + pl);
      e.classList.toggle('active', turn === pl && phase !== 'idle' && phase !== 'over');
      e.querySelector('b').textContent = name(pl);
      e.querySelector('span').textContent = B.pips(pos[pl]) + ' pips';
      trayText[pl].textContent = pos[pl][B.OFF] ? pos[pl][B.OFF] : '';
    });

    drawDice(rolled);
    const human = canPlay(turn);
    mainBtn.textContent = { move: human ? 'Done' : 'Roll dice', done: 'Done', pass: 'Pass turn' }[phase] || 'Roll dice';
    mainBtn.disabled = !(human && ['roll', 'done', 'pass'].includes(phase));
    undoBtn.disabled = !(human && history.length && (phase === 'move' || phase === 'done'));
  }

  function describe(where) {
    if (!where.point) return `${name(where.pl)} ${where.slot === B.BAR ? 'on the bar' : 'borne off'}: ${pos[where.pl][where.slot]}`;
    const a = pos[0][where.point], b = pos[1][25 - where.point];
    return `Point ${where.point}, ` + (a ? `${a} light` : b ? `${b} dark` : 'empty');
  }

  /* Keep every checker that is already in the right place and slide the rest. */
  function placeCheckers() {
    for (const pl of [0, 1]) {
      const own = checkers.filter(c => c.pl === pl);
      const at = Array.from({ length: 26 }, () => []);
      const spare = own.filter(c => c.slot === null);
      own.filter(c => c.slot !== null).sort((a, b) => a.k - b.k).forEach(c => {
        if (at[c.slot].length < pos[pl][c.slot]) at[c.slot].push(c);
        else spare.push(c);
      });
      for (let slot = 0; slot <= 25; slot++) {
        while (at[slot].length < pos[pl][slot]) {
          const c = spare.pop();
          if (c.slot !== null) {
            c.g.parentNode.appendChild(c.g); // travel above the others
            c.g.getBoundingClientRect();     // settle, so the slide still animates
          }
          c.slot = slot;
          at[slot].push(c);
        }
        const n = at[slot].length;
        at[slot].forEach((c, k) => {
          const [x, y] = spot(pl, slot, k, n);
          c.k = k;
          c.top = k === n - 1;
          c.g.setAttribute('class', `checker ${COLOR[pl]}${slot === B.OFF ? ' off' : ''}`);
          c.g.style.transform = `translate(${x}px, ${y}px)`;
          c.label.textContent = c.top && n > 5 ? n : '';
        });
      }
    }
  }

  const PIPS = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
  };

  function drawDice(values, tumbling) {
    diceLayer.textContent = '';
    const mid = (diceOwner === 0 ? RIGHT_U : EDGE) + 3 * COL;
    const spare = left.slice();
    values.forEach((n, k) => {
      // Offset after flipping, so the dice always read in the order announced.
      const [cx, cy] = xy(mid, V / 2), [dx, dy] = swap((k - (values.length - 1) / 2) * 54, 0);
      const x = cx + dx, y = cy + dy;
      const i = spare.indexOf(n), used = !tumbling && i < 0;
      if (i >= 0) spare.splice(i, 1);
      const turnBy = tumbling ? random(50) - 25 : 0;
      const g = el('g', { class: `die ${COLOR[diceOwner]}${used ? ' used' : ''}`, transform: `translate(${x} ${y}) rotate(${turnBy})` }, diceLayer);
      el('rect', { x: -21, y: -21, width: 42, height: 42, rx: 8 }, g);
      for (const [a, b] of PIPS[n]) el('circle', { cx: a * 11, cy: b * 11, r: 4 }, g);
    });
  }

  function say(text) { statusEl.textContent = text; }

  /* ---------- Turn flow ---------- */

  function beginTurn(p, note, rollNow) {
    turn = p;
    showSideOf(p);
    history = [];
    selected = null;
    options = new Map();
    const lead = note ? note + ' ' : '';
    if (B.shutOut(pos, p)) {
      phase = 'pass';
      left = [];
      rolled = [];
      say(lead + `${says(p, 'are', 'is')} shut out by a closed board, so the turn passes.`);
      render();
      if (isComputer(p)) passSoon();
      return;
    }
    phase = 'roll';
    if (isComputer(p)) {
      say(lead + 'Computer is throwing the dice.');
      phase = 'busy';
      render();
      const g = game;
      wait(700).then(() => { if (g === game) roll(); });
    } else if (isFriend(p)) {
      describeTurn(rollNow);
      render();
    } else if (rollNow) {
      say(lead + (name(p) === 'You' ? 'Your turn.' : `${name(p)}’s turn.`));
      roll(note);
    } else {
      say(lead + (name(p) === 'You' ? 'Your turn. Roll the dice.' : `${name(p)}’s turn. Roll the dice.`));
      render();
    }
  }

  async function passSoon() {
    const g = game;
    await wait(2000);
    if (g === game) beginTurn(1 - turn, 'Computer had no move.', true);
  }

  async function roll(note) {
    const g = game, a = random(6) + 1, b = random(6) + 1;
    phase = 'busy';
    diceOwner = turn;
    left = [];
    render();
    if (!calm.matches) {
      for (let i = 0; i < 7; i++) {
        drawDice([random(6) + 1, random(6) + 1], true);
        await wait(70);
        if (g !== game) return;
      }
    }
    rolled = B.rollToDice(Math.max(a, b), Math.min(a, b)); // same order as announced
    left = rolled.slice();
    const thrown = nameThrow(rolled), lead = note ? note + ' ' : '';
    if (!B.legalSteps(pos, turn, left).length) {
      phase = 'pass';
      say(`${lead}${says(turn, 'threw', 'threw')} ${thrown}, but there is no legal move.`);
      render();
      share();
      if (isComputer(turn)) passSoon();
      return;
    }
    phase = 'move';
    if (isComputer(turn)) {
      say(`Computer threw ${thrown}.`);
      render();
      playComputer(thrown);
    } else {
      afterStep(`${lead}${says(turn, 'threw', 'threw')} ${thrown}.`);
      share();
    }
  }

  const nameThrow = d => (d[0] === d[1] ? `double ${d[0]}s` : `${d[0]} and ${d[1]}`);

  async function playComputer(thrown) {
    const g = game;
    await wait(500);
    if (g !== game) return;
    const path = B.choose(pos, turn, left);
    let hit = false;
    for (const m of path) {
      hit = hit || B.isHit(pos, turn, m.to);
      apply(m);
      render();
      if (won()) return;
      await wait(650);
      if (g !== game) return;
    }
    left = [];
    beginTurn(0, `Computer played ${thrown}${hit ? ' and hit you' : ''}.`, true);
  }

  function apply(m) {
    pos = B.step(pos, turn, m.from, m.die);
    left = B.without(left, m.die);
  }

  function won() {
    if (pos[turn][B.OFF] < 15) return false;
    phase = 'over';
    announceWin();
    return true;
  }

  function announceWin() {
    const g = game, text = says(turn, 'win!', 'wins!');
    say(text);
    render();
    $('over-title').textContent = text;
    $('over-disc').className = 'disc ' + COLOR[turn];
    wait(700).then(() => { if (g === game && !document.querySelector('dialog[open]')) $('over').showModal(); });
  }

  function select(slot) {
    selected = slot;
    options = slot === null ? new Map() : B.targets(pos, turn, left, slot);
  }

  /* Work out what the player can do next and say so. */
  function afterStep(lead) {
    const steps = B.legalSteps(pos, turn, left);
    const say2 = t => say((lead ? lead + ' ' : '') + t);
    phase = 'move';
    select(null);
    if (!steps.length) {
      phase = 'done';
      say2(left.length ? 'No more legal moves. Press Done to end the turn.' : 'Press Done to end the turn.');
    } else if (pos[turn][B.BAR]) {
      select(B.BAR);
      say2('Bring your checker in from the bar.');
    } else {
      const only = left.length > 1 && new Set(steps.map(m => m.die)).size === 1 && left[0] !== left[1];
      say2(only && B.maxDice(pos, turn, left) === 1
        ? `Only one die can be played, and it must be the ${steps[0].die}.`
        : 'Choose a checker to move.');
    }
    render();
  }

  function tap(where) {
    if (!choosing()) return;
    const slot = slotOf(where);
    if (slot !== null && options.has(slot)) {
      let hit = false;
      for (const m of options.get(slot)) {
        history.push({ pos, left });
        hit = hit || B.isHit(pos, turn, m.to);
        apply(m);
      }
      select(null);
      if (!won()) afterStep(hit ? 'Hit!' : '');
      share();
      return;
    }
    const canMove = slot !== null && B.legalSteps(pos, turn, left).some(m => m.from === slot);
    if (canMove && slot !== selected) {
      select(slot);
      say(options.has(B.OFF) ? 'Tap a highlighted point, or the tray to bear off.' : 'Tap a highlighted point to move there.');
      if (options.size === 1 && options.has(B.OFF)) say('Tap the tray to bear off.');
    } else if (pos[turn][B.BAR]) {
      say('Bring your checker in from the bar first.');
    } else {
      select(null);
      say(slot && pos[turn][slot] && !canMove ? 'That checker has no legal move.' : 'Choose a checker to move.');
    }
    render();
  }

  mainBtn.addEventListener('click', () => {
    if (!canPlay(turn)) return;
    if (phase === 'roll') roll();
    else if (phase === 'done' || phase === 'pass') {
      left = [];
      beginTurn(1 - turn, '', true);
      if (mode === 'friend') share(true);
    }
  });

  undoBtn.addEventListener('click', () => {
    if (!history.length || !canPlay(turn)) return;
    ({ pos, left } = history.pop());
    afterStep('Move undone.');
    share();
  });

  /* ---------- Starting and ending games ---------- */

  async function newGame(newMode) {
    ++game;
    leaveFriend();
    mode = newMode;
    pos = B.start();
    rolled = [];
    left = [];
    history = [];
    phase = 'idle';
    turn = 0;
    showSideOf(turn);
    select(null);
    say('Deciding who throws first.');
    render();

    const first = random(2);
    // The opening throw follows straight on.
    toss(first, () => beginTurn(first, isComputer(first) ? 'Computer throws first.' : '', true));
  }

  let tosses = 0;
  async function toss(first, begin) {
    const t = ++tosses;
    const title = $('toss-title'), go = $('toss-go'), coin = $('coin');
    title.textContent = '';
    go.disabled = true;
    if (!$('toss').open) $('toss').showModal();
    const end = `rotateY(${1440 + first * 180}deg)`;
    coin.style.transform = end;
    if (!calm.matches && coin.animate) {
      coin.animate([{ transform: 'rotateY(0)' }, { transform: end }], { duration: 1400, easing: 'cubic-bezier(.2,.7,.3,1)' });
      await wait(1400);
      if (t !== tosses) return;
    }
    title.textContent = says(first, 'throw first', 'throws first');
    go.disabled = false;
    go.focus();
    go.onclick = () => {
      $('toss').close();
      begin();
    };
  }

  /* ---------- Playing with a friend on another device ----------
   * After every action the player whose turn it is sends the whole game. Only
   * that player can act, so versions never fork: the higher (round, step) is
   * always the right one, and after a break the older side takes the newer. */

  const net = window.FriendLink;
  const ROOM = 'backgammon.room';
  const link = net && net.create({ status: linkStatus, open: linkOpen, message: linkMessage, fail: linkFailed });
  let shared = null;      // the last version of the game both sides should have
  let wantAgain = false;
  let joinFailed = false;

  const LINK_TEXT = {
    opening: 'Getting a room code…',
    waiting: 'Waiting for your friend',
    joining: 'Connecting to your friend…',
    connected: 'Connected',
    lost: 'Friend disconnected',
    offline: 'Can’t reach the connection service. Trying again…'
  };

  function read(store) {
    try {
      const r = JSON.parse(window[store].getItem(ROOM));
      if (r && (r.role === 'host' || r.role === 'guest') && net.isCode(r.code) && (r.state === null || valid(r.state))) return r;
    } catch (e) { /* blocked or unreadable */ }
    return null;
  }

  // sessionStorage brings this tab back after a reload; localStorage keeps
  // the game for "Continue" if the tab was closed.
  function keep() {
    if (!link.role) return;
    const text = JSON.stringify({ role: link.role, code: link.code, state: shared, at: Date.now() });
    try {
      sessionStorage.setItem(ROOM, text);
      if (shared) localStorage.setItem(ROOM, text);
    } catch (e) { /* the friend's device still has the game */ }
  }

  function leaveFriend() {
    if (!link || !link.role) return;
    link.leave();
    shared = null;
    inStep = wantAgain = false;
    try { sessionStorage.removeItem(ROOM); } catch (e) { /* nothing kept */ }
    showLink();
  }

  function valid(s) {
    const int = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
    const position = p => Array.isArray(p) && p.length === 2 && p.every(side => Array.isArray(side) && side.length === 26 &&
      side.every(n => int(n, 0, 15)) && side.reduce((a, b) => a + b) === 15);
    const dice = d => Array.isArray(d) && d.length <= 4 && d.every(n => int(n, 1, 6));
    return !!s && int(s.round, 1, 1e9) && int(s.step, 0, 1e9) && position(s.pos) && int(s.turn, 0, 1) && int(s.diceOwner, 0, 1) &&
      ['roll', 'move', 'done', 'pass', 'over'].includes(s.phase) && dice(s.rolled) && s.rolled.length !== 1 && dice(s.left) &&
      Array.isArray(s.history) && s.history.length <= 4 && s.history.every(h => h && position(h.pos) && dice(h.left));
  }

  const newer = (a, b) => !!a && (!b || a.round > b.round || (a.round === b.round && a.step > b.step));

  /* Record what just happened here and send it. `rollNow` asks the next
   * player's device to throw at once, as Done does everywhere else. */
  function share(rollNow) {
    if (mode !== 'friend') return;
    shared = {
      round: shared.round, step: shared.step + 1, rollNow: !!rollNow && phase === 'roll',
      pos, turn, phase, rolled, left, diceOwner, history
    };
    keep();
    link.send({ t: 'state', state: shared });
    if (!inStep) { // the connection went while the dice were rolling
      select(null);
      describeTurn();
      render();
    }
  }

  // Put a version of the game on this board.
  function show(s) {
    const fresh = s.step === 0 && !(shared && shared.round === s.round);
    game++;
    mode = 'friend';
    me = link.role === 'host' ? 0 : 1;
    shared = s;
    ({ pos, turn, phase, rolled, left, diceOwner, history } = s);
    history = history.slice();
    showSideOf(turn);
    select(null);
    keep();
    showLink();
    if (fresh) {
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      wantAgain = false;
      say('Deciding who throws first.');
      render();
      toss(turn, () => {
        if (phase === 'busy') return; // our throw is already under way
        if (phase === 'roll' && canPlay(turn)) return roll();
        describeTurn(shared.rollNow);
        render();
      });
      return;
    }
    if (phase === 'over') announceWin();
    else if (canPlay(turn) && phase === 'roll' && (s.rollNow || (s.step === 0 && !$('toss').open))) roll();
    else {
      describeTurn(s.rollNow);
      render();
    }
  }

  function describeTurn(rollNow) {
    const who = name(turn), threw = rolled.length ? `${who} threw ${nameThrow(rolled)}` : '';
    if (phase === 'over') return say(says(turn, 'win!', 'wins!'));
    if (!inStep) return say('Friend disconnected. The game is saved and goes on when you are both back.');
    if (phase === 'pass') {
      return say(threw ? threw + ', but there is no legal move.' : `${says(turn, 'are', 'is')} shut out by a closed board, so the turn passes.`);
    }
    if (turn === me) {
      if (phase === 'roll') say((shared.step === 0 ? 'You throw first. ' : 'Your turn. ') + 'Roll the dice.');
      else afterStep(left.length === rolled.length ? threw + '.' : '');
    } else if (phase === 'roll') {
      say(rollNow ? 'Friend is throwing the dice.' : 'Friend’s turn to roll the dice.');
    } else {
      say(`${threw}${phase === 'done' ? ' and is about to finish.' : left.length < rolled.length ? ' and is moving.' : '.'}`);
    }
  }

  function startRound() {
    show({
      round: shared ? shared.round + 1 : 1, step: 0, rollNow: false, pos: B.start(), turn: random(2), phase: 'roll',
      rolled: [], left: [], diceOwner: 0, history: []
    });
    link.send({ t: 'state', state: shared });
  }

  function linkOpen() {
    // The guest reports what it has; the host answers with the newest version.
    if (link.role === 'guest') link.send({ t: 'hello', state: shared });
    keep();
  }

  function linkMessage(m) {
    const theirs = valid(m.state) ? m.state : null;
    if (m.t === 'hello' && link.role === 'host') {
      inStep = true;
      if (!shared && !theirs) return startRound();
      show(newer(theirs, shared) ? theirs : shared);
      link.send({ t: 'state', state: shared });
    } else if (m.t === 'state' && theirs) {
      const first = !inStep;
      if (!first && !newer(theirs, shared)) return;
      inStep = true;
      if (newer(shared, theirs)) return;
      show(theirs);
      if (wantAgain) askAgain();
    } else if (m.t === 'again' && link.role === 'host' && phase === 'over') {
      startRound();
    }
  }

  function linkStatus(status) {
    if (status !== 'connected') inStep = false;
    if (mode === 'friend' && shared && status !== 'connected') {
      select(null);
      if (phase !== 'busy') {
        describeTurn();
        render();
      }
    }
    if (status === 'waiting') keep(); // the code is ours now
    showLink();
  }

  const FAILED = {
    missing: code => `No game found with the code ${code}. Check it, and ask your friend to keep their page open.`,
    blocked: () => 'Your friend was found, but the two devices could not connect directly. Try both on the same Wi-Fi.',
    full: () => 'Someone else is already playing in that room.'
  };

  function linkFailed(reason) {
    const code = $('join-code').value;
    joinFailed = true;
    try { sessionStorage.removeItem(ROOM); } catch (e) { /* nothing kept */ }
    if (mode === 'friend') { // the seat was taken while we were away
      shared = null;
      inStep = false;
      say(FAILED[reason](code));
      render();
    }
    if (!$('friend').open) openDialog();
    showLink();
    $('join-error').textContent = FAILED[reason](code);
  }

  function askAgain() {
    if (link.role === 'host') return startRound();
    wantAgain = true;
    say('Asking your friend for another game.');
    if (inStep) link.send({ t: 'again' });
  }

  /* The dialog shows a new room, a join in progress, or the room in use. */
  function showLink() {
    const role = link.role, status = link.status, playing = mode === 'friend' && !!shared && !!role;
    document.body.classList.toggle('friend', playing);
    $('link').hidden = !playing;
    $('link').dataset.state = $('friend-link').dataset.state = status;
    $('link-text').textContent = $('friend-status').textContent = LINK_TEXT[status] || '';
    $('link-room').textContent = 'Room ' + link.code;

    $('friend-link').hidden = !role;
    $('friend-retry').hidden = !role || (status !== 'lost' && status !== 'offline');
    $('join').querySelector('button').textContent = joinFailed ? 'Try again' : 'Join';
    $('room').hidden = !role || status === 'opening' || (role === 'guest' && !playing);
    $('join').hidden = playing || (role === 'guest' && !joinFailed);
    $('friend-again').hidden = !(playing && phase === 'over' && inStep);
    $('friend-leave').hidden = !playing;
    $('friend-close').textContent = playing ? 'Back to game' : 'Back';
    const last = playing || role === 'guest' ? null : read('localStorage');
    const usable = last && last.state && last.state.phase !== 'over' && Date.now() - last.at < 7 * 864e5;
    $('friend-resume').hidden = !usable;
    if (usable) $('friend-resume').textContent = `Continue your last game (${last.code})`;

    if (!$('room').hidden && $('code').textContent !== link.code) {
      $('code').textContent = link.code;
      $('copy').textContent = 'Copy join link';
      $('qr').textContent = '';
      const code = link.code;
      net.loadQr().then(() => { if (code === link.code) $('qr').replaceChildren(net.qr(joinLink())); }, () => { /* the code alone will do */ });
    }
  }

  const joinLink = () => location.href.replace(/[?#].*$/, '').replace(/index\.html$/, '') + '#join=' + link.code;

  function openDialog() {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    showLink();
    $('friend').showModal();
  }

  // Loads the connection library, then runs `then`. Without it, only this
  // way of playing is affected.
  function withFriendLink(then) {
    const note = $('menu-friend').querySelector('span');
    const no = () => {
      note.textContent = 'Unavailable right now: the connection part did not load';
      if (!document.querySelector('dialog[open]')) openMenu();
    };
    if (!net) return no();
    net.load().then(() => {
      note.textContent = 'Each on your own device';
      then();
    }, no);
  }

  function hostRoom() {
    joinFailed = false;
    $('join-error').textContent = '';
    $('join-code').value = '';
    link.host();
    openDialog();
  }

  function joinRoom(text) {
    const code = net.tidy(text);
    $('join-code').value = code;
    if (!net.isCode(code)) {
      $('join-error').textContent = `A code has ${net.LENGTH} letters and digits, and never uses I, L, O, 0 or 1.`;
      joinFailed = true;
      if (!$('friend').open) openDialog();
      return;
    }
    joinFailed = false;
    $('join-error').textContent = '';
    if (mode === 'friend') abandon();
    link.join(code);
    openDialog();
  }

  // Leave a friend's game and clear the board.
  function abandon() {
    leaveFriend();
    game++;
    mode = 'computer';
    pos = B.start();
    turn = 0;
    phase = 'idle';
    rolled = [];
    left = [];
    history = [];
    showSideOf(turn);
    select(null);
    say('Choose how you want to play.');
    render();
  }

  function resumeRoom(room) {
    leaveFriend();
    joinFailed = false;
    if (room.role === 'host') link.host(room.code, !!room.state);
    else link.join(room.code, !!room.state);
    $('join-code').value = room.role === 'guest' ? room.code : '';
    if (room.state) {
      shared = room.state; // already seen, so no toss
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      show(room.state);
    } else openDialog();
  }

  $('menu-friend').addEventListener('click', () => withFriendLink(() => {
    if (link.role) openDialog();
    else hostRoom();
  }));
  $('link-room').addEventListener('click', openDialog);
  $('join').addEventListener('submit', e => { e.preventDefault(); joinRoom($('join-code').value); });
  $('friend-retry').addEventListener('click', () => {
    const b = $('friend-retry');
    b.disabled = true;
    b.textContent = 'Trying…';
    link.reconnect();
    wait(2500).then(() => {
      b.disabled = false;
      b.textContent = 'Try again now';
    });
  });
  $('friend-resume').addEventListener('click', () => { const r = read('localStorage'); if (r) resumeRoom(r); });
  $('friend-again').addEventListener('click', () => { $('friend').close(); askAgain(); });
  $('friend-leave').addEventListener('click', () => { $('friend').close(); abandon(); openMenu(); });
  $('friend-close').addEventListener('click', closeFriend);
  $('friend').addEventListener('cancel', e => { e.preventDefault(); closeFriend(); });
  function closeFriend() {
    $('friend').close();
    if (mode === 'friend' && shared) return;
    leaveFriend();
    if (mode === 'friend') abandon();
    if (phase === 'idle' || phase === 'over') openMenu();
  }
  $('copy').addEventListener('click', () => {
    const done = t => { $('copy').textContent = t; };
    if (navigator.clipboard) navigator.clipboard.writeText(joinLink()).then(() => done('Link copied'), () => done(joinLink()));
    else done(joinLink());
  });

  function linkInAddress() {
    const m = /^#join=(.+)$/.exec(location.hash);
    if (!m) return null;
    window.history.replaceState(null, '', location.pathname + location.search);
    let text = m[1];
    try { text = decodeURIComponent(text); } catch (e) { /* use it as it is */ }
    return text;
  }
  window.addEventListener('hashchange', () => {
    const code = linkInAddress();
    if (code) withFriendLink(() => joinRoom(code));
  });

  function openMenu() {
    $('menu-cancel').hidden = phase === 'idle' || phase === 'over';
    $('menu').showModal();
  }

  $('new').addEventListener('click', openMenu);
  $('menu-cancel').addEventListener('click', () => $('menu').close());
  $('menu').addEventListener('cancel', e => { if ($('menu-cancel').hidden) e.preventDefault(); });
  $('toss').addEventListener('cancel', e => e.preventDefault());
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.addEventListener('click', () => { $('menu').close(); newGame(b.dataset.mode); });
  }
  $('again').addEventListener('click', () => {
    $('over').close();
    if (mode === 'friend') askAgain();
    else newGame(mode);
  });
  $('over-menu').addEventListener('click', () => { $('over').close(); openMenu(); });

  $('flip-x').addEventListener('click', () => flip(0));
  $('flip-y').addEventListener('click', () => flip(1));
  document.addEventListener('keydown', e => {
    const axis = ['f', 'v'].indexOf(e.key.toLowerCase());
    if (axis < 0 || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!document.querySelector('dialog[open]')) flip(axis);
  });

  upright.addEventListener('change', () => { layOut(); render(); });

  build();
  showSideOf(turn);
  render();
  say('Choose how you want to play.');

  const invited = linkInAddress(), room = net && read('sessionStorage');
  if (invited) withFriendLink(() => joinRoom(invited));
  else if (room) withFriendLink(() => resumeRoom(room));
  else openMenu();
})();
