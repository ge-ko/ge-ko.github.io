// The self-check behind test.html. Every check is one line with a name; the names are for
// whoever works on the app, so they are in English only. Nothing here calls another site:
// the page's security policy would stop it, and `fetch` is watched as well.
import { findAbcFences, splitTunes, readVoices, programByName, voiceGroups, setVoiceProgram, setVoiceDrums, clearVoiceDrums } from './abc.js';
import { checkMarkdown, checkTune } from './abccheck.js';
import { askService, events, forgetKey, keepKey, keyOf, question, instructions, roughTokens, services, weigh } from './assistant.js';
import { Book, readContents, resolveLink, splitFrontMatter } from './books.js';
import { openFolder } from './folders.js';
import { dictionaries, gaps, has, language, setLanguage, t, translate } from './i18n.js';
import { partId, partName } from './parts.js';
import { Player, loudness } from './player.js';
import { rawAddress } from './remote.js';
import { books, samples } from './samples.js';
import { ScoreCard } from './score.js';
import { findChords, placeOnNeck } from './views.js';

const results = document.getElementById('results'), bench = document.getElementById('bench');
let passed = 0, failed = 0, list;
function group(name) {
  list = document.createElement('ul');
  const head = document.createElement('h2');
  head.textContent = name;
  results.append(head, list);
}
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  const li = document.createElement('li'), mark = document.createElement('strong');
  li.dataset.ok = Boolean(ok);
  mark.textContent = t(ok ? 'test.pass' : 'test.fail');
  li.append(mark, ` ${name}${!ok && detail !== '' ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  if (!ok) li.style.color = 'var(--error)';
  list.append(li);
}
const same = (name, got, wanted) => check(name, JSON.stringify(got) === JSON.stringify(wanted), { got, wanted });
const near = (a, b, by = 1e-6) => Math.abs(a - b) < by;
const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
async function part(name, run) {
  group(name);
  try { await run(); } catch (e) { check('ran to the end', false, e.stack || String(e)); }
}

const asked = [];
const realFetch = window.fetch;
window.fetch = (url, ...rest) => { asked.push(String(url?.url || url)); return realFetch(url, ...rest); };

translate();

const pieces = new Map();
await part('Samples', async () => {
  for (const { id } of samples) {
    try {
      const md = await text(`samples/${id}.md`), fences = findAbcFences(md);
      pieces.set(id, md);
      const tunes = fences.flatMap((f) => splitTunes(f.content)), problems = tunes.flatMap(checkTune).map((p) => t(p.id, p.values));
      check(`${id}: has music, and it reads and draws without an ABC error`, tunes.length > 0 && !problems.length, problems.join(' '));
      check(`${id}: says where it is from and its copyright`, /\*\*Source:\*\*/.test(md) && /\*\*Copyright:\*\*/.test(md));
    } catch (e) { check(`${id}: can be fetched`, false, e.message); }
  }
  const missing = samples.flatMap(({ id, category, key }) => [`s.${id}.title`, `s.${id}.by`, `s.${id}.note`, `cat.${category}`, `key.${key}`]).filter((id) => !has(id));
  same('every sample has its words', missing, []);
});

await part('Interface languages', async () => {
  same('every text exists in every language', gaps(), []);
  const blanks = [], holes = [];
  for (const id of Object.keys(dictionaries.en)) {
    const marks = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    for (const [code, words] of Object.entries(dictionaries)) {
      if (!String(words[id] ?? '').trim()) blanks.push(`${code} ${id}`);
      if (marks(words[id]) !== marks(dictionaries.en[id])) holes.push(`${code} ${id}`);
    }
  }
  same('no text is empty', blanks, []);
  same('translations have the same {places} to fill', holes, []);
  for (const page of ['index.html', 'privacy.html', 'test.html']) {
    const doc = new DOMParser().parseFromString(await text(page), 'text/html');
    const ids = [...doc.querySelectorAll('[data-i18n]')].map((e) => e.dataset.i18n)
      .concat([...doc.querySelectorAll('[data-i18n-html]')].map((e) => e.dataset.i18nHtml), [...doc.querySelectorAll('[data-i18n-attr]')].flatMap((e) => e.dataset.i18nAttr.split(';').map((p) => p.split(':')[1])));
    same(`${page}: each of its ${ids.length} marked texts is in the dictionary`, ids.filter((id) => !(id in dictionaries.en)), []);
  }
  const files = ['app.js', 'parts.js', 'assist-panel.js', 'assistant.js', 'audio.js', 'editor.js', 'folders.js', 'github.js', 'picker.js', 'piano.js', 'privacy.js', 'providers.js', 'remote.js', 'score.js', 'views.js'];
  const used = new Set();
  for (const f of files) for (const m of (await text(f)).matchAll(/\bt\('([a-z]+(?:\.[\w-]+)+)'/g)) used.add(m[1]);
  same(`each of ${used.size} texts that the code asks for is in the dictionary`, [...used].filter((id) => !(id in dictionaries.en)), []);
  const was = language();
  setLanguage('bg');
  check('switching to Bulgarian takes effect', t('score.play') === dictionaries.bg['score.play'] && document.documentElement.lang === 'bg');
  setLanguage('en');
  check('and back to English', t('score.play') === 'Play');
  setLanguage(was);
});

await part('Names of voices', async () => {
  const names = new Map(), was = language();
  const ids = [...new Set(Object.values(dictionaries).flatMap((d) => Object.keys(d)))].filter((id) => id.startsWith('part.'));
  check(`there are names to translate (${ids.length})`, ids.length >= 70);
  same('every part.* text has a Bulgarian one, in Cyrillic letters only', ids.filter((id) => !/^[а-яё .-]+$/i.test(dictionaries.bg[id] || '')), []);
  const book = ['index.md', 'first-tune.md', 'voices/two-voices.md', 'voices/round.md', 'your-own-book.md'];
  const texts = [...[...pieces].map(([id, md]) => [id, md]), ...await Promise.all(book.map(async (p) => [`book/${p}`, await text(`samples/book/${p}`)]))];
  for (const [id, md] of texts) for (const f of findAbcFences(md)) for (const abc of splitTunes(f.content)) for (const v of readVoices(abc).voices) if (v.name) names.set(v.name, id);
  setLanguage('bg');
  check(`the samples name their voices (${names.size} names)`, names.size > 20);
  same('every voice name in the samples has a Bulgarian one', [...names].filter(([n]) => !partId(n) || /[a-z]/i.test(partName(n))).map(([n, id]) => `${n} (${id})`), []);
  same('a known name, in any case and with a number', ['Right hand', 'left HAND', 'Violin 2'].map(partName), ['Дясна ръка', 'Лява ръка', 'Цигулка 2']);
  same('an unknown name stays as written', ['Maria', 'Right hand man', 'Гласът', ''].map(partName), ['Maria', 'Right hand man', 'Гласът', '']);
  const abc = 'X:1\nT:T\nM:4/4\nL:1/4\n%%score {1 | 2}\nV:1 name="Right hand"\nV:2 clef=bass name="Maria"\nK:C\nV:1\nCDEF|\nV:2\nC,4|';
  const card = new ScoreCard(abc, { onChange() {} });
  bench.style.width = '800px';
  bench.append(card.el);
  card.draw();
  const shown = () => [...card.staff.querySelectorAll('.abcjs-voice-name')].map((e) => e.textContent.trim());
  const rows = () => [...card.el.querySelectorAll('.voice-name > span:nth-child(2)')].map((e) => e.textContent);
  const legend = () => [...card.legend.children].map((e) => e.textContent);
  same('beside the staves, in the mixer and in the legend', [shown(), rows(), legend()], Array(3).fill(['Дясна ръка', 'Maria']));
  check('on the instrument button', card.el.querySelector('.voice .anchor button').getAttribute('aria-label').includes('Дясна ръка'));
  check('the ABC itself is untouched', card.abc === abc);
  setLanguage('en');
  card.relabel();
  setLanguage('bg');
  const inBook = new ScoreCard(abc, { onChange() {}, ownNames: true });
  bench.append(inBook.el);
  inBook.draw();
  same('in a book the names beside the staves stay as written', [...inBook.staff.querySelectorAll('.abcjs-voice-name')].map((e) => e.textContent.trim()), ['Right hand', 'Maria']);
  inBook.destroy();
  inBook.el.remove();
  setLanguage('en');
  same('back to the author’s words in English', [shown(), rows(), legend()], Array(3).fill(['Right hand', 'Maria']));
  card.destroy();
  card.el.remove();
  setLanguage(was);
});

await part('Books', async () => {
  const folder = await openFolder({ type: 'sample', id: 'samples/book/' });
  const book = await Book.open(folder, 'index.md', 'x');
  same('example book: title and author from the front matter', [book.title, book.meta.author, book.meta.language], ['A Small Book of Notation', 'written for this app', 'en']);
  same('example book: chapters in the order of the index', book.order, ['index.md', 'first-tune.md', 'voices/two-voices.md', 'voices/round.md', 'your-own-book.md']);
  same('example book: nested entries', book.contents.map((e) => e.children.length), [0, 2, 0]);
  for (const path of book.order) {
    const chapter = await book.chapter(path).catch((e) => e);
    check(`example book: ${path} opens, and its music is fine`, chapter.text && !checkMarkdown(chapter.text).length, chapter.message || '');
  }
  same('neighbours', [book.neighbour('index.md', -1), book.neighbour('index.md', 1), book.neighbour('your-own-book.md', 1)], [undefined, 'first-tune.md', undefined]);
  for (const { dir } of books) {
    const b = await Book.open(await openFolder({ type: 'sample', id: dir }), 'index.md', 'x');
    const wrong = (await Promise.all(b.order.map(async (path) => checkMarkdown((await b.chapter(path)).text).length ? path : null))).filter(Boolean);
    same(`${b.title}: its own title and language, in the front matter`, [!!b.meta.title, /^(bg|en|ru|zh)$/.test(b.meta.language)], [true, true]);
    same(`${b.title}: ${b.order.length} chapters open, and their music is fine`, [b.order.length > 1, wrong], [true, []]);
  }
  // On a phone abcjs re-flows the lines, and used to print “element type keySignature” at a change of key or metre.
  const changing = ['X:1\nM:4/4\nL:1/4\nK:F\n%%score (1 2)\nV:1\nCDEF|GABc|\nV:2\nC,D,E,F,|G,A,B,C|\nM:3/4\nV:1\nCDE|FGA|\nV:2\nC,D,E,|F,G,A,|\n'];
  for (const name of ['il-canto-degli-italiani', 'philippines']) changing.push(findAbcFences(await text(`samples/anthems/${name}.md`))[0].content);
  const narrow = document.createElement('div');
  narrow.style.width = '390px';
  bench.append(narrow);
  const drawn = changing.map((abc) => {
    const card = new ScoreCard(abc, { onChange() {} });
    narrow.replaceChildren(card.el);
    card.draw();
    const debug = card.staff.textContent.match(/element type \w+/g) || [];
    // Signs of a key inside the music, by staff: a bass staff has them two steps lower than a treble one.
    const signs = new Set(card.drawn.lines.flatMap((l) => (l.staff || []).flatMap((s) => s.voices.flatMap((v) => v.filter((e) => e.accidentals && /^key/.test(e.el_type))
      .map((e) => `${s.clef.type} ${e.accidentals.map((a) => a.acc + a.note + a.verticalPos)}`)))));
    card.destroy();
    return [debug, [...signs].sort()];
  });
  narrow.remove();
  same('a key or metre that changes inside the music is drawn on a small screen', drawn, [[[], []], [[], ['bass flatB4,flate7', 'treble flatB6,flate9']],
    [[], ['bass naturalf8', 'bass sharpf8', 'treble naturalf10', 'treble sharpf10']]]);

  let hits;
  await book.search('two voices', null, (r) => { hits = r.hits; });
  check('search finds the phrase in several chapters', new Set(hits.map((h) => h.path)).size >= 3);
  same('links: up a folder, with an anchor', resolveLink('voices/round.md', '../first-tune.md#top'), { kind: 'chapter', path: 'first-tune.md', anchor: 'top' });
  same('links: out of the book, other files, the web', [resolveLink('a.md', '../b.md').kind, resolveLink('a.md', 'b.pdf').kind, resolveLink('a.md', 'https://x.org/a.md')], ['outside', 'file', null]);
  same('a ruled line is not front matter', splitFrontMatter('---\nplain words here\n---\nx').length, 0);
  same('a heading without a link keeps its place', readContents('index.md', '- Part\n  - [A](a.md)\n').map((e) => [e.title, e.children.length]), [['Part', 1]]);
});

await part('Assistant: requests', () => {
  const base = { key: 'KEY', model: 'some-model', system: 'SYS', prompt: 'HELLO' };
  const o = services.openai.ask(base);
  same('OpenAI: address and method', [o.method, o.url], ['POST', 'https://api.openai.com/v1/responses']);
  same('OpenAI: headers', o.headers, { Authorization: 'Bearer KEY', 'Content-Type': 'application/json' });
  same('OpenAI: body', o.body, { model: 'some-model', instructions: 'SYS', input: [{ role: 'user', content: 'HELLO' }], stream: true, store: false });
  same('OpenAI: web search only when asked for', services.openai.ask({ ...base, search: true }).body.tools, [{ type: 'web_search' }]);
  const a = services.anthropic.ask(base);
  same('Anthropic: address and method', [a.method, a.url], ['POST', 'https://api.anthropic.com/v1/messages']);
  same('Anthropic: headers', a.headers, { 'x-api-key': 'KEY', 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' });
  same('Anthropic: body', a.body, { model: 'some-model', max_tokens: 32000, system: 'SYS', messages: [{ role: 'user', content: 'HELLO' }], stream: true });
  same('Anthropic: the search tool fits the model', ['claude-opus-5-6', 'claude-sonnet-4-6', 'claude-haiku-4-5-20251001'].map((model) => services.anthropic.ask({ ...base, model, search: true }).body.tools[0].type),
    ['web_search_20260318', 'web_search_20260318', 'web_search_20250305']);
  const g = services.gemini.ask(base);
  same('Gemini: address and method', [g.method, g.url], ['POST', 'https://generativelanguage.googleapis.com/v1beta/models/some-model:streamGenerateContent?alt=sse']);
  same('Gemini: headers, and no key in the address', [g.headers, g.url.includes('KEY')], [{ 'x-goog-api-key': 'KEY', 'Content-Type': 'application/json' }, false]);
  same('Gemini: body', g.body, { systemInstruction: { parts: [{ text: 'SYS' }] }, contents: [{ role: 'user', parts: [{ text: 'HELLO' }] }] });
  same('Gemini: web search only when asked for', services.gemini.ask({ ...base, search: true }).body.tools, [{ google_search: {} }]);
  const d = services.device.ask({ ...base, search: true });
  same('On this device: a message for the worker, with no address and no key', [d, JSON.stringify(d).includes('KEY'), 'url' in d],
    [{ type: 'ask', model: 'some-model', dtype: 'q4f16', longest: 1500, messages: [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'HELLO' }] }, false, false]);
  for (const id of ['openai', 'anthropic', 'gemini']) check(`${id}: asking for the models sends the key in a header`, services[id].list('KEY').method === 'GET' && !services[id].list('KEY').url.includes('KEY') && JSON.stringify(services[id].list('KEY').headers).includes('KEY'));
  check('the model is told the rules for ABC', ['X:', 'T:', 'M:', 'L:', 'K:', '%%MIDI program', 'Never invent'].every((w) => instructions('ask').includes(w)));
  same('the document is marked as material', question('Q', { text: 'D' }), '<document>\nD\n</document>\n\nQ');
  same('a selection is marked as one', question('Q', { text: 'D', selection: true }), '<selection>\nD\n</selection>\n\nQ');
  same('size guard', [weigh('openai', 'x'.repeat(100)), weigh('openai', 'x'.repeat(70000)), weigh('openai', 'x'.repeat(500000)), weigh('device', 'x'.repeat(5000)), weigh('device', 'x'.repeat(20000))], ['fine', 'ask', 'refuse', 'ask', 'refuse']);
  same('rough tokens', [roughTokens('abcdefgh'), roughTokens('абвгдежз')], [2, 4]);
});

await part('Assistant: answers and keys', async () => {
  const play = (id, list) => { const out = { text: '', sources: new Map(), stop: null, error: null }; for (const e of list) services[id].read(e, out); return [out.text, [...out.sources.keys()], out.stop, out.error]; };
  same('OpenAI stream', play('openai', [{ type: 'response.output_text.delta', delta: 'He' }, { type: 'response.output_text.delta', delta: 'y' }, { type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://a.b', title: 'A' } }, { type: 'response.completed' }]), ['Hey', ['https://a.b'], 'done', null]);
  same('Anthropic stream', play('anthropic', [{ type: 'message_start' }, { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'no' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hey' } }, { type: 'message_delta', delta: { stop_reason: 'max_tokens' } }]), ['Hey', [], 'long', null]);
  same('Gemini stream', play('gemini', [{ candidates: [{ content: { parts: [{ text: 'no', thought: true }, { text: 'Hey' }] } }] }, { candidates: [{ finishReason: 'STOP', groundingMetadata: { groundingChunks: [{ web: { uri: 'https://a.b' } }] } }] }]), ['Hey', ['https://a.b'], 'done', null]);
  same('errors in a stream', ['openai', 'anthropic', 'gemini'].map((id) => play(id, [{ type: 'error', message: 'M', error: { message: 'M' } }])[3]), ['M', 'M', 'M']);
  const bytes = new TextEncoder().encode('event: x\ndata: {"a":"ж"}\n\n: note\n\ndata: {"b":2}\r\n\r\ndata: [DONE]\n\n'), got = [];
  // One byte at a time, so that letters and events are cut in two.
  for await (const e of events(new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close(); } }))) got.push(e);
  same('events survive being cut anywhere', got, [{ a: 'ж' }, { b: 2 }]);
  const had = keyOf('openai'), before = asked.length;
  forgetKey('openai');
  const refused = await askService('openai', { model: 'm', system: '', prompt: '' }, () => {}).then(() => null, (e) => e.message);
  check('without a key nobody is called', refused === t('ai.needKey', { name: 'OpenAI' }) && asked.length === before, refused);
  keepKey('openai', ' abc ');
  same('a key is kept, and forgotten', [keyOf('openai'), (forgetKey('openai'), keyOf('openai'))], ['abc', '']);
  if (had) keepKey('openai', had);
});

await part('Assistant: checking ABC', () => {
  const good = 'X:1\nT:A\nM:4/4\nL:1/4\nK:C\nCDEF|';
  const ids = (abc) => checkTune(abc).map((p) => p.id);
  same('a sound tune passes', ids(good), []);
  for (const f of ['X', 'T', 'M', 'L', 'K']) check(`a missing ${f}: is noticed`, checkTune(good.replace(new RegExp(`^${f}:.*\n`, 'm'), '')).some((p) => p.id === 'abc.missing' && p.values.field === f));
  same('an invented directive is noticed', ids(good.replace('K:C', '%%sparkle 3\nK:C')), ['abc.directive']);
  same('an invented MIDI command is noticed', ids(good.replace('K:C', '%%MIDI reverb 3\nK:C')), ['abc.directive']);
  same('a wrong instrument number is noticed', ids(good.replace('K:C', '%%MIDI program 200\nK:C')), ['abc.program']);
  same('music the reader cannot read is noticed', ids(good.replace('CDEF|', 'CD[E F|')).slice(0, 1), ['abc.parser']);
  same('a tune without notes is noticed', ids(good.replace('CDEF|', 'z4|')), ['abc.noNotes']);
  const md = `Text\n\n\`\`\`abc\n${good}\n\`\`\`\n\n\`\`\`abc\nX:1\nK:C\nC|\n\`\`\`\n`;
  same('in a document, only the wrong block is named', checkMarkdown(md).map((b) => b.block), ['X:1\nK:C\nC|']);
  same('blocks that were there before are left alone', checkMarkdown(md, new Set(['X:1\nK:C\nC|'])), []);
  same('a block that never closes is noticed', checkMarkdown(`\`\`\`abc\n${good}`).flatMap((b) => b.problems.map((p) => p.id)), ['abc.open']);
});

