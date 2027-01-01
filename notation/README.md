# Notation

A static page that opens a Markdown file, renders it, and turns every ` ```abc ` block into sheet
music with playback. No build step and no server: serve the folder as it is.

| File | What it does |
| --- | --- |
| `app.js` | Opening, saving, Markdown preview, layout and scroll sync, dialogs |
| `editor.js` | What the toolbar and keyboard do to the text |
| `remote.js` | Open from URL: GitHub and gist links to raw files, and the error messages |
| `samples.js`, `samples/` | The sample library: a list, and one Markdown file per piece. `samples/book/` is the example book (Open a book → Example book) |
| `i18n.js` | Every word of the interface, in English and Bulgarian |
| `score.js` | One score card: staff, transport, seek bar, mixer, highlighting, keyboard, full screen |
| `player.js` | Plans the notes, loops, metronome and count-in on the audio clock, and says where the music is |
| `effects.js` | Reverb, echo, tone and compressor, their presets, and the output that every score shares |
| `views.js` | Guitar neck and tablature, chords and words, waveform |
| `picker.js` | The searchable instrument list, and panels that open under a button |
| `piano.js` | The piano keyboard and falling-notes views |
| `audio.js` | AudioContext, and the soundfont's notes, downloaded and decoded |
| `abc.js` | Text only: find ABC fences, read and rewrite `%%MIDI program` and the drum channel per voice |
| `providers.js` | Google Drive and Dropbox behind one interface; add more here |
| `github.js` | Documents in a GitHub repository, with a personal access token |
| `folders.js` | One interface to a folder on the device, GitHub, Drive or Dropbox; books use it |
| `books.js` | A book without its page: links, front matter, contents, search |
| `config.js` | Built-in public client IDs, and the API key and project number for Google's picker; an empty client ID means each user pastes their own |
| `privacy.html`, `privacy.js` | What the app stores and where; keep it in step with the code. Its text is in `i18n.js` too |
| `store.js` | The Recent list, drafts of unsaved text, and remembered choices |
| `vendor/` | marked, DOMPurify and abcjs, pinned |

Playback has one clock, the AudioContext's. abcjs works out the notes; `player.js` starts each one a little ahead of time
through its voice's own volume and pan. The staff, keys and other views ask it for the position on every frame. It carries the
audio clock on the page's smoother one, so that they do not jitter. Positions are in whole notes, so a new tempo moves nothing.

An instrument chosen in the mixer is written into the ABC. Volume, pan, mute, solo and transpose are not: they last as long as
the document is open. With neutral effects, or bypassed, the sound takes a straight path that adds nothing and no delay.

Sign-in: Dropbox uses the authorization code flow with PKCE and refresh tokens. Google's token endpoint
wants a client secret from web clients even with PKCE, so Drive uses Google's browser token flow, which
lasts about an hour per sign-in.

Google Drive access uses only the `drive.file` scope: the app sees the files it created, and any file the
person picks with Google's Picker, which is loaded from `apis.google.com` when first asked for. The Picker's
API key is restricted by website, so the page's `no-referrer` policy is relaxed while the Picker is open.

Instrument samples come from `https://paulrosen.github.io/midi-js-soundfonts/` at play time.
A new cloud host must also be added to the Content-Security-Policy in `index.html`.

## Books

A book is a folder of Markdown files and an index whose links are its contents, in order. The index is the first of `index`,
`_index`, `summary`, `contents`, `toc` or `readme` (`.md`); if there is none the app asks. Nested lists nest. An optional `---` block
at the top of the index gives `title`, `author` and `language`. Chapters are read when first wanted and saved one by one to where they
came from. Each chapter is an entry in the browser's history; Alt+Page Up and Alt+Page Down turn the page.

**Google Drive.** Under `drive.file`, picking a folder does not let the app see the files in it. So the person picks the folder and
then the files, in Google's own picker. Their IDs are kept with the book in the Recent list.

**GitHub conflicts.** When GitHub refuses a save, the file is read again. If it is still the version the text is based on, the
save is tried once more. If someone changed it, nothing is overwritten and the app offers to save under a new name.

**Safari and Firefox** cannot write to a picked folder: a book opens to read, and saving a chapter downloads it or puts it elsewhere.

## Adding to it

**Words.** No interface text goes in the other files. Add an id to every dictionary in `i18n.js`, then use `t('id')`
in code or `data-i18n`, `data-i18n-html` and `data-i18n-attr` in HTML. Text set from code also has to be redrawn in the
`onLanguage` handler in `app.js`, or in `relabel()` for a score card. `gaps()` lists ids that a language lacks.

**Samples.** Add a Markdown file to `samples/` that starts with its source and copyright status, a line in `samples.js`, and
`s.<id>.title`, `.by` and `.note` in every language. Use only public-domain works or original pieces.

**Scores.** A percussion voice needs `clef=perc`, `%%MIDI channel 10` and a `%%percmap` line for each written note.
`%%MIDI swing 66` swings the off-beat eighths; abcjs parses that line but does not act on it, so `score.js` does.

The preview redraws 200 ms after the last key, and replaces only the blocks that changed. A score is redrawn 500 ms after
its own text changed. `connect-src` allows any https host because “Open from URL” reads whatever address is pasted.
