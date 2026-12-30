/* Decides whether a guess names the song. No DOM in here. */
(function () {
  'use strict';

  const CYR = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht',
    ъ: 'a', ы: 'y', ь: 'y', э: 'e', ю: 'yu', я: 'ya'
  };
  const SAME = { gonna: 'going to', wanna: 'want to', mister: 'mr', okay: 'ok', til: 'until', till: 'until', u: 'you', ur: 'your' };

  // Text to a list of plain words: "Livin' on a Prayer" and "living on a prayer" come out alike.
  function words(text) {
    return text.toLowerCase()
      .replace(/[а-яё]/g, c => CYR[c] || c)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['’‘`´]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
      .filter(w => w && w !== 'the')
      .map(w => SAME[w] || w)
      .join(' ').split(' ')
      .map(w => w.replace(/^(.{3,})ing$/, '$1in').replace(/our$/, 'or').replace(/ise$/, 'ize').replace(/y/g, 'i'))
      .filter(Boolean);
  }

  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return row[b.length];
  }

  // Letters that may differ: none in short names, up to three in long ones.
  const slack = n => (n < 5 ? 0 : n < 8 ? 1 : Math.min(3, Math.floor(n / 5)));

  // Whether some run of words in the guess is the name. Spaces do not count,
  // so "wonder wall" is "Wonderwall".
  function contains(guess, name) {
    const key = words(name).join('');
    if (!key) return false;
    const room = slack(key.length);
    for (let i = 0; i < guess.length; i++) {
      let run = '';
      for (let j = i; j < guess.length && run.length < key.length + room; j++) {
        run += guess[j];
        if (Math.abs(run.length - key.length) <= room && distance(run, key) <= room) return true;
      }
    }
    return false;
  }

  function titles(song) {
    const short = song.title.replace(/\([^)]*\)/g, '').trim();
    return [song.title, short].concat(song.titleAlso || []);
  }
  const artists = song => [song.artist].concat(song.artistAlso || []);

  // 'title', 'artist' or null.
  function judge(text, song, bank) {
    const guess = words(text);
    if (titles(song).some(t => contains(guess, t))) return 'title';
    const hits = artists(song).filter(a => contains(guess, a));
    if (!hits.length) return null;
    // "Dancing Queen" is a wrong title, not the band Queen.
    const borrowed = a => bank.some(o => o !== song && titles(o).some(t => contains(words(t), a) && contains(guess, t)));
    return hits.every(borrowed) ? null : 'artist';
  }

  // The best verdict over everything the recogniser thinks it may have heard.
  function best(texts, song, bank) {
    let found = null;
    for (const text of texts) {
      const v = judge(text, song, bank);
      if (v === 'title') return { verdict: v, text };
      if (v && !found) found = { verdict: v, text };
    }
    return found || { verdict: null, text: texts[0] || '' };
  }

  window.Match = { words, judge, best };
})();