await part('Voices in the ABC', () => {
  const abc = 'X:1\nL:1/4\nV:1\nV:2\nK:C\nV:1\nCDEF|\nV:2\n%%MIDI program 42\nCDEF|';
  const programs = (s) => readVoices(s).voices.map((v) => v.program);
  same('instruments are read per voice', programs(abc), [0, 42]);
  same('and written per voice', programs(setVoiceProgram(setVoiceProgram(abc, '1', 73), '2', 32)), [73, 32]);
  check('a voice becomes a drum kit, and back', setVoiceDrums(abc, '2').includes('%%MIDI channel 10') && clearVoiceDrums(setVoiceDrums(abc, '2'), '2') === abc);
});

await part('Instruments: what the score says, else the name', () => {
  const choir = ['Soprano', 'Alto', 'Tenor', 'Bass'], of = (...names) => names.map((n) => programByName(n, choir));
  same('voices of a choir sing (52, Choir Aahs, counted from 0)', of('Soprano', 'Alto 2', 'TENOR', 'Bass', 'Choir high', 'Low voice', 'Сопран', 'Алт', 'Тенор', 'Бас', 'Хор', 'Глас 1', 'Висок глас'), Array(13).fill(52));
  same('piano, hands and keys are a piano', of('Piano', 'Right hand', 'Left hand', 'Keys', 'Пиано', 'Дясна ръка', 'Лява ръка', ''), Array(8).fill(0));
  same('instruments with a singer’s word in the name are not a choir', of('Alto sax', 'Tenor trombone', 'Bass guitar', 'Alto recorder', 'Бас китара'), Array(5).fill(0));
  same('a bass without singers is not a choir', programByName('Bass', ['Piano', 'Sax', 'Bass']), 0);
  const abc = 'X:1\nT:T\nM:4/4\nL:1/4\n%%score [(1 2) (3 4)] {5 6}\nV:1 name="Soprano"\nV:2 name="Alto"\nV:3 clef=bass name="Tenor"\nV:4 clef=bass name="Bass"\nV:5 name="Right hand"\nV:6 clef=bass name="Left hand"\nK:C\n'
    + '[V:1] cccc|\n[V:2] EEEE|\n[V:3] C,C,C,C,|\n[V:4] C,,4|\n[V:5] [CEG]4|\n[V:6] C,,4|';
  const heard = (text) => {
    const card = new ScoreCard(text, { onChange() {} });
    const out = {};
    for (const n of card.notes) (out[n.voice] ||= new Set()).add(n.instrument);
    card.destroy();
    return Object.entries(out).map(([v, set]) => `${v}:${[...set]}`).join(' ');
  };
  same('heard, by name alone', heard(abc), '1:52 2:52 3:52 4:52 5:0 6:0');
  const given = abc.replace('V:1 name="Soprano"', 'V:1 name="Soprano"\n%%MIDI program 73').replace('V:5 name="Right hand"', 'V:5 name="Right hand"\n%%MIDI program 19').replace('[V:2] E', '[V:2] [I:MIDI program 0] E');
  same('a program in the score wins, a piano for a singer too', heard(given), '1:73 2:0 3:52 4:52 5:19 6:0');
  same('one program for all voices wins as well', heard(abc.replace('%%score', '%%MIDI program 40\n%%score')), '1:40 2:40 3:40 4:40 5:40 6:40');
  same('groups of the score', [voiceGroups(abc), voiceGroups('%%score 1 2'), voiceGroups('%%staves [S A T B]')], [[['1', '2', '3', '4'], ['5', '6']], [], [['S', 'A', 'T', 'B']]]);
  const loud = (text) => {
    const card = new ScoreCard(text, { onChange() {} });
    const out = {};
    for (const n of card.notes) (out[n.voice] ||= new Set()).add(`${n.instrument}@${n.volume}`);
    card.destroy();
    return Object.entries(out).map(([v, set]) => `${v}:${[...set]}`).join(' ');
  };
  const field = '\nV:1\n%%MIDI program 52\n%%MIDI vol 120\nV:2 clef=bass\n%%MIDI program 0\n%%MIDI vol 60';
  const music = '\n[V:1] cdef|cdef|\n[V:2] C,D,E,F,|C,D,E,F,|', two = `X:1\nT:T\nM:4/4\nL:1/4${field}\nK:C${music}`;
  same('two voices: their own instruments and velocities, on every note', loud(two), '1:52@120 2:0@60');
  same('the same with the lines after K:', loud(`X:1\nT:T\nM:4/4\nL:1/4\nK:C${field}${music}`), '1:52@120 2:0@60');
  check('their sounds stand in the ratio of the velocities, 2 to 1', near(loudness(120) / loudness(60), 2));
  const mixer = new ScoreCard(two, { onChange() {} });
  same('the mixer adds nothing, and shows those instruments', [...['1', '2'].map((v) => mixer.mixOf(v).volume), ...[...mixer.el.querySelectorAll('.voice .pick')].map((b) => b.textContent)], [1, 1, t('inst.52'), t('inst.0')]);
  mixer.destroy();
  same('a later vol, or a dynamic, takes over from there', loud(two.replace('[V:1] cdef|cdef|', '[V:1] cdef|[I:MIDI vol 40]cdef|').replace('C,D,E,F,|C,D,E,F,|', 'C,D,E,F,|!p!C,D,E,F,|')).split(' ')[0], '1:52@120,52@40');
  same('after a dynamic the velocities are abcjs’s own', loud(two.replace('C,D,E,F,|C,D,E,F,|', 'C,D,E,F,|!f!C,D,E,F,|')).split(' ')[1], '2:0@60,0@105,0@95');
  check('without a vol they are abcjs’s own too', loud(two.replace(/%%MIDI vol.*\n/g, '')).startsWith('1:52@105,52@95'));
  let changes = 0, last;
  const plain = abc.replace(/ name="[^"]*"/g, '');
  const card = new ScoreCard(plain, { onChange(text) { changes++; last = text; } });
  card.setInstruments(['1', '2', '3', '4'], 52);
  same('a whole choir in one change, and the others stay', [changes, readVoices(last).voices.map((v) => v.program)], [1, [52, 52, 52, 52, 0, 0]]);
  card.destroy();
});

