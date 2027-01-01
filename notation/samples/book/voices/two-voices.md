# Two voices

A line that starts with `V:` says which voice the notes after it belong to. The [first tune](../first-tune.md)
gets a companion here.

```abc
X:1
T:Up and Down for Two
C:written for this app
M:4/4
L:1/4
Q:1/4=104
%%score {1 | 2}
V:1 clef=treble name="Tune"
V:2 clef=bass name="Bass"
K:C
V:1
%%MIDI program 73
C D E F | G A G2 | F E D C | D G, C2 |]
V:2
%%MIDI program 42
C,2 G,,2 | C,2 E,2 | D,2 F,2 | G,,2 C,2 |]
```

## An instrument for each voice

`%%MIDI program 73` is a flute and `%%MIDI program 42` a cello. You can also choose instruments in the menus
above the score, and the text changes by itself.

Next: [a round](round.md), where both voices sing the same thing.
