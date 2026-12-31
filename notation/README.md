# Notation

A static page that opens a Markdown file, renders it, and turns every ` ```abc ` block into sheet
music with playback. No build step and no server: serve the folder as it is.

| File | What it does |
| --- | --- |
| `app.js` | Opening, saving, Markdown, dialogs |
| `score.js` | One score card: staff, transport, instruments, highlighting |
| `piano.js` | The piano keyboard and falling-notes views |
| `audio.js` | AudioContext and checked soundfont downloads |
| `abc.js` | Text only: find ABC fences, read and rewrite `%%MIDI program` per voice |
| `providers.js` | Google Drive and Dropbox behind one interface; add more here |
| `config.js` | Built-in public client IDs; empty means each user pastes their own |
| `privacy.html` | What the app stores and where; keep it in step with the code |
| `store.js` | The Recent list |
| `vendor/` | marked, DOMPurify and abcjs, pinned |

Playback has one clock. abcjs renders the audio into a buffer, and the staff highlight and piano keys
are looked up from that buffer's position on the AudioContext clock.

Sign-in: Dropbox uses the authorization code flow with PKCE and refresh tokens. Google's token endpoint
wants a client secret from web clients even with PKCE, so Drive uses Google's browser token flow, which
lasts about an hour per sign-in.

Instrument samples come from `https://paulrosen.github.io/midi-js-soundfonts/` at play time.
A new cloud host must also be added to the Content-Security-Policy in `index.html`.
