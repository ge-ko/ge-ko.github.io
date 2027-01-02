// Names of voices and parts, for show. A name comes from the score, where it stays as
// its author wrote it; here a common one is given in the language of the interface.
// The names are the `part.…` texts in i18n.js: the English text is what is recognised.
import { dictionaries, t } from './i18n.js';

const tidy = (name) => name.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const known = new Map(Object.entries(dictionaries.en).filter(([id]) => id.startsWith('part.')).map(([id, name]) => [tidy(name), id]));

// The whole name must be a known one; a number may follow, as in “Violin 2”.
export function partId(name) {
  const whole = known.get(tidy(name));
  if (whole) return { id: whole, number: '' };
  const m = tidy(name).match(/^(.+?) (\d{1,2}|i{1,3}|iv)$/);
  return m && known.has(m[1]) ? { id: known.get(m[1]), number: ` ${m[2].toUpperCase()}` } : null;
}
export function partName(name) {
  const part = name && partId(name);
  if (!part) return name;
  const text = t(part.id);
  // In the same language the author's own spelling stands.
  return text === dictionaries.en[part.id] ? name : text + part.number;
}

// An option for abcjs: the names it draws beside the staves, changed after it has read the
// ABC and before it draws. So the text, and every position in it, stays what it was.
// abcjs keeps one set of signs for a key that changes inside the music, placed for whichever staff it
// read last, so a bass staff could show them at the treble's height. This puts each where its clef has it.
const HEIGHT = { F: 3, G: 4, A: 5, B: 6, c: 7, d: 8, e: 9, f: 10, g: 11 };
export function placeSignatures(tune) {
  for (const line of tune.lines) for (const staff of line.staff || []) for (const voice of staff.voices) {
    let clef = staff.clef?.type || '';
    for (const e of voice) {
      if (e.el_type === 'clef') clef = e.type || '';
      const down = /^treble/.test(clef) ? 0 : /^bass/.test(clef) ? 2 : null;
      if (e.el_type === 'key' && down !== null) e.accidentals = e.accidentals?.map((a) => a.note in HEIGHT ? { ...a, verticalPos: HEIGHT[a.note] - down } : a);
    }
  }
}

// When abcjs re-flows a score, a key or metre that changed between two lines becomes one object in
// every voice of its staff. Drawing renames that object, so the next voice would show abcjs's own
// “element type keySignature” instead. Here each voice gets its own. A change that now opens a
// line goes where the line's key is, and one that only repeats the key in force is left out.
export function ownSignatures(tune) {
  const signs = (key) => (key?.accidentals || []).filter((a) => a.acc !== 'natural');
  const same = (a, b) => signs(a).map((s) => s.acc + s.note).join() === signs(b).map((s) => s.acc + s.note).join();
  const opening = (voice) => {
    const end = voice.findIndex((e) => e.el_type === 'note' || e.el_type === 'bar');
    return voice.slice(0, end < 0 ? voice.length : end).findLast((e) => e.el_type === 'key');
  };
  for (const line of tune.lines) for (const staff of line.staff || []) {
    const first = staff.voices.map(opening);
    if (first[0] && first.every((key) => key && same(key, first[0]))) {
      const { root, acc, mode } = first[0];
      staff.key = { root, acc, mode, accidentals: signs(first[0]) };
    }
    staff.voices = staff.voices.map((voice) => {
      let now = staff.key;
      return voice.filter((e) => {
        if (e.el_type !== 'key') return true;
        const again = same(e, now);
        now = e;
        return !again;
      }).map((e) => ['key', 'meter', 'clef'].includes(e.el_type) ? { ...e } : e);
    });
  }
}

export function showPartNames(tune) {
  for (const line of tune.lines) for (const staff of line.staff || []) {
    if (Array.isArray(staff.title)) staff.title = staff.title.map((name) => typeof name === 'string' ? partName(name) : name);
  }
}
