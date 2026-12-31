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
| `config.js` | Built-in public client IDs, and the API key and project number for Google's picker; an empty client ID means each user pastes their own |
| `privacy.html` | What the app stores and where; keep it in step with the code |
| `store.js` | The Recent list |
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
