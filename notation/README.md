# Notation

A static page that opens a Markdown file, renders it, and turns every ` ```abc ` block into sheet
music with playback. No build step and no server: serve the folder as it is.

| File | What it does |
| --- | --- |
| `app.js` | Opening, saving, Markdown preview, layout and scroll sync, dialogs |
| `editor.js` | What the toolbar and keyboard do to the text |
| `remote.js` | Open from URL: GitHub and gist links to raw files, and the error messages |
| `samples.js`, `samples/` | The sample library: a list, and one Markdown file per piece |
| `i18n.js` | Every word of the interface, in English and Bulgarian |
| `score.js` | One score card: staff, transport, instruments, highlighting |
| `piano.js` | The piano keyboard and falling-notes views |
| `audio.js` | AudioContext and checked soundfont downloads |
| `abc.js` | Text only: find ABC fences, read and rewrite `%%MIDI program` per voice |
| `providers.js` | Google Drive and Dropbox behind one interface; add more here |
| `config.js` | Built-in public client IDs, and the API key and project number for Google's picker; an empty client ID means each user pastes their own |
| `privacy.html`, `privacy.js` | What the app stores and where; keep it in step with the code. Its text is in `i18n.js` too |
| `store.js` | The Recent list, drafts of unsaved text, and remembered choices |
| `vendor/` | marked, DOMPurify and abcjs, pinned |

Playback has one clock. abcjs renders the audio into a buffer, and the staff highlight and piano keys
are looked up from that buffer's position on the AudioContext clock.

Sign-in: Dropbox uses the authorization code flow with PKCE and refresh tokens. Google's token endpoint
wants a client secret from web clients even with PKCE, so Drive uses Google's browser token flow, which
lasts about an hour per sign-in.

Google Drive access uses only the `drive.file` scope: the app sees the files it created, and any file the
person picks with Google's Picker, which is loaded from `apis.google.com` when first asked for. The Picker's
API key is restricted by website, so the page's `no-referrer` policy is relaxed while the Picker is open.

Instrument samples come from `https://paulrosen.github.io/midi-js-soundfonts/` at play time.
A new cloud host must also be added to the Content-Security-Policy in `index.html`.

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
