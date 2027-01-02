# Chords, chord symbols and voices

Three things make harmony in ABC.

- **Square brackets** stack notes into a chord: **[CEG]** is three notes struck together.
- **Quotation marks** put a chord symbol above the staff: **"C"** and **"G7"** are for a guitarist or a pianist reading along, and this app plays them as a piano.
- **V:** lines make separate voices, each with its own notes, drawn one above the other.

```abc
X:1
T:Chords and chord symbols
M:4/4
L:1/4
K:C
"C"[CEG] [CEG] [CEG] [CEG] | "F"[FAc] [FAc] "G7"[GBdf] [GBdf] |]
```

```abc
X:1
T:Two voices
M:4/4
L:1/4
K:C
V:1 clef=treble
C D E F | G4 |
V:2 clef=bass
C,2 G,2 | C,4 |
```

The second example has a tune in the upper voice and a bass in the lower one. Each voice can be given its own instrument in the mixer, which is how the anthems and the mandolin book in this app are built.
