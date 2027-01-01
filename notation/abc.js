// Pure text helpers: find ```abc fences in Markdown, and read or rewrite the
// General MIDI program of each voice in a piece of ABC. No DOM in here.

/* ---------- Markdown fences ---------- */

// Returns every ```abc fence, in document order, with where its lines sit.
// `text` must use \n line endings.
export function findAbcFences(text) {
  const lines = text.split('\n');
  const fences = [];
  let open = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!open) {
      const m = line.match(/^((?:\s|>|[-*+]\s|\d+[.)]\s)*)(`{3,}|~{3,})\s*([^`]*)$/);
      if (m) open = { mark: m[2], first: i + 1, isAbc: /^abc(\s|$)/i.test(m[3]), indent: m[1].replace(/[^\s>]/g, ' ') };
    } else {
      const close = line.match(/^[\s>]*(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === open.mark[0] && close[1].length >= open.mark.length) {
        if (open.isAbc) fences.push(finish(open, i));
        open = null;
      }
    }
  }
  if (open && open.isAbc) fences.push(finish(open, lines.length));
  return fences;

  function finish(o, end) {
    const body = lines.slice(o.first, end).map((l) => stripPrefix(l, o.indent));
    return { first: o.first, end, indent: o.indent, content: body.join('\n') };
  }
}

function stripPrefix(line, indent) {
  let i = 0;
  while (i < indent.length && i < line.length && /[\s>]/.test(line[i])) i++;
  return line.slice(i);
}

export function replaceFence(text, index, content) {
  const fence = findAbcFences(text)[index];
  if (!fence) return text;
  const lines = text.split('\n');
  const body = content.split('\n').map((l) => fence.indent + l);
  lines.splice(fence.first, fence.end - fence.first, ...body);
  return lines.join('\n');
}

// One fence may hold several tunes; each X: line after the first starts a new one.
export function splitTunes(content) {
  const starts = [...content.matchAll(/^X:/gm)].map((m) => m.index).slice(1);
  const out = [];
  let from = 0;
  for (const s of starts) { out.push(content.slice(from, s)); from = s; }
  out.push(content.slice(from));
  return out;
}

/* ---------- Voices and programs ---------- */

const PROGRAM = /MIDI\s+program\s+(\d+)(?:[ \t]+(\d+))?/;

// General MIDI numbers as %%MIDI program writes them, from 0.
const PIANO = 0, CHOIR = 52;
const SINGERS = ['soprano', 'mezzo', 'alto', 'tenor', 'tenore', 'baritone', 'choir', 'chorus', 'voice', 'voices', 'vocal', 'vocals', 'singer', 'singers', 'canto', 'satb', 'high', 'low',
  'сопран', 'мецосопран', 'мецо', 'алт', 'тенор', 'баритон', 'хор', 'глас', 'гласове', 'вокал', 'вокали', 'певец', 'певица', 'висок', 'нисък', 'високи', 'ниски'];
const BASSES = ['bass', 'basso', 'бас']; // a singer among singers, else most likely an instrument
const ASIDE = ['solo', 'part', 'i', 'ii', 'iii', 'iv', 'first', 'second', 'third', 'fourth', 'upper', 'lower', 'соло', 'партия', 'първи', 'втори', 'трети', 'четвърти', 'горен', 'долен'];
// The instrument of a voice that names none: a choir for the voices of a choir, else the
// piano. Every word has to fit, so “Alto sax” and “Bass guitar” are not taken for singers.
export function programByName(name, names = []) {
  const words = (s) => s.toLowerCase().match(/[\p{L}]+/gu) || [];
  const sings = (s, more = []) => words(s).every((w) => SINGERS.includes(w) || ASIDE.includes(w) || more.includes(w)) && words(s).some((w) => SINGERS.includes(w) || more.includes(w));
  return sings(name) || (sings(name, BASSES) && names.some((n) => sings(n))) ? CHOIR : PIANO;
}

// The voices that %%score or %%staves puts in one bracket or brace, as lists of ids: [[1, 2, 3, 4], [5, 6]].
export function voiceGroups(abc) {
  const line = abc.match(/^%%\s*(?:score|staves)\s+(.*)$/m)?.[1] || '';
  return [...line.matchAll(/\[([^\]]*)\]|\{([^}]*)\}/g)].map((m) => (m[1] ?? m[2]).match(/[^\s(){}[\]|*]+/g) || []).filter((g) => g.length > 1);
}

