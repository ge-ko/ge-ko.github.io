# Name That Song

The game speaks one line of a famous song. Say which song it is, and it answers yes or no, out loud and on screen.

Play: open `index.html`, or https://ge-ko.github.io/songs/. There is no build step.

## Rules

- Solo, or 2 to 8 players passing one phone.
- Three tries per song. Title: 10 points. Artist only: 5 points, and you can still go for the title.
- The line can be spoken in the original or in Bulgarian, German, French, Spanish or Italian. The menu sets the default; the "Say it in" buttons change it for one song.
- The original is English, except for the four Bulgarian songs, which can also be spoken in English.

## Browsers

- Guessing out loud needs speech recognition: Safari on iPhone and Mac, Chrome, Edge. On iPhone, Siri or Dictation must be on.
- Where that is missing (desktop Firefox) or the microphone is refused, type the guess or choose from 4 options.
- If the device has no voice for a language, the line is shown as text.

The game itself loads nothing from other sites. Speech recognition is done by the browser, and most browsers send the recording to their maker (Apple, Google, Microsoft).

## Files

| File | What it holds |
| --- | --- |
| `data.js` | The song bank. A starter set, to be replaced by a list based on the owner's taste. |
| `match.js` | Compares a guess with the title and artist. |
| `voice.js` | Speaking and listening. |
| `game.js` | Screens, turns and scores. |

To change the songs, edit `data.js`; the fields are described at the top. After a change, raise the `?v=` numbers in `index.html` so that browsers load the new files.

Lyric excerpts quoted briefly for a private quiz; all rights with the writers and publishers.
