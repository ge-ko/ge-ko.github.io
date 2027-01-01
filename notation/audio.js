// The shared AudioContext, and the sounds of the soundfont, downloaded and decoded.
import { t } from './i18n.js';

const ABCJS = window.ABCJS;

export const SOUNDFONT = 'https://paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/'; // abcjs's own default
export const audioSupported = Boolean(
  (window.AudioContext || window.webkitAudioContext) && (window.OfflineAudioContext || window.webkitOfflineAudioContext));

let ctx = null;

// Must be called directly from a tap or click: iOS only starts audio there.
export function wakeAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ABCJS.synth.registerAudioContext(ctx);
    // Lets the iPhone play with the ring switch on silent (iOS 17 and later).
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* optional */ }
  }
  const running = ctx.state === 'running' ? Promise.resolve() : ctx.resume();
  return Promise.race([
    running.then(() => ctx),
    new Promise((_, no) => setTimeout(() => no(new Error(t('audio.noStart'))), 4000)),
  ]);
}

// Decoded sounds by key, `instrument/note`. null: the soundfont has no such note.
const sounds = new Map();
const coming = new Map(); // key -> Promise
export const sound = (key) => sounds.get(key);

function fetchSound(key) {
  if (!coming.has(key)) {
    const [instrument, note] = key.split('/');
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    coming.set(key, fetch(`${SOUNDFONT}${instrument}-mp3/${note}.mp3`, { signal: stop.signal }).then(async (r) => {
      if (r.status === 404) return sounds.set(key, null);
      if (!r.ok) throw new Error(t('audio.status', { status: r.status }));
      const data = await r.arrayBuffer();
      const buffer = await ctx.decodeAudioData(data).catch(() => { throw new Unreadable(t('score.notPrepared')); });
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

// Gets every sound in `keys` ready, after wakeAudio(). Resolves to the set of those
// that the soundfont lacks.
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