// Walks the ABC once. Returns the voices in order of appearance, and enough
// position information to say which voice and which program any character has.
export function readVoices(abc) {
  const voices = new Map();
  const spans = [];        // body: { from, voice }
  const headerPrograms = []; // { voice|null, value, at, len }
  let inHeader = true;
  let current = null;
  let kLineEnd = -1;
  let kLineStart = -1;

  const get = (id) => {
    if (!voices.has(id)) voices.set(id, { id, name: '', programs: [], firstMusic: -1, anchor: null });
    return voices.get(id);
  };
  const nameOf = (rest) => {
    const m = rest.match(/(?:^|\s)(?:name|nm)\s*=\s*(?:"([^"]*)"|(\S+))/);
    return m ? (m[1] ?? m[2]).replace(/\\n/g, ' ').trim() : '';
  };
  const program = (str, base) => {
    const m = str.match(PROGRAM);
    if (!m) return null;
    const value = m[2] ?? m[1];            // "program 74" or "program <channel> 74"
    const at = base + m.index + m[0].length - value.length;
    return { value: Math.min(127, Number(value)), at, len: value.length };
  };
  const use = (id, pos, anchor) => {
    const v = get(id);
    if (!v.anchor) v.anchor = anchor;
    current = id;
    spans.push({ from: pos, voice: id });
    return v;
  };

  let pos = 0;
  for (const line of abc.split('\n')) {
    const start = pos;
    pos += line.length + 1;
    const directive = /^(%%|I:)\s*MIDI\s+program/.test(line);
    const voiceLine = line.match(/^V:\s*([^\s\]]+)(.*)$/);

    if (inHeader) {
      if (voiceLine) {
        current = voiceLine[1];
        const v = get(current);
        v.name = nameOf(voiceLine[2]) || v.name;
      } else if (directive) {
        const p = program(line, start);
        if (p) headerPrograms.push({ ...p, voice: current });
      } else if (/^K:/.test(line)) {
        inHeader = false;
        kLineStart = start;
        kLineEnd = start + line.length;
        current = null;
      }
      continue;
    }

    if (voiceLine) {
      const v = use(voiceLine[1], start, { type: 'line', at: start + line.length });
      v.name = nameOf(voiceLine[2]) || v.name;
      continue;
    }
    if (directive) {
      const p = program(line, start);
      if (p) voiceNow(start).programs.push(p);
      continue;
    }
    if (!line.trim() || /^%/.test(line) || /^[A-Za-z+]:/.test(line)) continue;

    // A music line: step through its inline fields.
    let i = 0;
    const field = /\[([A-Za-z]):([^\]]*)\]/g;
    for (let m; (m = field.exec(line)); ) {
      music(line.slice(i, m.index), start + i);
      i = m.index + m[0].length;
      if (m[1] === 'V') {
        const id = m[2].trim().split(/\s+/)[0];
        const v = use(id, start + m.index, { type: 'inline', at: start + i });
        v.name = nameOf(m[2]) || v.name;
      } else if (m[1] === 'I') {
        const p = program(m[2], start + m.index + 3);
        if (p) voiceNow(start + m.index).programs.push(p);
      }
    }
    music(line.slice(i), start + i);
  }

  function voiceNow(at) {
    // Music with no V: yet belongs to the first declared voice, or to a lone one.
    if (current === null) use(voices.size ? voices.keys().next().value : '1', at, { type: 'line', at: kLineEnd });
    return get(current);
  }
  function music(str, at) {
    const text = str.replace(/%.*$/, '');
    if (!text.trim()) return;
    const v = voiceNow(at);
    if (v.firstMusic < 0) v.firstMusic = at;
  }

  // A header program is for all voices when it comes before any V:, or when the
  // only one comes after the last V: (abcjs reads that as global too).
  const list = [...voices.values()].filter((v) => v.firstMusic >= 0);
  const declared = [...voices.keys()];
  let common = headerPrograms.filter((p) => p.voice === null).pop() || null;
  const specific = headerPrograms.filter((p) => p.voice !== null);
  if (specific.length === 1 && declared.length > 1 && !common) {
    const headerVoices = [...abc.slice(0, Math.max(0, kLineStart)).matchAll(/^V:\s*([^\s\]]+)/gm)].map((m) => m[1]);
    if (headerVoices.length > 1 && specific[0].voice === headerVoices[headerVoices.length - 1]) common = specific.pop();
  }
  for (const v of list) {
    v.header = specific.filter((p) => p.voice === v.id).pop() || null;
    v.common = common;
    const early = v.programs.filter((p) => p.at < v.firstMusic).pop();
    v.governing = early || v.header || (list.length === 1 ? common : null);
    v.explicit = Boolean(early || v.header || common);
    v.program = (early || v.header || common)?.value ?? programByName(v.name, list.map((x) => x.name));
  }
  return { voices: list, spans, kLineStart, kLineEnd };
}

