/* Interface text. English is built in; every other language is one file in
 * lang/, loaded only when it is used. A string a language lacks falls back to
 * English. */
(function () {
  'use strict';

  const EN = {
    title: 'Backgammon',
    you: 'You', computer: 'Computer', light: 'Light', dark: 'Dark', friend: 'Friend',

    newGame: 'New game', undo: 'Undo', done: 'Done', pass: 'Pass turn', roll: 'Roll dice', start: 'Start',
    again: 'Play again', back: 'Back', backToGame: 'Back to game', join: 'Join', tryAgain: 'Try again', trying: 'Trying…',

    pips: '{n} pips', watching: '{n} watching', room: 'Room {code}',
    dicePair: '{a} and {b}', diceDouble: 'double {a}s',

    flipX: 'Flip board left to right', flipY: 'Flip board top to bottom', board: 'Backgammon board', language: 'Language',

    menuComputer: 'Play the computer', menuComputerSub: 'You have the light checkers',
    menuTwo: 'Two players', menuTwoSub: 'Take turns on this screen',
    menuFriend: 'Play with a friend', menuFriendSub: 'Each on your own device',
    menuFriendOff: 'Unavailable right now: the connection part did not load',
    hint: 'Light moves from point 24 down to 1, dark the other way. Each side collects in the tray marked with its colour. Tap a checker to see where it can go, then tap a highlighted spot.',

    whoFirst: 'Who throws first?', first: '{name} throws first', first_you: 'You throw first',
    win: '{name} wins!', win_you: 'You win!', allOff: 'All 15 checkers are off the board.',
    changePlayers: 'Change players', choose: 'Choose how you want to play.',

    turn: '{name}’s turn.', turn_you: 'Your turn.', throwing: '{name} is throwing the dice.',
    threw: '{name} threw {dice}.', threw_you: 'You threw {dice}.', moving: '{name} is moving.', noMove: 'No legal move.',
    shutOut: '{name} is shut out by a closed board, so the turn passes.',
    shutOut_you: 'You are shut out by a closed board, so the turn passes.',

    played: 'Computer played {dice}.', playedHit: 'Computer played {dice} and hit you.', compNoMove: 'Computer had no move.',
    hit: 'Hit!', undone: 'Move undone.',

    noMoreMoves: 'No more legal moves.', pressDone: 'Press {done} to end the turn.', fromBar: 'Bring your checker in from the bar.',
    onlyDie: 'Only one die can be played, and it must be the {n}.', chooseChecker: 'Choose a checker to move.',

    tapPoint: 'Tap a highlighted point to move there.', tapPointTray: 'Tap a highlighted point, or the tray to bear off.',
    tapTray: 'Tap the tray to bear off.', cantMove: 'That checker has no legal move.',

    point: 'Point {n}', bar: 'bar', tray: 'borne off', empty: 'empty', canMove: 'can move', moveHere: 'move here',
    collects: '{name} collects here', travels: '{name} moves this way',

    roomCode: 'Room code', qrAlt: 'QR code with the link to join',
    roomHint: 'Your friend scans this, or picks “{label}” and types the code.',
    copy: 'Copy join link', copied: 'Link copied', gotCode: 'Got a code from a friend?', codeLength: '{n} characters',

    watchCode: 'Watch with a code', resume: 'Continue your last game ({code})', leave: 'Leave this game',
    stopWatching: 'Stop watching', askingAgain: 'Asking your friend for another game.',

    link_opening: 'Getting a room code…', link_waiting: 'Waiting for your friend', link_joining: 'Connecting…',
    link_connected: 'Connected', link_lost: 'Friend disconnected', link_offline: 'Can’t reach the connection service. Trying again…',

    link_watching: 'Watching live', link_cut: 'Connection lost. Trying again…', waitingPlayers: 'Waiting for the players to start.',
    paused: 'Friend disconnected. The game is saved and goes on when you are both back.',
    playersAway: 'A player has disconnected. The game goes on when both are back.',

    badCode: 'A code has {n} letters and digits, and never uses I, L, O, 0 or 1.',
    fail_missing: 'No game found with the code {code}. Check it, and ask your friend to keep their page open.',
    fail_blocked: 'Your friend was found, but the two devices could not connect directly. Try both on the same Wi-Fi.',
    fail_full: 'Someone else is already playing in that room.',
    fail_crowded: 'That game already has as many spectators as it can take.'
  };

  // Each language under its own name, in the order the switcher lists them.
  const LANGUAGES = {
    id: 'Bahasa Indonesia', ms: 'Bahasa Melayu', cs: 'Čeština', da: 'Dansk', de: 'Deutsch', en: 'English',
    es: 'Español', fil: 'Filipino', fr: 'Français', hr: 'Hrvatski', it: 'Italiano', sw: 'Kiswahili', hu: 'Magyar',
    nl: 'Nederlands', nb: 'Norsk bokmål', pl: 'Polski', 'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)',
    ro: 'Română', sk: 'Slovenčina', fi: 'Suomi', sv: 'Svenska', vi: 'Tiếng Việt', tr: 'Türkçe', el: 'Ελληνικά',
    bg: 'Български', ru: 'Русский', sr: 'Српски', uk: 'Українська', he: 'עברית', ur: 'اردو', ar: 'العربية', fa: 'فارسی',
    hi: 'हिन्दी', bn: 'বাংলা', th: 'ไทย', ko: '한국어', ja: '日本語', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文'
  };
  const RTL = ['ar', 'he', 'fa', 'ur'];
  const SOLID = ['ja', 'zh-Hans', 'zh-Hant']; // no space between sentences
  const STORE = 'backgammon.lang', VERSION = '8';

  const tables = { en: EN }, loading = {}, listeners = [];
  let lang = 'en', wanted = 'en';

  function match(tag) {
    const parts = String(tag).toLowerCase().split('-');
    const base = { no: 'nb', nn: 'nb', tl: 'fil', iw: 'he', in: 'id' }[parts[0]] || parts[0];
    if (base === 'zh') return parts.includes('hant') || (!parts.includes('hans') && ['tw', 'hk', 'mo'].some(r => parts.includes(r))) ? 'zh-Hant' : 'zh-Hans';
    if (base === 'pt') return parts.length === 1 || parts.includes('br') ? 'pt-BR' : 'pt-PT';
    return LANGUAGES[base] ? base : null;
  }

  function firstChoice() {
    try {
      const saved = localStorage.getItem(STORE);
      if (LANGUAGES[saved]) return saved;
    } catch (e) { /* storage blocked */ }
    for (const tag of navigator.languages || [navigator.language]) {
      const found = match(tag);
      if (found) return found;
    }
    return 'en';
  }

  function load(code) {
    if (tables[code]) return Promise.resolve();
    return loading[code] = loading[code] || new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = `lang/${code}.js?v=${VERSION}`;
      s.onload = () => (tables[code] ? ok() : fail(new Error('Empty language file')));
      s.onerror = fail;
      document.head.appendChild(s);
    }).catch(e => { delete loading[code]; throw e; });
  }

  /* The text for a key. In right-to-left languages every value put into it is
   * isolated, so codes and dice keep their own reading order. */
  function t(key, vars) {
    const own = tables[lang][key], text = own === undefined || own === '' ? EN[key] || '' : own;
    const rtl = RTL.includes(lang);
    return text.replace(/\{(\w+)\}/g, (all, k) => {
      const v = vars && vars[k] !== undefined ? String(vars[k]) : '';
      return rtl ? `\u2068${v}\u2069` : v;
    });
  }

  function apply() {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = RTL.includes(lang) ? 'rtl' : 'ltr';
    document.title = t('title');
    for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
    for (const e of document.querySelectorAll('[data-t-label]')) {
      e.setAttribute('aria-label', t(e.dataset.tLabel));
      if (e.dataset.key) e.title = `${t(e.dataset.tLabel)} (${e.dataset.key})`;
    }
    for (const e of document.querySelectorAll('.lang')) {
      e.querySelector('span').textContent = lang.replace(/^zh-Hans$/, '简').replace(/^zh-Hant$/, '繁').toUpperCase();
      e.querySelector('select').value = lang;
    }
    for (const f of listeners) f();
  }

  // Change language. If its file cannot be loaded, the current one stays.
  function use(code) {
    wanted = code;
    return load(code).then(() => { if (wanted === code) lang = code; }, () => {}).then(apply);
  }

  for (const e of document.querySelectorAll('.lang select')) {
    for (const code in LANGUAGES) {
      const o = new Option(LANGUAGES[code], code);
      o.lang = code;
      e.add(o);
    }
    e.addEventListener('change', () => {
      try { localStorage.setItem(STORE, e.value); } catch (err) { /* lasts until reload */ }
      use(e.value);
    });
  }

  // Keep the page hidden until its language is there, but never for long.
  const root = document.documentElement;
  root.classList.add('loading');
  const ready = Promise.race([use(firstChoice()), new Promise(ok => setTimeout(ok, 3000))]).then(() => root.classList.remove('loading'));

  window.I18n = {
    t, use, ready, EN, LANGUAGES, match,
    add: (code, table) => { tables[code] = table; },
    onChange: f => listeners.push(f),
    get lang() { return lang; },
    get gap() { return SOLID.includes(lang) ? '' : ' '; }
  };
})();
