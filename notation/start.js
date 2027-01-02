// Starts the app, with its newest files. GitHub Pages lets a browser keep every file for ten
// minutes without asking, so after an update a visitor could get old files, or some old and
// some new. Here the browser asks for each one first; what has not changed is answered in a
// few bytes. Without a connection the app starts with what the browser has.
const FILES = ['abc.js', 'abccheck.js', 'app.js', 'assist-panel.js', 'assistant.js', 'audio.js', 'blocks.js', 'books.js', 'editor.js', 'effects.js', 'folders.js', 'github.js', 'i18n.js',
  'live.js', 'parts.js', 'piano.js', 'picker.js', 'player.js', 'providers.js', 'remote.js', 'rich.js', 'richtext.js', 'samples.js', 'score.js', 'store.js', 'views.js'];
const PATIENCE = 4000; // ms; on a slow line the app starts anyway

const read = (file, cache) => fetch(file, { cache }).then((r) => r.ok ? r.text() : null, () => null);
// The page, its styles and its settings are in use already, so a newer one needs a reload. The address of
// a sign-in on its way back has a state, and is left alone.
async function outdated(file) {
  const used = await read(file, 'force-cache'), now = await read(file, 'no-cache');
  return used !== null && now !== null && used !== now;
}
const asked = Promise.all([...(/[?&]state=/.test(location.search) ? [] : [outdated(location.pathname + location.search)]), outdated('style.css'), outdated('config.js'), ...FILES.map((f) => read(f, 'no-cache').then(() => false))]);
const old = await Promise.race([asked, new Promise((go) => setTimeout(go, PATIENCE, []))]);

const KEY = 'notation.reloaded'; // once only, whatever happens
let again = false;
try {
  again = old.includes(true) && !sessionStorage.getItem(KEY);
  if (again) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY);
} catch { again = false; }
if (again) location.reload(); else await import('./app.js');
