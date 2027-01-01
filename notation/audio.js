// The shared AudioContext, and the sounds of the soundfont, downloaded and decoded.
import { t } from './i18n.js';

const ABCJS = window.ABCJS;

export const SOUNDFONT = 'https://paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/'; // abcjs's own default
export const audioSupported = Boolean(
  (window.AudioContext || window.webkitAudioContext) && (window.OfflineAudioContext || window.webkitOfflineAudioContext));

let ctx = null;
let refused = false; // the last try ended without sound

// iPhone, iPad and iPod; an iPad calls itself a Mac, but has a touch screen.
const isPhone = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// The browser will not start the sound. A page cannot find out why, so on an iPhone the
// message names the things that are known to do it.
export class Blocked extends Error {
  constructor() {
    super(isPhone ? `${t('audio.blocked')} ${t('audio.blockedPhone')}` : t('audio.noStart'));
    refused = true;
  }
}

// Must be called directly from a tap or click: iOS only starts audio there.
export function wakeAudio() {
  // A context that would not start can stay dead on iOS, so the next tap gets a new one.
  if (ctx && refused && ctx.state !== 'running') { ctx.close().catch(() => {}); ctx = null; }
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ABCJS.synth.registerAudioContext(ctx);
    // Lets the iPhone play with the ring switch on silent (iOS 17 and later).
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* optional */ }
  }
  refused = false;
  const running = ctx.state === 'running' ? Promise.resolve() : ctx.resume();
  unlock(ctx);
  return Promise.race([running.then(() => ctx), new Promise((_, no) => setTimeout(no, 2500))]).catch(() => { throw new Blocked(); });
}
// One silent sample, started within the tap: on iOS this is what really opens the sound.
function unlock(on) {
  const node = on.createBufferSource(), gain = on.createGain();
  node.buffer = on.createBuffer(1, 1, on.sampleRate);
  gain.gain.value = 0;
  node.connect(gain).connect(on.destination);
  node.start(0);
}
// While a long download runs, iOS may take the sound back; any further tap returns it.
for (const type of ['pointerup', 'touchend', 'keydown']) {
  document.addEventListener(type, () => {
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    ctx.resume().catch(() => {});
    unlock(ctx);
  }, { capture: true, passive: true });
}

export const audioRuns = () => ctx?.state === 'running';
// Whether notes started now would be heard: the context says that it runs, and its clock
// does move. If not, it is asked to go on and given a moment. Resolves to true or false.
export async function confirmAudio(patience = 1500) {
  const mine = ctx;
  if (!mine) return false;
  const until = performance.now() + patience;
  if (!audioRuns()) mine.resume().catch(() => {});
  let from = mine.currentTime;
  for (;;) {
    await new Promise((go) => setTimeout(go, 20));
    if (mine !== ctx) return false;
    if (!audioRuns()) from = mine.currentTime;
    else if (mine.currentTime > from) return true;
    if (performance.now() > until) return false;
  }
}

// Decoded sounds by key, `instrument/note`. null: the soundfont has no such note.
const sounds = new Map();
const coming = new Map(); // key -> Promise
export const sound = (key) => sounds.get(key);

// Sounds can come before the first tap on Play, when there is no AudioContext yet.
let offline = null;
const decoder = () => ctx || (offline ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100));

function fetchSound(key) {
  if (!coming.has(key)) {
    const [instrument, note] = key.split('/');
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    coming.set(key, fetch(`${SOUNDFONT}${instrument}-mp3/${note}.mp3`, { signal: stop.signal }).then(async (r) => {
      if (r.status === 404) return sounds.set(key, null);
      if (!r.ok) throw new Error(t('audio.status', { status: r.status }));
      const data = await r.arrayBuffer();
      const buffer = await decoder().decodeAudioData(data).catch(() => { throw new Unreadable(t('score.notPrepared')); });
      let peak = 0;
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const d = buffer.getChannelData(c);
        for (let i = 0; i < d.length; i += 3) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > peak) peak = a; }
      }
      return sounds.set(key, { buffer, peak });
    }).finally(() => { clearTimeout(timer); coming.delete(key); })); // a failure is not remembered, so Try again really does
  }
  return coming.get(key);
}
class Unreadable extends Error {}

// Gets every sound in `keys` ready. Resolves to the set of those that the soundfont lacks.
export async function loadSounds(keys, onProgress) {
  const queue = [...keys].filter((k) => !sounds.has(k)), all = queue.length;
  let done = 0;
  if (all) onProgress(0, all);
  const worker = async () => {
    for (let key; (key = queue.pop()); ) {
      try {
        await fetchSound(key);
      } catch (e) {
        queue.length = 0;
        if (e instanceof Unreadable) throw e;
        const why = navigator.onLine === false ? t('audio.offline')
          : e.name === 'AbortError' ? t('audio.slow')
          : e instanceof TypeError ? t('audio.refused') : e.message;
        throw new Error(t('audio.failed', { host: new URL(SOUNDFONT).host, why }));
      }
      onProgress(++done, all);
    }
  };
  await Promise.all(Array.from({ length: 10 }, worker));
  return new Set([...keys].filter((k) => sounds.get(k) === null));
}
