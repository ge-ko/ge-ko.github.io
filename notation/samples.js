// The sample library. Each piece is a file in samples/; its title, origin and
// note are in i18n.js as s.<id>.title, s.<id>.by and s.<id>.note.
export const samples = [
  { id: 'first-steps', category: 'classical', key: 'G+D' },
  { id: 'corelli-trio', category: 'classical', key: 'F' },
  { id: 'chopin-mazurka', category: 'classical', key: 'C#m' },
  { id: 'satie-gymnopedie', category: 'classical', key: 'D' },
  { id: 'greensleeves', category: 'classical', key: 'Am' },
  { id: 'back-step-blues', category: 'blues', key: 'F' },
  { id: 'corner-table-swing', category: 'jazz', key: 'Bb' },
  { id: 'late-ferry-bossa', category: 'jazz', key: 'Dm' },
  { id: 'paper-lanterns', category: 'pop', key: 'C' },
  { id: 'garage-door', category: 'rock', key: 'Em' },
  { id: 'mirror-floor', category: 'disco', key: 'Am' },
  { id: 'korobeiniki', category: 'russian', key: 'Am' },
  { id: 'beryoza', category: 'russian', key: 'Am' },
  { id: 'slava', category: 'russian', key: 'E' },
  { id: 'la-giovinetta', category: 'italian', key: 'Gm' },
  { id: 'handel-lascia', category: 'italian', key: 'D' },
  { id: 'donna-mobile', category: 'italian', key: 'Bb' },
];
// Whole books, opened as books. dir is the folder. The title and language are the book's own,
// in the front matter of its index.md, so there is nothing to translate here.
export const books = [
  { id: 'theory-ru', dir: 'samples/theory-ru/' },
  { id: 'theory-en', dir: 'samples/theory-en/' },
  { id: 'theory-zh', dir: 'samples/theory-zh/' },
  { id: 'theory-bg', dir: 'samples/theory-bg/' },
  { id: 'abc-en', dir: 'samples/abc-en/' },
  { id: 'abc-bg', dir: 'samples/abc-bg/' },
  { id: 'anthems', dir: 'samples/anthems/' },
  { id: 'mandolin', dir: 'samples/mandolin/' },
  { id: 'scales', dir: 'samples/scales/' },
];
export const categories = ['books', ...new Set(samples.map((s) => s.category))];