await part('Seeking, loops and the clock', async () => {
  bench.style.width = '800px';
  const card = new ScoreCard(splitTunes(findAbcFences(pieces.get('korobeiniki'))[0].content)[0], { onChange() {} });
  bench.append(card.el);
  card.draw();
  same('Korobeiniki: 17 bars with the repeat, each a whole note', [card.bars.length, card.length, card.bars.every((b, i) => near(b.from, i) && near(b.to, i + 1))], [17, 17, true]);
  same('the bar at a position', [0, 0.99, 1, 16.5].map((p) => card.barAt(p).from), [0, 0, 1, 16]);
  const names = () => [...card.transport.querySelectorAll('button:not([role=tab])')].filter((b) => !b.hidden).map((b) => b.getAttribute('aria-label'));
  const was = language(), said = {};
  for (const code of ['en', 'bg']) { setLanguage(code); card.relabel(); said[code] = names(); }
  setLanguage(was);
  card.relabel();
  same('the player has three buttons, with names', said, { en: ['Back to the start', 'Play', 'Playback settings'], bg: ['В началото', 'Пускане', 'Настройки на изпълнението'] });
  same('the views are in sight, by name', [...card.transport.querySelectorAll('.views button')].map((b) => b.textContent), ['staff', 'keys', 'both', 'fall', 'guitar', 'words', 'wave'].map((v) => t(`score.${v}`)));
  check('everything else is folded away at first, and opens', card.settings.hidden && (card.settingsBtn.click(), !card.settings.hidden) && (card.settingsBtn.click(), card.settings.hidden));
  card.seek(5);
  card.startBtn.click();
  check('“back to the start” goes there in one press', card.pos === 0 && card.state === 'idle' && card.startBtn.disabled && !card.playBtn.disabled);
  card.seek(8.5);
  check('seeking sets the position and the time', near(card.pos, 8.5) && card.time.textContent.startsWith('0:15') && card.state === 'paused', card.time.textContent);
  card.seek(99);
  check('seeking past the end stops at the end', near(card.pos, 17));
  card.seek(-1);
  check('seeking before the start stops at the start', card.pos === 0 && card.state === 'idle');
  card.step(1); card.step(1);
  check('a step is a bar', near(card.pos, 2));
  card.seek(2.5); card.step(-1);
  check('a step back from inside a bar goes to its start', near(card.pos, 2));
  card.setLoop({ on: true, from: 4, to: 6 });
  same('an A-B loop', card.loopRange(), { from: 4, to: 6 });
  card.pos = 7.2; card.markLoop('from');
  same('A after B starts the loop here and lets it run to the end', card.loopRange(), { from: 7, to: 17 });
  card.markLoop('to');
  same('B in the same bar loops that bar', card.loopRange(), { from: 7, to: 8 });
  card.setLoop({ on: true });
  same('a loop without marks is the whole piece', card.loopRange(), { from: 0, to: 17 });
  card.setLoop({ on: false });
  same('no loop', card.loopRange(), null);
  check('a repeat folds back to where it was first played', near(card.fold(9.25), 1.25) && near(card.fold(1.25), 1.25));
  same('the count-in is one bar, with the accent first', card.leadIn(0).map((c) => [c.before, c.accent]), [[1, true], [0.75, false], [0.5, false], [0.25, false]]);
  card.setTempo(66);
  check('half the tempo is twice the time', near(card.whole(), 60 / 66 * 4));
  // No sound was ever started on this page, so the audio clock stands still.
  for (const [name, go] of [['a jump', () => card.seek(3)], ['another tempo', () => card.replay()], ['the first note', () => card.start(true)]]) {
    card.player = { set() {}, stop() {}, destroy() {} };
    card.pos = 2;
    card.setState(name === 'the first note' ? 'loading' : 'playing');
    await go();
    await new Promise((done) => setTimeout(done, 50));
    check(`${name} while the sound is blocked: back to Play, with a message`, card.state === 'paused' && card.playBtn.textContent === t('score.play') && card.status.textContent !== '' && !card.status.hidden, [card.state, card.status.textContent]);
  }
  card.player = null;
  card.destroy();
  card.el.remove();

  const upbeat = new ScoreCard('X:1\nT:U\nM:3/4\nL:1/4\nK:C\nG|C2D|E2F|G2|]', { onChange() {} });
  same('an upbeat is not accented', upbeat.clicks.slice(0, 3).map((c) => [c.at, c.accent]), [[0, false], [0.25, true], [0.5, false]]);
  same('the count-in leads into an upbeat', upbeat.leadIn(0).map((c) => c.accent), [false, true, false]);
  upbeat.destroy();

  // The player's sums, with a clock that stands where it is told to.
  const player = Object.assign(Object.create(Player.prototype), { whole: 2, length: 17, loop: { from: 4, to: 6 }, clicks: [], notes: [{ from: 0 }, { from: 4 }, { from: 5 }], stretches: [], now: 0, heard() { return this.now; } });
  player.begin(10, 5);
  player.begin(player.endOf(player.stretches[0]), 4);
  const at = (now) => { player.now = now; return player.position().pos; };
  same('the position through a loop: the end of one round is the start of the next', [10, 11, 11.999, 12, 13, 15.5].map((n) => Number(at(n).toFixed(3))), [5, 5.5, 6, 4, 4.5, 5.75]);
  same('the first note from a position', [0, 0.1, 4, 5.5].map((p) => player.firstFrom(p)), [0, 1, 1, 3]);
});

