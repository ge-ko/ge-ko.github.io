# Notation

A static page that opens a Markdown file, renders it, and turns every ` ```abc ` block into sheet
music with playback. No build step and no server: serve the folder as it is.

| File | What it does |
| --- | --- |
| `app.js` | Opening, saving, the document's blocks and editing them in place, dialogs |
| `blocks.js` | Splits a document into blocks, and moves or removes one; pure text |
| `richtext.js` | Rich text to Markdown and back, and which blocks may not be rich text |
| `rich.js` | The rich text area: palette, keys, pasting |
| `editor.js` | What the toolbar and keyboard do to the text |
| `remote.js` | Open from URL: GitHub and gist links to raw files, and the error messages |
| `samples.js`, `samples/` | The sample library: a list, and one Markdown file per piece. `samples/book/` is the example book (Open a book → Example book) |
| `scores/` | Ready-made scores, one Markdown file each, to open with Open from URL or from the repository |
| `i18n.js` | Every word of the interface, in English and Bulgarian |
| `score.js` | One score card: staff, transport, seek bar, mixer, highlighting, keyboard, full screen |
| `player.js` | Plans the notes, loops, metronome and count-in on the audio clock, and says where the music is |
| `effects.js` | Reverb, echo, tone and compressor, their presets, and the output that every score shares |
| `views.js` | Guitar neck and tablature, chords and words, waveform |
| `assistant.js` | The assistant's providers: what is sent, how answers are read, keys, size limits |
| `assist-panel.js` | The assistant's panel, and putting an answer into the document |
| `abccheck.js` | Whether a piece of ABC is sound; an answer must pass before it is inserted |
| `device-worker.js` | The small model of “On this device”, away from the page |
| `live.js` | Messages for screen readers |
| `test.html`, `test.js` | The self-check |
| `parts.js` | Common voice names in the language of the interface, for show only; the score keeps its own |
| `start.js` | Loads the app with its newest files. **A new module has to be added to its list**; `test.html` notices if it is not |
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

Google Drive access asks for two scopes. `drive.readonly` reads the whole Drive, so that links between the files of a book can be
followed; `drive.file` is for saving, and covers the files the app created and those picked with Google's Picker. Someone may refuse
the first: then only created and picked files are there. Both must be listed under Data Access in the Google Cloud project.
`drive.readonly` is a restricted scope: until Google has verified the app, people see a warning and at most 100 can connect.
The access token is in localStorage, which every page on the same origin can read.

The Picker is loaded from `apis.google.com` when first asked for. The Picker's
API key is restricted by website, so the page's `no-referrer` policy is relaxed while the Picker is open.

Instrument samples come for the scores of the open document, after the first tap or key on the page (not with the browser's data
saver on). `soundUrl()` in `audio.js` says from where: the Salamander piano from `educandu.github.io`, Musyng Kite for the rest from
`paulrosen.github.io`, or FluidR3 for both with “Light” in Settings. General MIDI has no mandolin, so program 106 (the shamisen)
is ours, in `soundfonts/shamisen-mp3/`: one file per semitone from G3 to D7, made from ten CC0 recordings of
https://github.com/0x4D44/ferrosintesis. They last about a second, so a long note fades early.

iOS can stop an AudioContext at any time, above all during a long download. So `wakeAudio()` runs inside the tap and plays one silent
sample there, and a score enters `playing` only through `start()` in `score.js`, which first sees the audio clock move. If it does not,
the card goes back to Play and says so; the next tap gets a new context.
A new cloud host must also be added to the Content-Security-Policy in `index.html`.

## Links to share

They work from a message on a phone; nothing has to be pressed.

- `https://ge-ko.github.io/notation/?book=anthems` opens a book of the library, by its `id` in `samples.js`; `&file=sweden.md` opens that
  chapter. While such a book is open its link is in the address bar, ready to copy. An unknown id shows the start page.
- `https://ge-ko.github.io/notation/?sample=first-steps` opens a single sample of the library.
- `https://ge-ko.github.io/notation/?url=https%3A%2F%2Fexample.com%2Fsong.md` opens a document from an address, as Open from URL does.
  The address has to be encoded (`encodeURIComponent`).

After any of them, `#` and a heading's id, or `#blk-` and the number of a block, goes to that place. The clipper beside every block
copies such a link. A file from someone's device or cloud has no address that others can open, so there it does not show.

## Books

A book is a folder of Markdown files and an index whose links are its contents, in order. The index is the first of `index`,
`_index`, `summary`, `contents`, `toc` or `readme` (`.md`); if there is none the app asks. Nested lists nest. An optional `---` block
at the top of the index gives `title`, `author` and `language`. A title is never translated: the Books list shows it as the
index has it, with the book's language named in the language of the interface. In a book the names beside the staves stay as written too. Chapters are read when first wanted and saved one by one to where they
came from. Each chapter is an entry in the browser's history; Alt+Page Up and Alt+Page Down turn the page.

**Google Drive.** A single file opened from Drive becomes a book with its folder when a link in it to another Markdown file is
followed; the file is found by its name in the same folder. Without `drive.readonly` the app cannot see into a folder, so the
person picks the files in Google's own picker, and their IDs are kept with the book in the Recent list.

**GitHub conflicts.** When GitHub refuses a save, the file is read again. If it is still the version the text is based on, the
save is tried once more. If someone changed it, nothing is overwritten and the app offers to save under a new name.