export function voiceAt(info, char) {
  let found = info.voices[0]?.id;
  for (const s of info.spans) { if (s.from > char) break; found = s.voice; }
  return found;
}

// The program in force for a note of `id` written at `char`.
export function programAt(info, id, char) {
  const v = info.voices.find((x) => x.id === id);
  if (!v) return 0;
  let value = v.program;
  for (const p of v.programs) if (p.at < char) value = p.value;
  return value;
}

// %%MIDI vol, the velocity of a voice. abcjs uses it for one note only and then goes back to
// its own 105, 95 and 85; here it holds, as the line is meant, until the next one, or until
// the music says something else about loudness: a dynamic such as !p!, or %%MIDI beat.
// Returns at(id, char): the velocity for a note written there, or null for abcjs's own.
export function readVelocities(abc, info) {
  const first = new Map(), marks = []; // in the header: voice or null -> velocity; in the body: { id, at, value }
  let pos = 0, current = null;
  const value = (s) => s.match(/^\s*MIDI\s+vol\s+(\d+)/i)?.[1];
  for (const line of abc.split('\n')) {
    const start = pos, directive = line.match(/^(?:%%|I:)(.*)$/);
    pos += line.length + 1;
    if (start < info.kLineStart) {
      current = line.match(/^V:\s*([^\s\]]+)/)?.[1] ?? current;
      const v = directive && value(directive[1]);
      if (v) first.set(current, Math.min(127, Number(v)));
      continue;
    }
    const mark = (at, v) => marks.push({ id: voiceAt(info, at), at, value: v });
    if (directive) {
      const v = value(directive[1]);
      if (v) mark(start, Math.min(127, Number(v)));
      else if (/^\s*MIDI\s+beat\s/i.test(directive[1])) mark(start, null);
    } else if (!/^%|^[A-Za-z+]:/.test(line)) {
      for (const m of line.replace(/%.*$/, '').matchAll(/\[I:([^\]]*)\]|[!+](?:p{1,4}|mp|mf|f{1,4}|sfz|[<>]\(|crescendo\(|diminuendo\()[!+]/g)) {
        const v = m[1] === undefined ? null : value(m[1]);
        if (v !== undefined) mark(start + m.index, v === null ? null : Math.min(127, Number(v)));
      }
    }
  }
  return (id, char) => {
    const last = marks.findLast((m) => m.id === id && m.at <= char);
    return last ? last.value : first.get(id) ?? first.get(null) ?? null;
  };
}

// Returns new ABC in which voice `id` starts on program `value`.
export function setVoiceProgram(abc, id, value) {
  const info = readVoices(abc);
  const v = info.voices.find((x) => x.id === id);
  if (!v) return abc;
  const put = (at, len, s) => abc.slice(0, at) + s + abc.slice(at + len);
  if (v.governing) return put(v.governing.at, v.governing.len, String(value));
  if (info.voices.length === 1 && v.anchor.at === info.kLineEnd) {
    return put(info.kLineStart, 0, `%%MIDI program ${value}\n`);
  }
  if (v.anchor.type === 'inline') return put(v.anchor.at, 0, `[I:MIDI program ${value}]`);
  return put(v.anchor.at, 0, `\n%%MIDI program ${value}`);
}

/* ---------- Drums ---------- */

const CHANNEL = /^(?:%%|I:)\s*MIDI\s+channel\s+10\s*$/;

// Returns new ABC in which voice `id` is a drum kit: MIDI channel 10 from its first note.
export function setVoiceDrums(abc, id) {
  const v = readVoices(abc).voices.find((x) => x.id === id);
  if (!v) return abc;
  const at = v.firstMusic;
  const alone = at === 0 || abc[at - 1] === '\n';
  return abc.slice(0, at) + (alone ? '%%MIDI channel 10\n' : '[I:MIDI channel 10]') + abc.slice(at);
}

// Returns new ABC in which voice `id` is no longer on the drum channel.
export function clearVoiceDrums(abc, id) {
  const info = readVoices(abc);
  const single = info.voices.length === 1;
  let pos = 0;
  return abc.split('\n').flatMap((line) => {
    const at = pos;
    pos += line.length + 1;
    const mine = at < info.kLineStart ? single : voiceAt(info, at) === id;
    if (CHANNEL.test(line)) return mine ? [] : [line];
    return [line.replace(/\[I:\s*MIDI\s+channel\s+10\s*\]/g, (field, i) => voiceAt(info, at + i) === id ? '' : field)];
  }).join('\n');
}
