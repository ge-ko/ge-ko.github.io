// Is a piece of ABC something this app can draw and play? The assistant's replies go
// through here before they may touch a document. Nothing in here changes the page.
import { findAbcFences, splitTunes } from './abc.js';

// Lines that start with %% and that abcjs, or this app, acts on.
const MIDI = ['program', 'channel', 'transpose', 'gchord', 'gchordon', 'gchordoff', 'bassprog', 'chordprog', 'bassvol', 'chordvol', 'drum', 'drumon', 'drumoff', 'drumbars',
  'drummap', 'swing', 'vol', 'volinc', 'beat', 'beataccents', 'nobeataccents', 'beatstring', 'beatmod', 'gracedivider', 'control', 'c', 'gchordbars', 'rtranspose', 'grace', 'temperament'];
const DIRECTIVES = ['midi', 'score', 'staves', 'percmap', 'stretchlast', 'barsperstaff', 'measurenb', 'barnumbers', 'setbarnb', 'landscape', 'papersize', 'pagewidth', 'pageheight', 'staffwidth',
  'scale', 'titlefont', 'subtitlefont', 'composerfont', 'vocalfont', 'gchordfont', 'annotationfont', 'tempofont', 'partsfont', 'textfont', 'wordsfont', 'infofont', 'voicefont', 'measurefont', 'footerfont', 'headerfont', 'historyfont', 'repeatfont', 'tripletfont',
  'titleleft', 'titlecaps', 'text', 'center', 'begintext', 'endtext', 'sep', 'vskip', 'newpage', 'topmargin', 'botmargin', 'leftmargin', 'rightmargin', 'topspace', 'titlespace', 'subtitlespace', 'composerspace', 'musicspace', 'partsspace', 'wordsspace',
  'vocalspace', 'textspace', 'infospace', 'staffsep', 'sysstaffsep', 'systemsep', 'maxstaffsep', 'maxsysstaffsep', 'linesep', 'parskip', 'maxshrink', 'graceslurs', 'flatbeams', 'jazzchords', 'accentabove', 'germanalphabet', 'visualtranspose', 'visualtranspose', 'voicescale', 'voicecolor',
  'abc-copyright', 'abc-creator', 'abc-version', 'abc-charset', 'abc-edited-by', 'header', 'footer', 'indent', 'splittune', 'measurebox', 'nobarcheck', 'oneperpage', 'dynalign', 'squarebreve', 'bagpipes', 'map', 'deco', 'decoration', 'continueall', 'infoname', 'gchordbox', 'pos', 'setfont-1', 'setfont-2', 'setfont-3', 'setfont-4', 'format', 'stafftopmargin', 'freegchord', 'printtempo', 'linewarn', 'keywarn', 'timewarn', 'exprabove', 'exprbelow', 'dynabove', 'vocalabove', 'initialclef'];

const plainText = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent;

// What is wrong with one tune, as [{ id, values }] for i18n.js. Empty when it is fine.
export function checkTune(abc) {
  const problems = [];
  const say = (id, values = {}) => problems.push({ id: `abc.${id}`, values });
  const lines = abc.split('\n');
  const key = lines.findIndex((l) => /^K:/.test(l));
  const head = key < 0 ? lines : lines.slice(0, key + 1);
  for (const field of ['X', 'T', 'M', 'L', 'K']) {
    if (!head.some((l) => l.startsWith(`${field}:`) && l.slice(2).trim())) say('missing', { field });
  }
  const first = lines.find((l) => l.trim());
  if (first && !/^X:/.test(first)) say('firstX');
  for (const line of lines) {
    const d = line.match(/^%%\s*([\w-]+)(?:[\s=]+(\S+))?/) || (/^%%/.test(line) ? [line, line.slice(2).trim(), ''] : null);
    if (!d) continue;
    if (!DIRECTIVES.includes(d[1].toLowerCase())) say('directive', { name: `%%${d[1]}` });
    else if (/^midi$/i.test(d[1]) && !MIDI.includes((d[2] || '').toLowerCase())) say('directive', { name: `%%MIDI ${d[2] || ''}`.trim() });
  }
  for (const m of abc.matchAll(/^%%\s*MIDI\s+program\s+(?:\d+\s+)?(\d+)/gim)) if (Number(m[1]) > 127) say('program', { n: m[1] });
  if (problems.length) return problems; // the parser would only repeat them in its own words
  try {
    const tune = window.ABCJS.renderAbc(document.createElement('div'), abc, {})[0];
    for (const w of tune.warnings || []) say('parser', { text: plainText(w) });
    const sounds = tune.setUpAudio({}).tracks.some((track) => track.some((e) => e.cmd === 'note'));
    if (!sounds) say('noNotes');
  } catch (e) {
    say('parser', { text: e.message });
  }
  return problems;
}

// Every ABC block of some Markdown that is wrong: [{ block, problems }]. `known` are blocks
// that need no check, because they were there before.
export function checkMarkdown(text, known = new Set()) {
  const bad = [];
  for (const { content, end } of findAbcFences(text)) {
    if (known.has(content)) continue;
    const problems = splitTunes(content).flatMap(checkTune);
    if (end >= text.split('\n').length) problems.push({ id: 'abc.open', values: {} }); // the block never closes
    if (problems.length) bad.push({ block: content, problems });
  }
  return bad;
}
