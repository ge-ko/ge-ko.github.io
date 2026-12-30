/* The game itself: dealing, clue turns, voting, the guess and the scores. No
 * page and no network in here, so it also runs in Node. One device holds the
 * game (the shared phone, or the host's); view() gives each player only what
 * that player may know.
 *
 * Phases: lobby -> deal -> clues -> vote -> (guess) -> reveal -> deal ...
 */
(function (root) {
  'use strict';

  const MIN = 3, MAX = 12, TWO_FROM = 6, NAME = 16;
  const words = typeof module !== 'undefined' && module.exports ? require('./words.js') : root.ImposterWords;

  function random(n) { // 0 .. n-1, without modulo bias
    const a = new Uint32Array(1), limit = 4294967296 - (4294967296 % n);
    do crypto.getRandomValues(a); while (a[0] >= limit);
    return a[0] % n;
  }

  const create = () => ({
    players: [], nextId: 1, imposterCount: 1, hint: true, clueRounds: 2,
    phase: 'lobby', round: 0, lastFirst: null, been: [], used: [],
    word: '', category: '', imposters: [], order: [], ready: [], turn: 0, votes: {},
    ejected: null, tie: false, guess: null, guessRight: null, winner: null, gains: {}
  });

  /* ---------- Players and settings ---------- */

  const tidy = name => String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, NAME).trim();
  const byId = (g, id) => g.players.find(p => p.id === id);
  const byName = (g, name) => g.players.find(p => p.name.toLowerCase() === tidy(name).toLowerCase());
  const between = g => g.phase === 'lobby' || g.phase === 'reveal';

  // Returns the new player's id, or null if there is no room or the name is no good.
  function add(g, name) {
    name = tidy(name);
    if (!name || g.players.length >= MAX || byName(g, name)) return null;
    const id = g.nextId++;
    g.players.push({ id, name, score: 0 });
    return id;
  }

  function rename(g, id, name) {
    name = tidy(name);
    const p = byId(g, id), other = byName(g, name);
    if (!p || !name || (other && other !== p)) return false;
    p.name = name;
    return true;
  }

  // Only between rounds: a round needs everyone it was dealt to.
  function remove(g, id) {
    if (!between(g) || !byId(g, id)) return false;
    if (g.lastFirst === id) { // so the next in line still goes first
      const i = g.players.findIndex(p => p.id === id);
      g.lastFirst = g.players.length > 1 ? g.players[(i - 1 + g.players.length) % g.players.length].id : null;
    }
    g.players = g.players.filter(p => p.id !== id);
    g.been = g.been.filter(p => p !== id);
    return true;
  }

  function set(g, key, value) {
    if (!between(g)) return false;
    if (key === 'imposterCount' && (value === 1 || value === 2)) g.imposterCount = value;
    else if (key === 'clueRounds' && [1, 2, 3].includes(value)) g.clueRounds = value;
    else if (key === 'hint') g.hint = !!value;
    else return false;
    return true;
  }

  const impostersNow = g => (g.players.length >= TWO_FROM ? g.imposterCount : 1);

  /* ---------- A round ---------- */

  function pickImposters(g, rnd) {
    const ids = g.players.map(p => p.id), chosen = [];
    if (impostersNow(g) === 1) {
      let pool = ids.filter(id => !g.been.includes(id));
      if (!pool.length) { // everyone has had a go: start again, but not with the same one
        const last = g.been[g.been.length - 1];
        g.been = [];
        pool = ids.filter(id => id !== last);
      }
      chosen.push(pool[rnd(pool.length)]);
    } else {
      while (chosen.length < 2) {
        const id = ids[rnd(ids.length)];
        if (!chosen.includes(id)) chosen.push(id);
      }
    }
    g.been = g.been.filter(id => !chosen.includes(id)).concat(chosen);
    return chosen;
  }

  function deal(g, rnd) {
    rnd = rnd || random;
    if (!between(g) || g.players.length < MIN) return false;
    let left = words.map((w, i) => i).filter(i => !g.used.includes(i));
    if (!left.length) { g.used = []; left = words.map((w, i) => i); }
    const pick = left[rnd(left.length)];
    g.used.push(pick);
    g.word = words[pick].word;
    g.category = words[pick].category;
    g.imposters = pickImposters(g, rnd);
    const ids = g.players.map(p => p.id);
    const first = (ids.indexOf(g.lastFirst) + 1) % ids.length; // -1 + 1 in the first round
    g.order = ids.slice(first).concat(ids.slice(0, first));
    g.lastFirst = g.order[0];
    g.round++;
    g.phase = 'deal';
    g.ready = [];
    g.turn = 0;
    g.votes = {};
    g.ejected = g.guess = g.guessRight = g.winner = null;
    g.tie = false;
    g.gains = {};
    return true;
  }

  function ready(g, id) {
    if (g.phase !== 'deal' || !g.order.includes(id) || g.ready.includes(id)) return false;
    g.ready.push(id);
    if (g.ready.length === g.order.length) g.phase = 'clues';
    return true;
  }

  // The host can go on without someone whose phone has gone.
  function startClues(g) {
    if (g.phase !== 'deal') return false;
    g.phase = 'clues';
    return true;
  }

  const turns = g => g.order.length * g.clueRounds;
  const speaker = g => (g.phase === 'clues' ? g.order[g.turn % g.order.length] : null);

  // `turn` says which turn was meant, so two taps at once count as one.
  function said(g, turn) {
    if (g.phase !== 'clues' || turn !== g.turn) return false;
    g.turn++;
    if (g.turn >= turns(g)) g.phase = 'vote';
    return true;
  }

  function vote(g, id, target) {
    if (g.phase !== 'vote' || !g.order.includes(id) || !g.order.includes(target) || id === target || g.votes[id]) return false;
    g.votes[id] = target;
    if (g.order.every(p => g.votes[p])) countVotes(g);
    return true;
  }

  function countVotes(g) {
    if (g.phase !== 'vote') return false;
    const count = {};
    for (const id in g.votes) count[g.votes[id]] = (count[g.votes[id]] || 0) + 1;
    const most = Math.max(0, ...Object.values(count));
    const top = g.order.filter(id => most && count[id] === most);
    g.tie = top.length !== 1;
    g.ejected = g.tie ? null : top[0];
    if (g.imposters.includes(g.ejected)) g.phase = 'guess';
    else finish(g, 'imposter');
    return true;
  }

  /* Capitals, punctuation, spacing, a leading "the" and a final "s" don't matter. */
  const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
    .replace(/['’‘`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(the|an?) (?=.)/, '').replace(/ /g, '').replace(/s$/, '');
  const matches = (guess, word) => plain(guess) !== '' && plain(guess) === plain(word);

  function guess(g, id, text) {
    text = String(text == null ? '' : text).trim().slice(0, 40);
    if (g.phase !== 'guess' || id !== g.ejected || !text) return false;
    g.guess = text;
    return judge(g, matches(text, g.word));
  }

  function judge(g, right) { // also for a guess said out loud
    if (g.phase !== 'guess') return false;
    g.guessRight = !!right;
    finish(g, right ? 'imposter' : 'crew');
    return true;
  }

  function finish(g, winner) {
    g.winner = winner;
    g.phase = 'reveal';
    for (const id of g.order) {
      const imposter = g.imposters.includes(id);
      const points = winner === 'imposter' ? (imposter ? 2 : 0) : !imposter && g.imposters.includes(g.votes[id]) ? 1 : 0;
      g.gains[id] = points;
      if (byId(g, id)) byId(g, id).score += points;
    }
  }

  function toLobby(g) {
    if (g.phase !== 'reveal') return false;
    g.phase = 'lobby';
    return true;
  }

  /* ---------- What one player may see ---------- */

  function view(g, me) {
    const playing = g.order.includes(me) && g.phase !== 'lobby';
    const v = {
      phase: g.phase, round: g.round, me, clueRounds: g.clueRounds, hint: g.hint,
      imposterCount: g.phase === 'lobby' ? impostersNow(g) : g.imposters.length,
      players: g.players.map(p => ({ id: p.id, name: p.name, score: p.score })),
      order: g.order.slice(), ready: g.ready.slice(), turn: g.turn, speaker: speaker(g),
      voted: Object.keys(g.votes).map(Number), myVote: g.votes[me] || null,
      card: null, ejected: g.phase === 'guess' || g.phase === 'reveal' ? g.ejected : null, result: null
    };
    if (playing) {
      const imposter = g.imposters.includes(me);
      v.card = { imposter, word: imposter ? null : g.word, category: imposter && !g.hint ? null : g.category };
    }
    if (g.phase === 'reveal') {
      v.result = {
        word: g.word, category: g.category, imposters: g.imposters.slice(), votes: Object.assign({}, g.votes), tie: g.tie,
        winner: g.winner, guess: g.guess, guessRight: g.guessRight, gains: Object.assign({}, g.gains)
      };
    }
    return v;
  }

  const api = {
    MIN, MAX, TWO_FROM, NAME, words, random, create, tidy, byId, byName, between, add, rename, remove, set, impostersNow,
    deal, ready, startClues, turns, speaker, said, vote, countVotes, matches, guess, judge, toLobby, view
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Imposter = api;
})(this);
