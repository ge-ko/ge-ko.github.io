/* Speaking (speechSynthesis) and listening (SpeechRecognition). */
(function () {
  'use strict';
  const synth = window.speechSynthesis;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const LISTEN = { en: 'en-US', bg: 'bg-BG', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT' };

  /* ---------- Where we are running ---------- */

  const ua = navigator.userAgent;
  // An iPad calls itself a Macintosh, but no Mac has a touch screen.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua);
  // Safari's own user agent has both words; a page inside another app lacks them.
  // window.safari alone is not enough: not every iPhone Safari has it.
  const safariName = /Version\/[\d.]+.*Safari\//.test(ua) && !otherBrowser;
  const inApp = /FBAN|FBAV|Instagram|\bLine\/|Snapchat|MicroMessenger|GSA\//.test(ua) ||
    (ios && !window.safari && !safariName && !otherBrowser);

  /* ---------- Choosing a voice ---------- */

  // Locales in order of preference, each with its better-sounding voices.
  const GOOD = {
    en: [['en-gb', ['Daniel', 'Serena', 'Kate', 'Stephanie', 'Arthur']], ['en-us', ['Samantha', 'Alex', 'Ava', 'Zoe', 'Allison']]],
    bg: [['bg-bg', ['Daria']]],
    de: [['de-de', ['Anna', 'Petra', 'Markus', 'Katja']]],
    fr: [['fr-fr', ['Amelie', 'Thomas', 'Audrey']]],
    es: [['es-es', ['Monica', 'Jorge', 'Lucia']]],
    it: [['it-it', ['Alice', 'Luca', 'Elsa']]]
  };
  // Apple's joke voices and its old robot voices.
  const ODD = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Eddy|Flo|Fred|Good News|Grandma|Grandpa|Jester|Junior|Kathy|Organ|Ralph|Reed|Rocko|Sandy|Shelley|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;

  const locale = v => v.lang.toLowerCase().replace('_', '-');
  const idOf = v => v.voiceURI || v.name;
  // The name is translated on some phones; the address of the voice is not.
  const natural = v => /enhanced|premium|neural|natural/i.test(v.name + ' ' + v.voiceURI);

  function rank(v, lang) {
    const at = GOOD[lang].findIndex(g => g[0] === locale(v));
    const names = at < 0 ? [] : GOOD[lang][at][1];
    const plain = v.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const liked = names.findIndex(n => new RegExp('\\b' + n + '\\b', 'i').test(plain));
    return [
      ODD.test(v.name) || /eloquence/i.test(v.voiceURI) ? 1 : 0,
      at < 0 ? 99 : at,
      natural(v) ? 0 : 1,
      v.localService ? 0 : 1,
      liked < 0 ? 99 : liked
    ];
  }

  // The voices for a language, best first. Asked for afresh each time, because
  // Safari fills the list late and may replace it.
  function voicesFor(lang) {
    const seen = new Set();
    return (synth ? synth.getVoices() : [])
      .filter(v => locale(v).split('-')[0] === lang && !seen.has(idOf(v)) && seen.add(idOf(v)))
      .map(v => ({ v, r: rank(v, lang) }))
      .sort((a, b) => { const i = a.r.findIndex((x, k) => x !== b.r[k]); return i < 0 ? 0 : a.r[i] - b.r[i]; })
      .map(x => x.v);
  }

  let chosen = {}; // language -> id of the voice the player picked
  const voiceFor = lang => { const all = voicesFor(lang); return all.find(v => idOf(v) === chosen[lang]) || all[0]; };

  // False only when the device is known to have no voice for the language.
  const canSay = lang => !!synth && (!synth.getVoices().length || !!voicesFor(lang).length);

  function onVoices(fn) {
    if (!synth) return;
    if (synth.addEventListener) synth.addEventListener('voiceschanged', fn);
    // Some Safari versions never announce the list.
    let looks = 0;
    const timer = setInterval(() => {
      if (synth.getVoices().length || ++looks > 12) { clearInterval(timer); fn(); }
    }, 250);
  }

  /* ---------- Speaking ---------- */

  const PAUSE = 350; // between sentences
  let job = 0;
  let current = null; // kept here, or Safari may drop an utterance before it ends

  function hush() {
    job++;
    current = null;
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
  }

  const sentences = (text, lang) => (text.match(/[^.?!]+[.?!]*/g) || [text]).map(s => ({ text: s.trim(), lang })).filter(s => s.text);

  // Says each { text, lang } in turn with a pause between, then calls done.
  // Safari on iPhone only speaks after a tap, so the first call must come
  // straight from one.
  function say(parts, done) {
    hush();
    const mine = job;
    const list = parts.filter(p => canSay(p.lang));
    const step = i => {
      if (mine !== job) return;
      if (i === list.length) { current = null; if (done) done(); return; }
      const { text, lang } = list[i];
      const u = current = new SpeechSynthesisUtterance(text);
      const voice = voiceFor(lang);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang.replace('_', '-') : lang === 'en' ? 'en-GB' : LISTEN[lang];
      u.rate = 0.95;
      u.pitch = 1;
      let ended = false;
      const next = () => {
        if (ended) return;
        ended = true;
        clearTimeout(guard);
        if (i + 1 === list.length) step(i + 1); else setTimeout(step, PAUSE, i + 1);
      };
      const guard = setTimeout(next, 3000 + text.length * 140); // the end event sometimes never comes
      u.onend = u.onerror = next;
      synth.speak(u);
    };
    step(0);
  }

  /* ---------- Listening ---------- */

  let session = null;
  let allowed = false; // the microphone has been granted since the page loaded

  const MIC_ERROR = { NotAllowedError: 'not-allowed', SecurityError: 'not-allowed', NotFoundError: 'audio-capture', OverconstrainedError: 'audio-capture', NotReadableError: 'busy', AbortError: 'busy' };

  // Listens for one guess. Must be called straight from a tap.
  //   on.ready()        the microphone is live
  //   on.partial(texts) may return true to stop early
  //   on.done(texts)    everything heard, perhaps nothing
  //   on.fail(code)     it could not listen
  function listen(lang, on) {
    hush();
    quit();
    const me = { rec: null, texts: [], timers: [], started: false };
    session = me;
    const later = (fn, ms) => me.timers.push(setTimeout(fn, ms));
    const finish = (how, arg) => {
      if (session !== me) return;
      session = null;
      me.timers.forEach(clearTimeout);
      if (how === 'fail') {
        if (arg === 'not-allowed') allowed = false; // ask again next time
        if (me.rec) try { me.rec.abort(); } catch (e) { /* already stopped */ }
      }
      on[how](arg);
    };
    me.stop = () => {
      if (!me.started) { quit(); on.done([]); return; }
      try { me.rec.stop(); } catch (e) { /* already stopped */ }
      later(() => { try { me.rec.abort(); } catch (e) { /* already stopped */ } finish('done', me.texts); }, 1200);
    };

    const begin = () => {
      if (session !== me) return;
      const rec = me.rec = new Recognition();
      let decided = false;
      rec.lang = LISTEN[lang];
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.onstart = rec.onaudiostart = () => {
        if (me.started || session !== me) return;
        me.started = true;
        me.timers.forEach(clearTimeout);
        later(me.stop, 9000);
        on.ready();
      };
      rec.onresult = e => {
        if (session !== me || decided) return;
        me.started = true;
        const last = e.results[e.results.length - 1];
        let before = '';
        for (let i = 0; i < e.results.length - 1; i++) before += e.results[i][0].transcript + ' ';
        me.texts = Array.from(last, a => (before + a.transcript).trim()).filter(Boolean);
        if (me.texts.length && on.partial(me.texts)) {
          // Let the microphone close before the verdict: an iPhone plays
          // speech faintly, or not at all, while it is still open.
          decided = true;
          try { rec.abort(); } catch (err) { /* already stopped */ }
          later(() => finish('done', me.texts), 600);
        }
      };
      rec.onerror = e => {
        if (!decided && e.error !== 'no-speech' && e.error !== 'aborted') finish('fail', e.error);
      };
      rec.onend = () => { if (me.started) finish('done', me.texts); else finish('fail', 'start'); };
      later(() => finish('fail', 'start'), 20000); // time to answer the phone's question
      try { rec.start(); } catch (e) { finish('fail', 'start'); }
    };

    const media = navigator.mediaDevices;
    if (allowed || !media || !media.getUserMedia) { begin(); return; }
    // On iPhone this is what brings up the permission question.
    media.getUserMedia({ audio: true }).then(stream => {
      stream.getTracks().forEach(t => t.stop());
      allowed = true;
      begin();
    }, err => finish('fail', MIC_ERROR[err.name] || 'start'));
  }

  function quit() {
    if (!session) return;
    const { rec, timers } = session;
    session = null;
    timers.forEach(clearTimeout);
    if (rec) try { rec.abort(); } catch (e) { /* already stopped */ }
  }

  window.Voice = {
    say, sentences, canSay, hush, listen, quit,
    voicesFor, idOf, natural, onVoices,
    choose: map => { chosen = map; },
    stopListening: () => { if (session) session.stop(); },
    listening: () => !!session,
    micAllowed: () => allowed,
    canListen: !!Recognition,
    ios, inApp, safariName
  };
})();
