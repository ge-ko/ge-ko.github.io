(function () {
  'use strict';
  const PACKS = window.PACKS, Match = window.Match, Voice = window.Voice;
  const $ = id => document.getElementById(id);

  const LANGS = [['orig', 'Original'], ['bg', 'Bulgarian'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian']];
  const LANG_NAME = { en: 'English', bg: 'Bulgarian', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian' };
  const FULL = 10, HALF = 5, TRIES = 3, MAX = 8;

  /* ---------- Remembered between visits ---------- */

  const store = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem('songs.' + key)) || fallback; } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('songs.' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    }
  };

  let mode = store.get('mode', 'solo') === 'party' ? 'party' : 'solo';
  let names = store.get('names', []);
  if (!Array.isArray(names) || names.length < 2) names = ['', ''];
  names = names.slice(0, MAX).map(String);
  let lang = store.get('lang', 'orig');
  if (!LANGS.some(l => l[0] === lang)) lang = 'orig';

  let pack = PACKS.find(p => p.id === store.get('pack', '')) || PACKS[0];
  let SONGS = pack.songs;

  /* ---------- Game state ---------- */

  let players = [];  // { name, score, right }
  let deck = [];
  let turn = 0;      // index into deck; the player is turn % players.length
  let song = null;
  let spoken = 'en'; // language the line was last said in
  let tries = 0;
  let half = false;  // the artist was named
  let phase = 'setup'; // setup | pass | ask | answer | end
  let micOk = Voice.canListen;
  let micTrouble = false; // the last try at listening failed

  const NO_VOICE = 'Voice guessing is not available in this browser; open the page in ' +
    (Voice.ios ? 'Safari' : 'Safari, Chrome or Edge') + ' or type your guess.';
  const BLOCKED = Voice.ios
    ? 'Microphone is blocked. In Safari tap the aA menu, Website Settings, Microphone, Allow, then try again.'
    : 'Microphone is blocked. Allow it in the browser\'s settings for this site, then try again.';
  const MIC_TEXT = {
    'not-allowed': () => BLOCKED,
    // The microphone may be fine and only dictation switched off.
    'service-not-allowed': () => BLOCKED + (Voice.ios && Voice.micAllowed() ? ' If it is allowed already, turn on Dictation in Settings, General, Keyboard.' : ''),
    'audio-capture': () => 'No microphone found.',
    network: () => 'Speech recognition needs a connection.',
    busy: () => 'Something else is using the microphone. Close it, then try again.',
    'language-not-supported': () => 'This device cannot listen in this song\'s language.'
  };

  const player = () => players[turn % players.length];
  const original = s => s.lang || 'en';
  const lineIn = (s, l) => (l === original(s) ? s.line : s.translations[l]);

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Songs not heard in earlier games come first.
  function deal(n) {
    const heard = new Set(store.get('heard', []));
    const fresh = shuffle(SONGS.filter(s => !heard.has(s.id)));
    if (fresh.length >= n) return fresh.slice(0, n);
    const here = new Set(SONGS.map(s => s.id));
    store.set('heard', [...heard].filter(id => !here.has(id)));
    return shuffle(fresh.concat(shuffle(SONGS.filter(s => heard.has(s.id))).slice(0, n - fresh.length)));
  }

  function show(name) {
    phase = name;
    for (const id of ['setup', 'pass', 'round', 'end']) $(id).hidden = id !== (name === 'ask' || name === 'answer' ? 'round' : name);
    $('new').hidden = name === 'setup';
    $('voice-field').hidden = name !== 'setup';
    $('in-app').hidden = name !== 'setup' || !Voice.inApp;
    $('lang-field').hidden = name === 'answer' || name === 'end';
    $('asking').hidden = name !== 'ask';
    $('answer').hidden = name !== 'answer';
    scrollTo(0, 0);
  }

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  /* ---------- Setup ---------- */

  function drawSetup() {
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('party').hidden = mode === 'solo';
    $('names').replaceChildren(...names.map((name, i) => {
      const li = el('li'), input = el('input'), remove = el('button', '×');
      input.value = name;
      input.maxLength = 20;
      input.placeholder = 'Player ' + (i + 1);
      input.setAttribute('aria-label', 'Name of player ' + (i + 1));
      input.autocomplete = 'off';
      input.addEventListener('input', () => { names[i] = input.value; });
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove player ' + (i + 1));
      remove.hidden = names.length <= 2;
      remove.addEventListener('click', () => { names.splice(i, 1); drawSetup(); });
      li.append(input, remove);
      return li;
    }));
    $('add').hidden = names.length >= MAX;
    $('count-label').textContent = mode === 'solo' ? 'Songs' : 'Songs per player';
    const most = mode === 'solo' ? SONGS.length : Math.floor(SONGS.length / names.length);
    let sizes = (mode === 'solo' ? [5, 10, 20] : [3, 5, 10]).filter(n => n <= most);
    if (!sizes.length) sizes = [Math.max(1, most)];
    const old = Number($('count').value);
    $('count').replaceChildren(...sizes.map(n => new Option(n, n)));
    $('count').value = sizes.includes(old) ? old : sizes[Math.min(1, sizes.length - 1)];
  }

  /* ---------- The voice setting ---------- */

  let picked = store.get('voices', {});
  if (typeof picked !== 'object') picked = {};
  Voice.choose(picked);

  // The game's own language is English, so that is what "Original" sets.
  const voiceLang = () => (lang === 'orig' ? 'en' : lang);
  const SAMPLE = {
    en: 'Hello! Listen to this voice. Do you like how it sounds?',
    bg: 'Здравей! Чуй този глас. Харесва ли ти как звучи?',
    de: 'Hallo! Hör dir diese Stimme an. Gefällt dir, wie sie klingt?',
    fr: 'Bonjour ! Écoute cette voix. Est-ce qu\'elle te plaît ?',
    es: '¡Hola! Escucha esta voz. ¿Te gusta cómo suena?',
    it: 'Ciao! Ascolta questa voce. Ti piace come suona?'
  };

  function drawVoices() {
    const l = voiceLang(), all = Voice.voicesFor(l), none = !Voice.canSay(l);
    const label = v => {
      const extra = Voice.natural(v) && !/enhanced|premium|neural|natural/i.test(v.name) ? ', enhanced' : '';
      return `${v.name} (${v.lang.replace('_', '-')}${extra})`;
    };
    const auto = none ? `No ${LANG_NAME[l]} voice` : all.length ? `Automatic: ${all[0].name}` : 'Automatic';
    $('voice').replaceChildren(new Option(auto, ''), ...all.map(v => new Option(label(v), Voice.idOf(v))));
    $('voice').value = all.some(v => Voice.idOf(v) === picked[l]) ? picked[l] : '';
    $('voice').disabled = $('try-voice').disabled = none;
    $('voice-tip').hidden = !(Voice.ios && all.length && !all.some(Voice.natural));
  }

  function tryVoice() { Voice.say(Voice.sentences(SAMPLE[voiceLang()], voiceLang())); }

  function start() {
    const each = Number($('count').value);
    const list = mode === 'solo' ? ['You'] : names.map((n, i) => n.trim() || 'Player ' + (i + 1));
    players = list.map(name => ({ name, score: 0, right: 0 }));
    store.set('mode', mode);
    store.set('names', names);
    deck = deal(each * players.length);
    turn = 0;
    // In solo the tap on Start is the one that lets the phone speak.
    if (mode === 'solo') ask(); else pass();
  }

  /* ---------- Pass the phone ---------- */

  function fillScores(list, best) {
    const order = players.slice().sort((a, b) => b.score - a.score);
    list.replaceChildren(...order.map(p => {
      const li = el('li', undefined, best > 0 && p.score === best ? 'top' : '');
      li.append(el('span', p.name), el('b', p.score));
      return li;
    }));
  }

  function pass() {
    show('pass');
    const round = Math.floor(turn / players.length) + 1;
    $('pass-count').textContent = `Round ${round} of ${deck.length / players.length}`;
    $('pass-name').textContent = player().name;
    $('pass-hint').textContent = turn ? 'Pass the phone. Tap when you are ready to listen.' : 'You go first. Tap when you are ready to listen.';
    fillScores($('pass-scores'), Math.max(...players.map(p => p.score)));
    $('pass-name').focus();
  }

  /* ---------- A song ---------- */

  function stage(state, text, heard) {
    $('stage').dataset.state = state;
    $('status').textContent = text;
    $('heard').textContent = heard || '';
  }

  function drawTurn() {
    $('who').textContent = mode === 'solo' ? `Score ${player().score}` : player().name;
    $('progress').textContent = mode === 'solo' ? `Song ${turn + 1} of ${deck.length}` : `${player().score} points`;
  }

  function ask() {
    song = deck[turn];
    tries = TRIES;
    half = false;
    show('ask');
    drawTurn();
    $('guess').value = '';
    $('words').hidden = true;
    $('options').hidden = true;
    drawControls();
    $('chips').replaceChildren(...['en', 'bg', 'de', 'fr', 'es', 'it'].map(l => {
      const b = el('button', LANG_NAME[l]);
      b.type = 'button';
      b.setAttribute('aria-label', 'Say it in ' + LANG_NAME[l]);
      b.addEventListener('click', () => play(l));
      return b;
    }));
    play(lang === 'orig' ? original(song) : lang);
  }

  // Options stand in for the microphone, so they show only where it is missing
  // or has just failed.
  function drawControls() {
    $('talk').hidden = !micOk;
    $('talk').textContent = Voice.listening() ? 'Done talking' : 'Guess out loud';
    $('show-options').hidden = (micOk && !micTrouble) || !$('options').hidden;
    $('mic-note').hidden = micOk;
    $('mic-note').textContent = NO_VOICE;
    $('guess').placeholder = micOk ? 'Or type your guess' : 'Type your guess';
    for (const id of ['type-go', 'show-options']) $(id).classList.toggle('primary', !micOk);
  }

  function showWords() {
    $('words').textContent = lineIn(song, spoken);
    $('words').lang = spoken;
    $('words').hidden = false;
  }

  function play(l) {
    Voice.quit();
    spoken = l;
    drawControls();
    if (!$('words').hidden) showWords();
    if (!Voice.canSay(l)) {
      stage('idle', 'Read this one', `This device has no ${LANG_NAME[l]} voice.`);
      showWords();
      return;
    }
    stage('speaking', 'Listen…', l === original(song) ? '' : `In ${LANG_NAME[l]}`);
    Voice.say(Voice.sentences(lineIn(song, l), l), () => {
      if (phase === 'ask') stage('idle', 'Which song is it?', triesLeft());
    });
  }

  const triesLeft = () => (tries === TRIES ? '' : tries === 1 ? 'Last try.' : `${tries} tries left.`);

  function talk() {
    if (Voice.listening()) { Voice.stopListening(); return; }
    const now = song;
    stage('idle', 'Starting the microphone…', 'If the phone asks, tap Allow.');
    Voice.listen(original(song), {
      ready() {
        micTrouble = false;
        stage('listening', 'Listening…', 'Say the title, the artist, or both.');
        drawControls();
      },
      partial(texts) {
        $('heard').textContent = `“${texts[0]}”`;
        return Match.best(texts, now, SONGS).verdict === 'title';
      },
      done(texts) {
        drawControls();
        if (!texts.length) { stage('idle', 'I did not catch that', 'Tap the button and try again.'); return; }
        guess(texts);
      },
      fail(code) {
        micTrouble = true;
        // Other iPhone browsers may offer recognition that never works.
        if (code === 'service-not-allowed' && Voice.ios && (Voice.inApp || !Voice.safariName)) micOk = false;
        drawControls();
        const why = !micOk ? NO_VOICE : MIC_TEXT[code] ? MIC_TEXT[code]() : 'The microphone did not start. Tap the button to try again.';
        stage('idle', 'I cannot hear you', why + (micOk ? ' You can also type your guess or show 4 options.' : ''));
      }
    });
    drawControls();
  }

  /* ---------- Verdict ---------- */

  const nameSong = () => [song.title, song.artist].map(text => ({ text, lang: original(song) }));

  function guess(texts) {
    const { verdict, text } = Match.best(texts, song, SONGS);
    const quote = `“${text}”`;
    if (verdict === 'title') return finish(FULL, quote);
    tries--;
    if (verdict === 'artist') {
      const news = !half;
      half = true;
      if (tries < 1) return finish(HALF, quote);
      stage('yes', news ? 'Yes, right artist' : 'Still the right artist', `${quote} Now the title? ${triesLeft()}`);
      Voice.say(Voice.sentences('Yes, that is the artist. What is the title?', 'en'));
      return;
    }
    if (tries < 1) return finish(half ? HALF : 0, quote);
    stage('no', 'No', `${quote} ${triesLeft()}`);
    Voice.say(Voice.sentences(tries === 1 ? 'No. Last try.' : 'No. Try again.', 'en'));
  }

  function finish(points, heard) {
    Voice.quit();
    const p = player();
    p.score += points;
    if (points === FULL) p.right++;
    store.set('heard', store.get('heard', []).filter(id => id !== song.id).concat(song.id));
    show('answer');
    drawTurn();

    const yes = points === FULL;
    stage(yes ? 'yes' : 'no', yes ? 'Yes!' : 'No', heard);
    spoken = original(song);
    showWords();
    $('answer-title').textContent = song.title;
    $('answer-title').lang = $('answer-artist').lang = original(song);
    $('answer-artist').textContent = `${song.artist}, ${song.year}`;
    $('answer-points').textContent = yes ? `${FULL} points` : points ? `${HALF} points for the artist` : 'No points';
    $('next').textContent = turn + 1 === deck.length ? 'See the result' : mode === 'solo' ? 'Next song' : 'Next player';
    $('answer-title').focus({ preventScroll: true });
    Voice.say(Voice.sentences(yes ? 'Yes! It is' : points ? 'No. Half the points for the artist. It was' : 'No. It was', 'en').concat(nameSong()));
  }

  function showOptions() {
    const same = shuffle(SONGS.filter(s => s !== song && original(s) === original(song)));
    const rest = shuffle(SONGS.filter(s => original(s) !== original(song)));
    const four = shuffle([song].concat(same.concat(rest).slice(0, 3)));
    $('options').replaceChildren(...four.map(s => {
      const b = el('button', s.title);
      b.type = 'button';
      b.addEventListener('click', () => finish(s === song ? FULL : half ? HALF : 0, `“${s.title}”`));
      return b;
    }));
    $('options').hidden = false;
    drawControls();
    $('options').firstChild.focus();
  }

  function next() {
    Voice.hush();
    turn++;
    if (turn === deck.length) end(); else if (mode === 'solo') ask(); else pass();
  }

  /* ---------- The end ---------- */

  function end() {
    show('end');
    const best = Math.max(...players.map(p => p.score));
    let speech;
    $('end-scores').hidden = mode === 'solo';
    if (mode === 'solo') {
      const p = players[0], key = (pack.id === 'party' ? 'best' : `best.${pack.id}.`) + deck.length, old = store.get(key, 0);
      const record = p.score > old;
      if (record) store.set(key, p.score);
      $('end-lead').textContent = record && old ? 'A new best!' : 'Your score';
      $('end-title').textContent = `${p.score} of ${deck.length * FULL}`;
      $('end-note').textContent = `${p.right} of ${deck.length} titles right.` + (old && !record ? ` Your best is ${old}.` : '');
      speech = `You scored ${p.score} points.`;
    } else {
      const top = players.filter(p => p.score === best).map(p => p.name);
      const list = top.length > 1 ? top.slice(0, -1).join(', ') + ' and ' + top[top.length - 1] : top[0];
      const tie = top.length > 1;
      $('end-lead').textContent = best === 0 ? 'Nobody scored' : tie ? 'It is a tie' : 'The winner is';
      $('end-title').textContent = best === 0 ? 'No winner this time' : list;
      $('end-note').textContent = best === 0 ? '' : `${best} points${tie ? ' each' : ''}`;
      speech = best === 0 ? 'Nobody scored. No winner this time.' : tie ? `It is a tie between ${list}.` : `The winner is ${list}, with ${best} points!`;
      fillScores($('end-scores'), best);
    }
    $('end-title').focus();
    Voice.say(Voice.sentences(speech, 'en'));
  }

  function toSetup() {
    Voice.quit();
    Voice.hush();
    show('setup');
    drawSetup();
  }

  /* ---------- Wiring ---------- */

  $('lang').replaceChildren(...LANGS.map(([code, name]) => new Option(code === 'orig' ? 'Original (English)' : name, code)));
  $('lang').value = lang;
  $('lang').addEventListener('change', () => {
    lang = $('lang').value;
    store.set('lang', lang);
    drawVoices();
    if (phase === 'ask') play(lang === 'orig' ? original(song) : lang);
  });
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; drawSetup(); }));
  $('pack').replaceChildren(...PACKS.map(p => new Option(p.name, p.id)));
  $('pack').value = pack.id;
  $('pack').addEventListener('change', () => {
    pack = PACKS.find(p => p.id === $('pack').value);
    SONGS = pack.songs;
    store.set('pack', pack.id);
    drawSetup();
  });
  $('add').addEventListener('click', () => {
    names.push('');
    drawSetup();
    $('names').lastChild.firstChild.focus();
  });
  $('start').addEventListener('click', start);
  $('ready').addEventListener('click', ask);
  $('talk').addEventListener('click', talk);
  $('again').addEventListener('click', () => play(spoken));
  $('show-words').addEventListener('click', showWords);
  $('show-options').addEventListener('click', showOptions);
  $('give-up').addEventListener('click', () => finish(half ? HALF : 0, ''));
  $('typed').addEventListener('submit', e => {
    e.preventDefault();
    const text = $('guess').value.trim();
    if (!text) return;
    Voice.quit();
    drawControls();
    $('guess').value = '';
    $('guess').blur(); // puts the phone keyboard away so the verdict is visible
    guess([text]);
    scrollTo(0, 0);
  });
  $('next').addEventListener('click', next);
  $('replay').addEventListener('click', start);
  $('change').addEventListener('click', toSetup);
  $('new').addEventListener('click', () => {
    if (phase === 'end' || confirm('Leave this game and start a new one?')) toSetup();
  });
  addEventListener('pagehide', () => { Voice.quit(); Voice.hush(); });

  $('voice').addEventListener('change', () => {
    picked[voiceLang()] = $('voice').value;
    store.set('voices', picked);
    tryVoice();
  });
  $('try-voice').addEventListener('click', tryVoice);
  Voice.onVoices(drawVoices);
  drawVoices();

  $('in-app-text').textContent = Voice.ios
    ? 'Open in Safari: this page is inside another app, where the voice and microphone may not work. Copy the link and paste it into Safari.'
    : 'Open in your browser: this page is inside another app, where the voice and microphone may not work.';
  $('in-app-url').textContent = location.href;
  $('copy-url').addEventListener('click', () => {
    const say = text => { $('copy-url').textContent = text; };
    if (!navigator.clipboard) { say('Press and hold the link to copy it'); return; }
    navigator.clipboard.writeText(location.href).then(() => say('Copied'), () => say('Press and hold the link to copy it'));
  });

  $('support').textContent = NO_VOICE;
  $('support').hidden = Voice.canListen;
  toSetup();
})();