await part('Other views', () => {
  const places = placeOnNeck([{ pitch: 64, from: 0, to: 1, colour: 0 }, { pitch: 40, from: 0, to: 1, colour: 1 }, { pitch: 28, from: 1, to: 2, colour: 1 }]);
  check('notes find a string and a fret, low ones an octave up', [...places.values()].every((p) => p.fret >= 0 && p.fret <= 15) && [...places.values()][2].shift === 1);
  const notes = [[60, 64, 67], [57, 60, 65]].flatMap((c, i) => c.map((pitch) => ({ pitch, from: i, to: i + 1 })));
  same('chords from notes', findChords(notes, [{ from: 0, to: 1 }, { from: 1, to: 2 }], 1, false).map((c) => c.name), ['C', 'F']);
  same('GitHub page to raw file', rawAddress(new URL('https://github.com/o/r/blob/main/a/b.md?plain=1#L3')).url, 'https://raw.githubusercontent.com/o/r/main/a/b.md');
});

await part('Colours (WCAG AA), light and dark', async () => {
  const css = await text('style.css');
  const sets = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => Object.fromEntries([...m[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((v) => [v[1], v[2]])));
  const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const words = [['text', 'bg'], ['text', 'panel'], ['muted', 'bg'], ['muted', 'panel'], ['accent', 'bg'], ['accent', 'panel'], ['on-accent', 'accent'], ['error', 'bg'], ['error', 'error-bg']]
    .concat(['c0', 'c1', 'c2', 'c3', 'chords'].flatMap((c) => [[c, 'bg'], [c, 'panel'], ['on-accent', c]]));
  sets.slice(0, 2).forEach((s, i) => {
    const name = i ? 'dark' : 'light';
    for (const [a, b] of words) check(`${name}: ${a} on ${b} is at least 4.5 to 1`, ratio(s[a], s[b]) >= 4.5, ratio(s[a], s[b]).toFixed(2));
    for (const b of ['bg', 'panel']) check(`${name}: the edge of controls on ${b} is at least 3 to 1`, ratio(s.edge, s[b]) >= 3, ratio(s.edge, s[b]).toFixed(2));
  });
  check('both schemes were read', sets.length >= 2);
});

await part('Starting up', async () => {
  const seen = new Set(), todo = ['app.js'];
  for (let f; (f = todo.pop());) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of (await text(f)).matchAll(/from '\.\/([\w-]+\.js)'/g)) todo.push(m[1]);
  }
  const listed = [...(await text('start.js')).match(/FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  same('start.js asks for every file of the app, and no other', listed.sort(), [...seen].sort());
});

await part('This page', () => {
  same('called no other site', asked.filter((u) => new URL(u, location.href).origin !== location.origin), []);
});

const total = document.getElementById('total');
total.removeAttribute('data-i18n');
total.textContent = t('test.total', { passed, failed, all: passed + failed });
total.dataset.passed = passed;
total.dataset.failed = failed;
if (failed) total.style.color = 'var(--error)';
document.title = `${failed ? '✗' : '✓'} ${total.textContent}`;
