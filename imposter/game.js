(function () {
  'use strict';
  const G = window.Imposter, Net = window.RoomLink;
  const $ = id => document.getElementById(id);
  const app = $('app'), live = $('live');
  const SHOW = 6000;                // how long a secret stays on the screen
  const STORE = 'imposter.game', KEEP = 12 * 3600e3;

  let screen = 'home';              // which screen before a game: home | own | host | join | setup
  let mode = null;                  // null | local | host | guest
  let game = null;                  // the game itself (shared phone, or the host's)
  let myId = null, myName = '', token = '';
  let seen = null;                  // a guest's latest view of the game
  let tokens = {};                  // host: player id -> the phone that plays for it
  let error = '', busy = false, typedCode = '';

  /* ---------- Building screens ---------- */

  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const k in props || {}) {
      if (k === 'on') e.addEventListener('click', props.on);
      else if (k === 'class') e.className = props[k];
      else if (props[k] === true) e.setAttribute(k, '');
      else if (props[k] !== false && props[k] != null) e.setAttribute(k, props[k]);
    }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return e;
  }
  const button = (id, label, on, cls, more) => el('button', Object.assign({ type: 'button', id, on, class: cls }, more), label);
  const p = (text, cls) => el('p', { class: cls }, text);
  const errorLine = () => el('p', { class: 'error', id: 'error', role: 'alert' }, error);

  let shownKey = '';
  /* Put a screen up. The same key means the same screen with fresh facts, so
   * what someone is typing and where they are stays put. */
  function paint(key, where, title, body, actions, announce) {
    const same = key === shownKey, active = document.activeElement;
    const kept = {}, focus = same && active && app.contains(active) ? active.id : '';
    if (same) for (const i of app.querySelectorAll('input[id]')) kept[i.id] = [i.value, i.selectionStart];
    const heading = el('h1', { tabindex: '-1' }, title);
    app.replaceChildren(heading, ...body.filter(Boolean), el('div', { class: 'actions' }, ...actions));
    for (const id in kept) if ($(id)) $(id).value = kept[id][0];
    if (focus && $(focus)) {
      $(focus).focus({ preventScroll: true });
      if (kept[focus] && $(focus).setSelectionRange) $(focus).setSelectionRange(kept[focus][1], kept[focus][1]);
    }
    $('where').textContent = where || '';
    if (same) return;
    shownKey = key;
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
    live.textContent = announce || title;
  }

  /* ---------- The secret card ---------- */

  let open = false, looked = false, hideTimer = 0, openedAt = 0;
  function hide() {
    clearTimeout(hideTimer);
    if (!open) return;
    open = false;
    render();
  }
  function reveal() {
    open = looked = true;
    openedAt = Date.now();
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, SHOW);
    render();
  }
  function forgetCard() {
    clearTimeout(hideTimer);
    open = looked = false;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });

  function secret(card, owner) {
    if (!open) {
      return button('card', [el('strong', {}, looked ? 'Hidden' : 'Tap to reveal'),
        el('span', {}, looked ? 'Tap to look again' : owner ? `Only ${owner} should look` : 'Make sure nobody else can see')], reveal, 'card');
    }
    const lines = card.imposter
      ? [el('strong', {}, 'You are the imposter'), el('span', {}, card.category ? `Category: ${card.category}` : 'No hint this time. Good luck!')]
      : [el('strong', {}, card.word), el('span', {}, `Category: ${card.category}`)];
    const bar = el('i', { 'aria-hidden': 'true', style: `animation-duration:${SHOW}ms;animation-delay:${openedAt - Date.now()}ms` });
    return button('card', [...lines, el('span', {}, 'Tap to hide'), bar], hide, 'card open');
  }

  /* ---------- Keeping the game through a reload ---------- */

  function save() {
    if (!mode) return;
    const text = JSON.stringify({ mode, code: link ? link.code : '', game: mode === 'guest' ? null : game, myId, myName, token, tokens, at: Date.now() });
    try {
      sessionStorage.setItem(STORE, text); // this tab, after a reload
      localStorage.setItem(STORE, text);   // "Carry on", after closing it
    } catch (e) { /* storage blocked: the game just can't outlive the page */ }
  }
  function load(store) {
    try {
      const s = JSON.parse(window[store].getItem(STORE));
      if (s && Date.now() - s.at < KEEP && ((s.mode === 'local' && s.game) ||
        ((s.mode === 'guest' || (s.mode === 'host' && s.game)) && Net.isCode(s.code)))) return s;
    } catch (e) { /* nothing usable */ }
    return null;
  }
  function forget() {
    try { sessionStorage.removeItem(STORE); localStorage.removeItem(STORE); } catch (e) { /* nothing kept */ }
  }

  function resume(s) {
    ({ mode, game, myId, myName, token } = s);
    tokens = s.tokens || {};
    seen = null;
    forgetCard();
    error = '';
    if (mode === 'local') return render();
    withNet(() => {
      if (mode === 'host') link.host(s.code, true);
      else link.join(s.code, true);
      save();
      render();
    });
  }

  function quit() {
    if (mode === 'host') for (const pl of game.players) link.sendTo(pl.id, { t: 'no', why: 'ended' });
    const wasRoom = mode === 'host' || mode === 'guest';
    mode = game = seen = null;
    tokens = {};
    myId = null;
    screen = 'home';
    error = '';
    forget();
    forgetCard();
    if (wasRoom) setTimeout(() => { if (!mode) link.leave(); }, 300); // let the last word out
    render();
  }

  /* ---------- Rooms ---------- */

  const link = Net.create({ status: linkStatus, fail: joinFailed, open: hello, message: heard, gone: () => changed() });
  const NO = {
    taken: () => `Someone called ${myName} is already in that room. Pick another name, or if that’s you on another phone, wait ten seconds and try again.`,
    full: () => 'That room already has 12 players.',
    name: () => 'Type your name first.',
    removed: () => 'The host took you out of the game.',
    ended: () => 'The host has ended the game.',
    missing: () => `No room found with the code ${typedCode}. Check it, and make sure the host’s page is open.`,
    offline: () => 'Can’t reach the connection service. Check your internet connection and try again.',
    blocked: () => 'The room was found, but the phones couldn’t connect directly. Try putting them all on the same Wi-Fi.'
  };

  function linkStatus(status) {
    if (mode === 'host' && status === 'open') save(); // the code is ours now
    render();
  }

  function withNet(then) {
    busy = true;
    render();
    Net.load().then(() => { busy = false; then(); }, () => {
      busy = false;
      mode = game = null;
      screen = 'own';
      error = 'Rooms aren’t available right now: the connection part didn’t load. You can still pass one phone round.';
      render();
    });
  }

  function hostRoom(name) {
    myName = G.tidy(name);
    if (!myName) return complain(NO.name());
    withNet(() => {
      game = G.create();
      myId = G.add(game, myName);
      tokens = {};
      mode = 'host';
      error = '';
      link.host();
      render();
    });
  }

  function joinRoom(name, code) {
    myName = G.tidy(name);
    typedCode = Net.tidy(code);
    if (!Net.isCode(typedCode)) return complain('A room code has 6 letters and digits, and never uses I, L, O, 0 or 1.');
    if (!myName) return complain(NO.name());
    withNet(() => {
      const old = load('localStorage');
      token = old && old.mode === 'guest' && old.code === typedCode ? old.token : Net.randomText(16);
      mode = 'guest';
      seen = null;
      myId = null;
      error = '';
      link.join(typedCode);
      render();
    });
  }

  function complain(text) {
    error = text;
    render();
  }

  function joinFailed(why) {
    typedCode = link.code || typedCode;
    mode = seen = null;
    forget();
    forgetCard();
    screen = 'join';
    complain((NO[why] || NO.blocked)());
  }

  // Guest: say who we are, every time the channel opens.
  function hello() { link.send({ t: 'join', name: myName, token }); }

  function heard(d, from, channel) {
    if (mode === 'guest') {
      if (d.t === 'no') {
        link.leave();
        joinFailed(d.why);
      } else if (d.t === 'view' && d.view && typeof d.view === 'object') {
        const v = d.view;
        if (!seen || seen.round !== v.round || (seen.phase !== v.phase && v.phase !== 'clues')) forgetCard();
        seen = v;
        myId = v.me;
        const mine = v.players.find(x => x.id === v.me);
        if (mine) myName = mine.name;
        history.replaceState(null, '', location.pathname);
        save();
        render();
      }
    } else if (mode === 'host') {
      if (d.t === 'join') welcome(d, channel);
      else if (d.t === 'leave' && from !== null) {
        if (G.remove(game, from)) delete tokens[from];
        link.dismiss(channel);
        changed();
      } else if (from !== null && d.round === game.round && act(d, from)) changed();
    }
  }

  /* Host: someone at the door. The same phone, or the same name while its old
   * phone is away, gets its old seat back. */
  function welcome(d, channel) {
    const key = String(d.token || ''), name = G.tidy(d.name), holder = G.byName(game, name);
    let id = Number(Object.keys(tokens).find(k => key && tokens[k] === key)) || null;
    if (id && !G.byId(game, id)) id = null;
    if (!id) {
      if (!name) return link.dismiss(channel, { t: 'no', why: 'name' });
      if (holder) {
        if (holder.id === myId || link.online(holder.id)) return link.dismiss(channel, { t: 'no', why: 'taken' });
        id = holder.id;
      } else {
        id = G.add(game, name);
        if (!id) return link.dismiss(channel, { t: 'no', why: 'full' });
      }
    } else if (game.phase === 'lobby') G.rename(game, id, name);
    tokens[id] = key;
    link.bind(channel, id);
    changed();
  }

  // What a guest may do, always as themselves.
  function act(d, id) {
    if (d.t === 'ready') return G.ready(game, id);
    if (d.t === 'said') return G.speaker(game) === id && G.said(game, d.turn);
    if (d.t === 'vote') return G.vote(game, id, d.target);
    if (d.t === 'guess') return G.guess(game, id, d.text);
    return false;
  }

  const isOn = id => mode === 'local' || id === myId || link.online(id);

  function viewOf(id) {
    const v = G.view(game, id);
    v.host = myId;
    for (const x of v.players) x.on = isOn(x.id);
    return v;
  }

  // The game changed here: keep it, tell everyone, redraw.
  let lastPhase = '';
  function changed() {
    if (!game) return;
    const now = game.round + game.phase;
    if (now !== lastPhase && game.phase !== 'clues') forgetCard();
    lastPhase = now;
    save();
    if (mode === 'host') for (const pl of game.players) if (pl.id !== myId) link.sendTo(pl.id, { t: 'view', view: viewOf(pl.id) });
    render();
  }
  const doing = f => () => { if (f() !== false) changed(); };

  // My own move, whether I hold the game or not.
  function mine(d) {
    if (mode === 'host') { if (act(d, myId)) changed(); }
    else link.send(Object.assign({ round: seen.round }, d));
  }

  /* ---------- Screens before a game ---------- */

  function home() {
    const old = load('localStorage');
    paint('home', '', 'Imposter', [
      p('Everyone knows the secret word, except one of you. Find out who’s bluffing.', 'soft'),
      button('pick-own', [el('b', {}, 'Everyone on their own phone'), el('span', {}, 'Start a room and let the others join')], () => go('own'), 'choice'),
      button('pick-one', [el('b', {}, 'One phone, pass it round'), el('span', {}, 'No connection needed')], startLocal, 'choice')
    ], [old && button('resume', old.mode === 'local' ? 'Carry on with your last game' : `Carry on in room ${old.code}`, () => resume(old))]);
  }

  function go(to) {
    screen = to;
    error = '';
    render();
  }

  function startLocal() {
    mode = 'local';
    game = G.create();
    myId = null;
    for (let i = 0; i < 3; i++) G.add(game, `Player ${i + 1}`);
    changed();
  }

  const nameField = () => el('label', {}, 'Your name', el('input', { id: 'name', maxlength: G.NAME, autocomplete: 'given-name', value: myName }));
  const field = id => ($(id) ? $(id).value : '');
  const onEnter = (id, then) => { if ($(id)) $(id).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); then(); } }; };

  function before() {
    if (busy) return paint('busy', '', 'One moment…', [], []);
    if (screen === 'own') {
      return paint('own', '', 'Everyone on their own phone', [
        errorLine(),
        button('to-host', [el('b', {}, 'Start a room'), el('span', {}, 'You get a code for the others')], () => go('host'), 'choice'),
        button('to-join', [el('b', {}, 'Join a room'), el('span', {}, 'Someone has given you a code')], () => go('join'), 'choice')
      ], [button('back', 'Back', () => go('home'))]);
    }
    if (screen === 'host') {
      const start = () => hostRoom(field('name'));
      paint('host', '', 'Start a room', [nameField(), errorLine(),
        p('Keep this page open while you play: your phone runs the game for everyone.', 'soft')],
      [button('start-room', 'Start the room', start, 'main'), button('back', 'Back', () => go('own'))]);
      return onEnter('name', start);
    }
    if (screen === 'join') {
      const join = () => joinRoom(field('name'), field('code'));
      paint('join', '', 'Join a room', [
        el('label', {}, 'Room code', el('input', { id: 'code', maxlength: 10, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: '6 characters', value: typedCode })),
        nameField(), errorLine()
      ], [button('join', 'Join', join, 'main'), button('back', 'Back', () => go('own'))]);
      onEnter('code', () => $('name').focus());
      return onEnter('name', join);
    }
    home();
  }

  /* ---------- Settings, shared by both ways to play ---------- */

  function settings() {
    const pick = (key, label, values, off) => el('div', { class: 'pick', role: 'group', 'aria-label': label }, values.map(n =>
      button(`${key}-${n}`, String(n), doing(() => G.set(game, key, n)), '', { 'aria-pressed': String((key === 'imposterCount' ? G.impostersNow(game) : game[key]) === n), disabled: off && off(n) })));
    const few = game.players.length < G.TWO_FROM;
    return el('div', { style: 'display:grid;gap:12px' },
      el('h2', {}, 'Settings'),
      el('div', { class: 'setting' }, el('div', {}, 'Imposters', el('small', {}, few ? 'Two from 6 players' : 'One or two')), pick('imposterCount', 'Imposters', [1, 2], n => n === 2 && few)),
      el('div', { class: 'setting' }, el('div', { id: 'hint-label' }, 'Category hint', el('small', {}, 'The imposter sees the category')),
        button('hint', '', doing(() => G.set(game, 'hint', !game.hint)), 'switch', { role: 'switch', 'aria-checked': String(game.hint), 'aria-labelledby': 'hint-label' })),
      el('div', { class: 'setting' }, el('div', {}, 'Clue rounds', el('small', {}, 'One word each per round')), pick('clueRounds', 'Clue rounds', [1, 2, 3])));
  }

  function startRound() {
    if (!G.deal(game)) return false;
    error = '';
  }

  /* ---------- Shared pieces of a round ---------- */

  const nameIn = (v, id) => (v.players.find(x => x.id === id) || { name: 'Someone' }).name;
  const named = (v, ids) => ids.map(id => nameIn(v, id)).join(' and ');

  function orderList(v) {
    const n = v.order.length, at = v.turn % n;
    return el('ol', { class: 'list' }, v.order.map((id, i) => el('li', { class: i === at ? 'now' : i < at ? 'past' : '', 'aria-current': i === at ? 'step' : null },
      el('span', {}, `${i + 1}. ${nameIn(v, id)}${id === v.me ? ' (you)' : ''}`), el('small', {}, i === at ? 'Speaking' : i < at ? 'Done' : ''))));
  }
  const lap = v => `Clue round ${Math.floor(v.turn / v.order.length) + 1} of ${v.clueRounds}`;

  let choice = null, choiceFor = '';
  function ballot(v, voter, cast) {
    const key = `${v.round}-${voter}`;
    if (choiceFor !== key) { choiceFor = key; choice = null; }
    return {
      list: el('div', { class: 'suspects', role: 'group', 'aria-label': 'Suspects' }, v.order.filter(id => id !== voter).map(id =>
        button(`suspect-${id}`, nameIn(v, id), () => { choice = id; render(); }, '', { 'aria-pressed': String(choice === id) }))),
      confirm: button('cast', choice ? `Vote for ${nameIn(v, choice)}` : 'Pick a suspect', () => { const c = choice; choice = null; cast(c); }, 'main', { disabled: !choice })
    };
  }

  function result(v) {
    const r = v.result, two = r.imposters.length > 1, out = v.ejected;
    const how = r.tie ? 'The vote was tied, so nobody was out.'
      : !r.imposters.includes(out) ? `${nameIn(v, out)} was voted out, but wasn’t ${two ? 'an' : 'the'} imposter.`
        : r.guessRight ? `${nameIn(v, out)} was caught, but guessed the word${r.guess ? `: “${r.guess}”` : ''}.`
          : `${nameIn(v, out)} was caught, and ${r.guess ? `guessed “${r.guess}”` : 'didn’t get the word'}.`;
    const board = v.players.slice().sort((a, b) => b.score - a.score);
    return {
      title: r.winner === 'imposter' ? (two ? 'The imposters win!' : 'The imposter wins!') : 'The crew wins!',
      body: [
        p(how),
        el('div', { class: 'word' }, 'The word was', el('strong', { id: 'the-word' }, r.word), el('span', { class: 'soft' }, r.category)),
        el('p', {}, two ? 'The imposters were ' : 'The imposter was ', el('span', { class: 'imposter', id: 'the-imposter' }, named(v, r.imposters))),
        el('h2', {}, 'Votes'),
        el('ul', { class: 'list', id: 'votes' }, v.order.map(id => el('li', {}, el('span', {}, nameIn(v, id)),
          el('span', { class: r.imposters.includes(r.votes[id]) ? 'imposter' : '' }, r.votes[id] ? `→ ${nameIn(v, r.votes[id])}` : 'No vote')))),
        el('h2', {}, 'Scores'),
        el('ol', { class: 'list', id: 'scores' }, board.map(x => el('li', {}, el('span', {}, x.name + (x.id === v.me ? ' (you)' : '')),
          r.gains[x.id] ? el('span', { class: 'gain' }, `+${r.gains[x.id]}`) : null, el('span', { class: 'points' }, String(x.score)))))
      ]
    };
  }

  /* ---------- One phone, passed round ---------- */

  let holding = null; // who has the phone in their hands, once they say so

  function local() {
    const v = G.view(game, null), where = game.phase === 'lobby' ? '' : `Round ${game.round}`;
    if (game.phase === 'lobby') return localSetup();

    if (game.phase === 'deal') {
      const id = game.order.find(x => !game.ready.includes(x)), who = nameIn(v, id), next = game.order[game.order.indexOf(id) + 1];
      if (holding !== `deal${id}`) {
        return paint(`pass-deal-${game.round}-${id}`, where, `Pass the phone to ${who}`, [p('Nobody else should look at the next screen.', 'soft')],
          [button('mine', `I’m ${who}`, () => { holding = `deal${id}`; forgetCard(); render(); }, 'main')]);
      }
      return paint(`deal-${game.round}-${id}`, where, `${who}, this is yours`, [secret(G.view(game, id).card, who)],
        [button('done', next ? `Hide it and pass to ${nameIn(v, next)}` : 'Hide it and start the clues', doing(() => { forgetCard(); return G.ready(game, id); }), 'main', { disabled: !looked })]);
    }

    if (game.phase === 'clues') {
      const turn = game.turn, next = turn + 1 < G.turns(game) ? game.order[(turn + 1) % game.order.length] : null;
      return paint(`clues-${game.round}-${turn}`, where, `${nameIn(v, v.speaker)}, say one word`, [p(lap(v), 'soft'), orderList(v)],
        [button('said', next ? `Next: ${nameIn(v, next)}` : 'Go to the vote', doing(() => G.said(game, turn)), 'main')], `${lap(v)}. ${nameIn(v, v.speaker)}’s turn.`);
    }

    if (game.phase === 'vote') {
      const id = game.order.find(x => !game.votes[x]), who = nameIn(v, id), first = !Object.keys(game.votes).length;
      if (holding !== `vote${id}`) {
        return paint(`pass-vote-${game.round}-${id}`, where, first ? `Talk it over, then pass the phone to ${who}` : `Pass the phone to ${who}`,
          [p('Each of you votes in secret.', 'soft')], [button('mine', `I’m ${who}`, () => { holding = `vote${id}`; render(); }, 'main')], 'Time to vote.');
      }
      const b = ballot(v, id, target => { if (G.vote(game, id, target)) changed(); });
      return paint(`vote-${game.round}-${id}`, where, `${who}, who’s the imposter?`, [b.list], [b.confirm]);
    }

    if (game.phase === 'guess') {
      const who = nameIn(v, game.ejected), send = () => { if (G.guess(game, game.ejected, field('guess'))) changed(); };
      paint(`guess-${game.round}`, where, `${who} was ${game.imposters.length > 1 ? 'an' : 'the'} imposter!`,
        [p(`One guess at the word, ${who}. Type it, or say it out loud and let the others decide.`), guessField()],
        [button('send-guess', 'Guess', send, 'main'), aloud()]);
      return onEnter('guess', send);
    }

    const r = result(v);
    paint(`reveal-${game.round}`, where, r.title, r.body, [
      button('next-round', 'Next round', doing(() => { holding = null; return startRound(); }), 'main'),
      el('div', { class: 'pair' }, button('change', 'Players and settings', doing(() => G.toLobby(game))), button('end', 'End game', quit))
    ]);
  }

  const guessField = () => el('label', {}, 'Your guess', el('input', { id: 'guess', maxlength: 40, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }));
  const aloud = () => el('div', { class: 'pair' }, button('right', 'Correct', doing(() => G.judge(game, true))), button('wrong', 'Not quite', doing(() => G.judge(game, false))));

  function localSetup() {
    const rows = game.players.map((x, i) => el('li', { class: 'edit' },
      el('input', { id: `player-${x.id}`, value: x.name, maxlength: G.NAME, autocomplete: 'off', 'aria-label': `Player ${i + 1}` }),
      button(`remove-${x.id}`, 'Remove', () => { takeNames(true); G.remove(game, x.id); changed(); }, '', { disabled: game.players.length <= G.MIN, 'aria-label': `Remove player ${i + 1}` })));
    const add = () => {
      takeNames(true);
      let n = game.players.length + 1;
      while (G.byName(game, `Player ${n}`)) n++;
      const id = G.add(game, `Player ${n}`);
      changed();
      if (id) { $(`player-${id}`).focus(); $(`player-${id}`).select(); }
    };
    paint('setup', '', game.round ? 'Players and settings' : 'Who’s playing?', [
      el('ul', { class: 'list' }, rows),
      button('add', 'Add a player', add, '', { disabled: game.players.length >= G.MAX }),
      settings(), errorLine()
    ], [
      button('start', game.round ? 'Next round' : 'Start', () => { if (takeNames() && startRound() !== false) { holding = null; changed(); } }, 'main'),
      button('end', game.round ? 'End game' : 'Back', quit)
    ]);
    for (const x of game.players) {
      const i = $(`player-${x.id}`);
      i.onfocus = () => { if (/^Player \d+$/.test(i.value)) i.select(); };
      i.onchange = () => { takeNames(true); error = $('error').textContent = ''; };
    }
  }

  // Read the names off the setup screen. Quietly: leave out any that won't do yet.
  function takeNames(quietly) {
    const typed = game.players.map(x => ({ x, name: G.tidy(field(`player-${x.id}`)) }));
    const all = typed.map(t => t.name.toLowerCase());
    const twice = typed.find((t, i) => t.name && all.indexOf(all[i]) !== i);
    if (!quietly) {
      if (typed.some(t => !t.name)) { complain('Everyone needs a name.'); return false; }
      if (twice) { complain(`Two players are called ${twice.name}. Give one a different name.`); return false; }
      typed.forEach(t => { t.x.name = t.name; }); // all at once, so two can swap
    } else typed.forEach(t => G.rename(game, t.x.id, t.name));
    save();
    return true;
  }

  /* ---------- Rooms: the same screens for host and guests ---------- */

  function room() {
    const host = mode === 'host';
    if (!host && link.status === 'lost') return lost();
    const v = host ? viewOf(myId) : seen;
    if (!v) {
      return paint('joining', '', 'Joining the room…', [p(`Room ${link.code}`, 'soft')], [button('leave', 'Cancel', quit)]);
    }
    const hostName = nameIn(v, v.host);
    const where = `Room ${link.code}` + (v.round && v.phase !== 'lobby' ? `, round ${v.round}` : '');
    const offline = host && link.status !== 'open'
      ? p(link.status === 'opening' ? 'Getting the room ready…' : 'Can’t reach the connection service. New players can’t join just now; anyone already connected can carry on. Trying again…', 'note') : null;
    if (v.phase === 'lobby') return lobby(v, host, where, offline, hostName);
    if (v.phase === 'reveal') return roomReveal(v, host, where, offline, hostName);
    if (!v.order.includes(v.me)) {
      return paint(`wait-${v.round}`, where, 'You’re in from the next round', [p('A round is under way. Sit tight and listen in.', 'soft'), offline], [button('leave', 'Leave', leaveRoom)]);
    }

    const away = v.order.filter(id => !v.players.find(x => x.id === id && x.on));
    const awayNote = away.length ? p(`${named(v, away)} ${away.length > 1 ? 'have' : 'has'} lost connection. They can rejoin with the same name.`, 'note') : null;

    if (v.phase === 'deal') {
      const done = v.ready.includes(v.me), left = v.order.filter(id => !v.ready.includes(id));
      if (!done) {
        return paint(`deal-${v.round}`, where, 'Here’s your word', [secret(v.card), awayNote, offline],
          [button('done', 'I’ve got it', () => { forgetCard(); mine({ t: 'ready' }); }, 'main', { disabled: !looked })], `Round ${v.round}. Your word is ready to look at.`);
      }
      return paint(`dealt-${v.round}`, where, 'Waiting for the others', [p(`Still looking: ${left.map(id => nameIn(v, id)).join(', ')}`, 'soft'), awayNote, offline],
        [host && button('go-on', 'Start the clues anyway', doing(() => G.startClues(game)))]);
    }

    if (v.phase === 'clues') {
      const me = v.speaker === v.me, turn = v.turn;
      return paint(`clues-${v.round}-${turn}`, where, me ? 'Your turn: say one word' : `${nameIn(v, v.speaker)} is speaking`,
        [p(lap(v), 'soft'), orderList(v), peek(v), awayNote, offline],
        [me && button('said', 'I’ve said it', () => mine({ t: 'said', turn }), 'main'),
          host && !me && button('skip', `${nameIn(v, v.speaker)} is done`, doing(() => G.said(game, turn)))],
        `${lap(v)}. ${me ? 'Your turn. Say one word.' : `${nameIn(v, v.speaker)}’s turn.`}`);
    }

    if (v.phase === 'vote') {
      const waiting = v.order.filter(id => !v.voted.includes(id));
      const close = host && waiting.length && waiting.every(id => away.includes(id))
        ? button('close-vote', 'Count the votes without them', doing(() => G.countVotes(game))) : null;
      if (!v.myVote) {
        const b = ballot(v, v.me, target => mine({ t: 'vote', target }));
        return paint(`vote-${v.round}`, where, 'Who’s the imposter?', [p('Talk it over, then vote.', 'soft'), b.list, awayNote, offline], [b.confirm], 'Time to vote. Who’s the imposter?');
      }
      return paint(`voted-${v.round}`, where, 'Vote sent', [p(`You voted for ${nameIn(v, v.myVote)}.`), p(`Still to vote: ${waiting.map(id => nameIn(v, id)).join(', ')}`, 'soft'), awayNote, offline], [close]);
    }

    // guess
    const who = nameIn(v, v.ejected), title = `${v.ejected === v.me ? 'You were' : `${who} was`} caught!`;
    const judge = host ? [p(`If ${v.ejected === v.me ? 'you say' : `${who} says`} it out loud, tap what the others decide:`, 'soft'), aloud()] : [];
    if (v.ejected === v.me) {
      const send = () => mine({ t: 'guess', text: field('guess') });
      paint(`guess-${v.round}`, where, title, [p('One guess at the word. Type it here, or say it out loud.'), guessField(), offline], [button('send-guess', 'Guess', send, 'main'), ...judge]);
      return onEnter('guess', send);
    }
    paint(`guess-${v.round}`, where, title, [p(`${who} was ${v.imposterCount > 1 ? 'an' : 'the'} imposter, and gets one guess at the word.`), awayNote, offline], judge);
  }

  // A second look at your own word during the clues.
  function peek(v) {
    if (open) return secret(v.card);
    return button('peek', 'Look at my word again', reveal);
  }

  function lobby(v, host, where, offline, hostName) {
    const list = el('ul', { class: 'list', id: 'people' }, v.players.map(x => el('li', {}, el('span', {}, x.name + (x.id === v.me ? ' (you)' : '')),
      el('small', {}, !x.on ? 'Offline' : x.id === v.host ? 'Host' : ''), v.round ? el('span', { class: 'points' }, String(x.score)) : null,
      host && x.id !== myId ? removeButton(x) : null)));
    if (!host) {
      return paint('lobby', where, 'You’re in', [p(`Waiting for ${hostName} to start.`, 'soft'), el('h2', {}, `Players (${v.players.length})`), list], [button('leave', 'Leave', leaveRoom)]);
    }
    const short = G.MIN - v.players.length;
    paint('lobby', '', 'Your room', [
      offline,
      link.status === 'opening' ? null : el('div', { class: 'room' }, el('span', { class: 'soft' }, 'Room code'), el('strong', { id: 'room-code' }, link.code), qrBox(),
        el('span', { class: 'soft' }, 'Scan this, or go to the game and type the code.'), button('copy', copied ? 'Link copied' : 'Copy join link', copyLink)),
      el('h2', {}, `Players (${v.players.length})`), list, settings(), errorLine()
    ], [
      button('start', short > 0 ? `Waiting for ${short} more player${short > 1 ? 's' : ''}` : v.round ? 'Next round' : 'Start the game', doing(startRound), 'main', { disabled: short > 0 }),
      button('end', 'Close the room', quit)
    ], `Your room is open. The code is ${link.code.split('').join(' ')}.`);
  }

  const removeButton = x => button(`remove-${x.id}`, 'Remove', () => {
    link.dismissPlayer(x.id, { t: 'no', why: 'removed' });
    delete tokens[x.id];
    G.remove(game, x.id);
    changed();
  }, '', { 'aria-label': `Remove ${x.name}` });

  function roomReveal(v, host, where, offline, hostName) {
    const r = result(v), out = v.players.filter(x => !x.on);
    const gone = out.map(x => el('div', { class: 'setting note' }, el('span', {}, `${x.name} is offline.`), host ? removeButton(x) : null));
    const few = v.players.length < G.MIN;
    paint(`reveal-${v.round}`, where, r.title, [...r.body, ...gone, offline, !host && p(`Waiting for ${hostName} to start the next round.`, 'soft')], host ? [
      button('next-round', few ? 'You need 3 players' : 'Next round', doing(startRound), 'main', { disabled: few }),
      el('div', { class: 'pair' }, button('change', 'Room and settings', doing(() => G.toLobby(game))), button('end', 'End game', quit))
    ] : [button('leave', 'Leave', leaveRoom)]);
  }

  function lost() {
    const hostName = seen ? nameIn(seen, seen.host) : 'The host';
    forgetCard();
    paint('lost', `Room ${link.code}`, seen ? `Lost touch with ${hostName}’s phone` : 'Lost touch with the host’s phone', [
      p(`${hostName}’s phone runs the game, so it’s paused. Ask them to open the game page again and choose “Carry on”.`),
      p('This phone keeps trying, and you’ll go straight back to your place. If it’s your own signal that dropped, check your Wi-Fi.', 'soft')
    ], [button('retry', 'Try again now', () => link.reconnect(), 'main'), button('leave', 'Leave', quit)], `Lost touch with the host’s phone. The game is paused.`);
  }

  function leaveRoom() {
    link.send({ t: 'leave' });
    quit();
  }

  const joinLink = () => location.origin + location.pathname.replace(/index\.html$/, '') + '?code=' + link.code;
  let qr = null, qrFor = '', copied = false;
  function qrBox() {
    const box = el('div', { id: 'qr' });
    if (qrFor === link.code && qr) box.append(qr);
    else {
      const code = qrFor = link.code;
      qr = null;
      copied = false;
      Net.loadQr().then(() => { if (code === link.code) { qr = Net.qr(joinLink(), 'QR code with the link to join'); render(); } }, () => { /* the code alone will do */ });
    }
    return box;
  }
  function copyLink() {
    const show = () => { $('copy').textContent = joinLink(); };
    if (navigator.clipboard) navigator.clipboard.writeText(joinLink()).then(() => { copied = true; render(); }, show);
    else show();
  }

  /* ---------- Everything else ---------- */

  // Sleeping phones drop out of the room, so ask to stay awake during a game.
  let awake = null;
  function stayAwake() {
    if (!mode || document.hidden || awake || !navigator.wakeLock) return;
    awake = navigator.wakeLock.request('screen').then(w => { w.addEventListener('release', () => { awake = null; }); }, () => { awake = null; });
  }

  function render() {
    if (busy || !mode) before();
    else if (mode === 'local') local();
    else room();
    stayAwake();
  }
  document.addEventListener('visibilitychange', stayAwake);

  $('rules-open').addEventListener('click', () => { hide(); $('rules').showModal(); });
  $('rules-close').addEventListener('click', () => $('rules').close());

  const invited = new URLSearchParams(location.search).get('code'), kept = load('sessionStorage');
  if (kept && (!invited || Net.tidy(invited) === kept.code)) resume(kept);
  else if (invited !== null) {
    typedCode = Net.tidy(invited).slice(0, Net.LENGTH);
    go('join');
  } else render();
})();
