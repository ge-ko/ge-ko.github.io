/* Speaking (speechSynthesis) and listening (SpeechRecognition). */
(function () {
  'use strict';
  const synth = window.speechSynthesis;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const LOCALE = { en: 'en-US', bg: 'bg-BG', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT' };

  let voices = [];
  const loadVoices = () => { if (synth) voices = synth.getVoices(); };
  loadVoices();
  // Old Safari has no addEventListener here; it fills the list on the next getVoices().
  if (synth && synth.addEventListener) synth.addEventListener('voiceschanged', loadVoices);

  // False only when the device is known to have no voice for the language.
  function canSay(lang) {
    if (!synth) return false;
    if (!voices.length) loadVoices();
    return !voices.length || voices.some(v => v.lang.toLowerCase().replace('_', '-').split('-')[0] === lang);
  }

  let job = 0;
  let speaking = []; // kept here, or Safari may drop an utterance before it ends

  function hush() {
    job++;
    speaking = [];
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
  }

  // Says each { text, lang } in turn, then calls done. Safari on iPhone only
  // speaks after a tap, so the first call must come straight from one.
  function say(parts, done) {
    hush();
    const mine = job;
    const finish = () => {
      if (mine !== job) return;
      job++;
      clearTimeout(guard);
      if (done) done();
    };
    const list = parts.filter(p => canSay(p.lang));
    // The end event sometimes never comes.
    const guard = setTimeout(finish, list.length ? 3000 + list.reduce((n, p) => n + p.text.length, 0) * 130 : 0);
    list.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.text);
      u.lang = LOCALE[p.lang];
      u.rate = p.rate || 1;
      if (i === list.length - 1) u.onend = u.onerror = finish;
      speaking.push(u);
      synth.speak(u);
    });
  }

  let session = null;

  // Listens for one guess. on.partial(texts) may return true to stop early;
  // on.done(texts) gets everything heard, on.fail(code) means the microphone
  // or the service cannot be used.
  function listen(lang, on) {
    hush();
    quit();
    const rec = new Recognition();
    const me = { rec, texts: [], timers: [] };
    session = me;
    const finish = (how, arg) => {
      if (session !== me) return;
      session = null;
      me.timers.forEach(clearTimeout);
      on[how](arg);
    };
    const stop = () => {
      try { rec.stop(); } catch (e) { /* already stopped */ }
      me.timers.push(setTimeout(() => {
        try { rec.abort(); } catch (e) { /* already stopped */ }
        finish('done', me.texts);
      }, 1200));
    };
    me.stop = stop;
    rec.lang = LOCALE[lang];
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = e => {
      if (session !== me) return;
      const last = e.results[e.results.length - 1];
      let before = '';
      for (let i = 0; i < e.results.length - 1; i++) before += e.results[i][0].transcript + ' ';
      me.texts = Array.from(last, a => (before + a.transcript).trim()).filter(Boolean);
      if (me.texts.length && on.partial(me.texts)) {
        const texts = me.texts;
        try { rec.abort(); } catch (err) { /* already stopped */ }
        finish('done', texts);
      }
    };
    rec.onerror = e => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') finish('fail', e.error);
    };
    rec.onend = () => finish('done', me.texts);
    try { rec.start(); } catch (e) { finish('fail', 'start'); return; }
    me.timers.push(setTimeout(stop, 9000));
  }

  function quit() {
    if (!session) return;
    const { rec, timers } = session;
    session = null;
    timers.forEach(clearTimeout);
    try { rec.abort(); } catch (e) { /* already stopped */ }
  }

  window.Voice = {
    say, canSay, hush, listen, quit,
    stopListening: () => { if (session) session.stop(); },
    listening: () => !!session,
    canListen: !!Recognition
  };
})();