**Safari and Firefox** cannot write to a picked folder: a book opens to read, and saving a chapter downloads it or puts it elsewhere.

## Assistant

The visitor brings a key for OpenAI, Anthropic or Google Gemini, or runs a small model in the page with WebGPU. The app ships no key, and
calls no provider without one. Keys are in localStorage as `notation.assistant.key.<provider>` and go in a header to their own provider,
straight from the page. The model list comes from the provider; `fallback` in `assistant.js` is used until then and needs a look
now and then. “On this device” is shown but switched off (`offered: false` in `assistant.js`): GitHub's secret scanning refused its library, transformers.js 4.4.0,
and that block is not to be overridden. To switch it on, put a library that passes, and the ONNX engine, in `vendor/transformers/` and take the line out. It then loads its engine from `vendor/transformers/` and the weights from `huggingface.co`, after a press on a button that
says how much that is; the browser keeps them in the cache named `transformers-cache`.

An answer changes nothing by itself. Before it is inserted, every ABC block that would be new in the document goes through
`abccheck.js`. A block that fails is shown with what is wrong, and nothing is inserted.

`connect-src https:` in the page's security policy already covers the providers' hosts; the worker needs `worker-src 'self'`.

## Keyboard shortcuts

| Keys | What they do |
| --- | --- |
| Space | Play or pause |
| ← → | One bar back or forward; on the view tabs, the next view |
| ↑ ↓ | Volume, once a score has been used |
| Esc | Leave full screen, a panel or a dialog; in a section being edited, done |
| Ctrl/⌘+S | Save |
| Ctrl/⌘+Enter | Edit the section in focus, and done; in the assistant, send |
| Ctrl/⌘+Z | Outside a text field: take back the last move, deletion or edit of a section |
| Alt+Page Up, Alt+Page Down | Previous or next chapter of a book |
| Ctrl/⌘+B, I, K | Bold, italic, link |
| Tab, Shift+Tab | Indent or outdent in the editor; Esc first, to move on |
| Delete | On a loop handle: loop the whole piece again |

In sight are only back to the start, play, the seek bar, the volume, the views and the settings button; the rest is in `.settings`, folded at first.
That bar is pinned to the top, playing or not. On a phone the page's own bar scrolls away for it.
The buttons are inline SVG shapes from `ICONS` in `score.js`; `face()` sets the shape and the name together.

## Instruments

`%%MIDI program N` in the score decides, per voice or for all; N counts from 0 (0 piano, 52 Choir Aahs). A voice without one is given
an instrument by its name in `programByName()` in `abc.js`: a choir for soprano, alto, tenor, choir and the like (bass only next to those), else the piano.
`%%MIDI vol N` is the velocity of a voice, from there on, until the next one or a dynamic; abcjs itself would use it for a single note
(`readVelocities()` in `abc.js`). The player turns velocity into gain the same way for all voices, and its one overall gain keeps their balance.
The Instruments button sets a whole group at once; the groups are the brackets and braces of `%%score`.

## Names of voices

A `name="Right hand"` in the ABC is shown in the language of the interface, if it is one of the `part.…` texts in `i18n.js` (a number may follow,
as in “Violin 2”). Any other name is shown as written. The document is never changed. To add a name, add a `part.…` line in both languages.

## Accessibility

Text is at least 4.5 to 1 and the edges of controls 3 to 1 in both colour schemes; `test.html` measures it. On a touch screen every
target is at least 44 pixels. With reduced motion the falling notes, the tablature and the seek bar move in steps, not smoothly.
Messages go through `announce()` in `live.js`: a live region that is hidden and then shown is often not read.

## Testing

Open `test.html` in a browser, on the site or from a local server. It checks the samples, the translations, the example book, the requests to
each provider (without sending any), the ABC check, seeking and loops, and the colours, and prints a total. It calls no other site.

## Adding to it

**Words.** No interface text goes in the other files. Add an id to every dictionary in `i18n.js`, then use `t('id')`
in code or `data-i18n`, `data-i18n-html` and `data-i18n-attr` in HTML. Text set from code also has to be redrawn in the
`onLanguage` handler in `app.js`, or in `relabel()` for a score card. `gaps()` lists ids that a language lacks.

**Samples.** Add a Markdown file to `samples/` that starts with its source and copyright status, a line in `samples.js`, and
`s.<id>.title`, `.by` and `.note` in every language. Use only public-domain works or original pieces.

**Scores.** A percussion voice needs `clef=perc`, `%%MIDI channel 10` and a `%%percmap` line for each written note.
`%%MIDI swing 66` swings the off-beat eighths; abcjs parses that line but does not act on it, so `score.js` does.

A Markdown block opens as rich text. `openRich()` refuses what has no single way back (tables, pictures, HTML, code blocks, footnotes, link
definitions, checkboxes), and whatever it cannot write so that it reads back the same; those open as source. Paragraphs, and the items of a list,
that nobody touched are written back from their own source, byte for byte.

A document is a list of blocks (`blocks.js`): a heading with its text, or an ABC fence. There is one text field, which stands in the
block being edited; what is typed goes into `doc.text` at once, and the page is drawn again when the block is done, replacing only
what changed. A score being edited is redrawn 500 ms after the last key. `connect-src` allows any https host because “Open from URL” reads whatever address is pasted.
