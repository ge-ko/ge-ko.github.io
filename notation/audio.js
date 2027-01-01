// The shared AudioContext, and a checked download of the soundfont samples.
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

const checked = new Map(); // url -> Promise<boolean>, true when the sample exists

function check(url) {
  if (!checked.has(url)) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    const p = fetch(url, { signal: stop.signal }).then(async (r) => {
      if (r.status === 404) return false;
      if (!r.ok) throw new Error(t('audio.status', { status: r.status }));
      await r.arrayBuffer(); // now in the HTTP cache, where abcjs picks it up
      return true;
    }).finally(() => clearTimeout(timer));
    p.catch(() => checked.delete(url)); // so that Try again really tries again
    checked.set(url, p);
  }
  return checked.get(url);
}

// abcjs remembers a failed download for as long as the page lives and only logs
// it. So fetch everything here first: failures get a message and can be retried.
// Resolves to the set of "instrument/note" samples the soundfont lacks.
export async function loadSamples(names, onProgress) {
  const missing = new Set();
  const queue = [...names];
  let done = 0;
  onProgress(0, names.length);
  const worker = async () => {
    for (let n; (n = queue.pop()); ) {
      const [inst, note] = n.split('/');
      let ok;
      try {
        ok = await check(`${SOUNDFONT}${inst}-mp3/${note}.mp3`);
      } catch (e) {
        queue.length = 0;
        const why = navigator.onLine === false ? t('audio.offline')
          : e.name === 'AbortError' ? t('audio.slow')
          : e instanceof TypeError ? t('audio.refused') : e.message;
        throw new Error(t('audio.failed', { host: new URL(SOUNDFONT).host, why }));
      }
      if (!ok) missing.add(n);
      onProgress(++done, names.length);
    }
  };
  await Promise.all(Array.from({ length: 10 }, worker));
  return missing;
}
