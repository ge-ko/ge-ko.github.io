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

  const isComputer = p => mode === 'computer' && p === 1;
  const name = p => (mode === 'computer' ? ['You', 'Computer'] : ['Light', 'Dark'])[p];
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
   * Top to bottom follows the turn, so each player sees it from their side.
   * Left to right is each player's own choice, remembered per kind of game. */

  const STORE = 'backgammon.flip';
  const flips = { computer: [false, false], two: [false, false] };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    for (const m in flips) if (Array.isArray(saved[m])) flips[m] = [0, 1].map(p => saved[m][p] === true);
  } catch (e) { /* storage blocked or unreadable: start with the defaults */ }

  let flipX = false, flipY = false;

  function showSideOf(p) {
    flipX = flips[mode][p];
    flipY = p === 1;
    layOut();
  }

  function flip() {
    flipX = !flipX;
    if (phase !== 'idle' && phase !== 'over') {
      flips[mode][turn] = flipX;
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
    for (const f of fixed) f();
    $('flip').setAttribute('aria-pressed', String(flipX));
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
      fixedBox(TRAY_U, pl === 0 ? V - EDGE - DEEP : EDGE, TRAY_W, DEEP, { class: 'well', rx: 4 }, svg);
      return fixedText(TRAY_U + TRAY_W / 2, pl === 0 ? V - EDGE / 2 : EDGE / 2);
    });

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

  const choosing = () => phase === 'move' && !isComputer(turn);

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
    const human = !isComputer(turn);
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
    } else if (rollNow) {
      say(`${name(p)}’s turn.`);
      roll();
    } else {
      say(lead + (mode === 'computer' ? 'Your turn. Roll the dice.' : `${name(p)}’s turn. Roll the dice.`));
      render();
    }
  }

  async function passSoon() {
    const g = game;
    await wait(2000);
    if (g === game) beginTurn(1 - turn, 'Computer had no move.');
  }

  async function roll() {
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
    const thrown = a === b ? `double ${a}s` : `${Math.max(a, b)} and ${Math.min(a, b)}`;
    if (!B.legalSteps(pos, turn, left).length) {
      phase = 'pass';
      say(`${says(turn, 'threw', 'threw')} ${thrown}, but there is no legal move.`);
      render();
      if (isComputer(turn)) passSoon();
      return;
    }
    phase = 'move';
    if (isComputer(turn)) {
      say(`Computer threw ${thrown}.`);
      render();
      playComputer(thrown);
    } else {
      afterStep(`${says(turn, 'threw', 'threw')} ${thrown}.`);
    }
  }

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
    beginTurn(0, `Computer played ${thrown}${hit ? ' and hit you' : ''}.`);
  }

  function apply(m) {
    pos = B.step(pos, turn, m.from, m.die);
    left = B.without(left, m.die);
  }

  function won() {
    if (pos[turn][B.OFF] < 15) return false;
    phase = 'over';
    const g = game, text = says(turn, 'win!', 'wins!');
    say(text);
    render();
    $('over-title').textContent = text;
    $('over-disc').className = 'disc ' + COLOR[turn];
    wait(700).then(() => { if (g === game && !$('menu').open) $('over').showModal(); });
    return true;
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
      if (won()) return;
      afterStep(hit ? 'Hit!' : '');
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
    if (isComputer(turn)) return;
    if (phase === 'roll') roll();
    else if (phase === 'done' || phase === 'pass') {
      left = [];
      beginTurn(1 - turn, '', true);
    }
  });

  undoBtn.addEventListener('click', () => {
    if (!history.length || isComputer(turn)) return;
    ({ pos, left } = history.pop());
    afterStep('Move undone.');
  });

  /* ---------- Starting and ending games ---------- */

  async function newGame(newMode) {
    const g = ++game;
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
    const title = $('toss-title'), go = $('toss-go'), coin = $('coin');
    title.textContent = '';
    go.disabled = true;
    $('toss').showModal();
    const end = `rotateY(${1440 + first * 180}deg)`;
    coin.style.transform = end;
    if (!calm.matches && coin.animate) {
      coin.animate([{ transform: 'rotateY(0)' }, { transform: end }], { duration: 1400, easing: 'cubic-bezier(.2,.7,.3,1)' });
      await wait(1400);
      if (g !== game) return;
    }
    title.textContent = says(first, 'throw first', 'throws first');
    go.disabled = false;
    go.focus();
    go.onclick = () => {
      $('toss').close();
      beginTurn(first, says(first, 'throw first.', 'throws first.'));
    };
  }

  function openMenu() {
    $('menu-cancel').hidden = game === 0 || phase === 'over';
    $('menu').showModal();
  }

  $('new').addEventListener('click', openMenu);
  $('menu-cancel').addEventListener('click', () => $('menu').close());
  $('menu').addEventListener('cancel', e => { if ($('menu-cancel').hidden) e.preventDefault(); });
  $('toss').addEventListener('cancel', e => e.preventDefault());
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.addEventListener('click', () => { $('menu').close(); newGame(b.dataset.mode); });
  }
  $('again').addEventListener('click', () => { $('over').close(); newGame(mode); });
  $('over-menu').addEventListener('click', () => { $('over').close(); openMenu(); });

  $('flip').addEventListener('click', flip);
  document.addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'f' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!document.querySelector('dialog[open]')) flip();
  });

  upright.addEventListener('change', () => { layOut(); render(); });

  build();
  showSideOf(turn);
  render();
  say('Choose how you want to play.');
  openMenu();
})();
