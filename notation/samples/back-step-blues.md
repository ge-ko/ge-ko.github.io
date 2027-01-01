# Back Step Blues

> **Source:** written for this app in the style of a 12-bar blues.
>
> **Copyright:** Original piece, written for this app. It does not copy or quote any existing song. Use it freely.

One chorus of twelve bars in F, played twice. The saxophone states a riff and answers itself, the piano
comps with rootless chords, and the bass walks in quarter notes. `%%MIDI swing 66` makes the written
eighths swing; change it to `50` to hear them straight.

```abc
X:1
T:Back Step Blues
C:written for this app
M:4/4
L:1/8
Q:1/4=126
%%score 1 | 2 | 3
V:1 clef=treble name="Sax"
V:2 clef=treble name="Piano"
V:3 clef=bass name="Bass"
K:F
V:1
%%MIDI program 65
%%MIDI gchordoff
%%MIDI swing 66
|: "F7"zFAc _e2c2 | "Bb7"zF_AB d2B2 | "F7"zFAc _e2dc | A2cA F4 |
V:2
%%MIDI program 0
|: z2[A,_EG]2 z3[A,_EG] | z[_A,DG]2z [_A,DG]2z2 | z2[A,_EG]2 z3[A,_EG] | z[A,_EG]2z [A,_EG]2z2 |
V:3
%%MIDI program 32
|: F,,2A,,2 C,2D,2 | B,,2D,2 F,2D,2 | F,,2A,,2 C,2_E,2 | F,2_E,2 C,2A,,2 |
V:1
"Bb7"zF_AB d2B2 | _A2BA F4 | "F7"zFAc _e2c2 | "D7"d2cA ^F4 |
V:2
z2[_A,DG]2 z3[_A,DG] | z[_A,DG]2z [_A,DG]2z2 | z2[A,_EG]2 z3[A,_EG] | z[C^FA]2z [C^FA]2z2 |
V:3
B,,2D,2 F,2_A,2 | B,2_A,2 F,2D,2 | F,2C,2 A,,2F,,2 | D,,2^F,,2 A,,2C,2 |
V:1
"Gm7"zGBd f2d2 | "C7"e2dc B2G2 | "F7"Ac2A "D7"^FA2c | "Gm7"B2G2 "C7"E4 :|
V:2
z2[B,DF]2 z3[B,DF] | z[B,DE]2z [B,DE]2z2 | z2[A,_EG]2 z2[C^FA]2 | z2[B,DF]2 z2[B,DE]2 :|
V:3
G,,2B,,2 D,2F,2 | E,2C,2 B,,2G,,2 | F,,2A,,2 D,2C,2 | B,,2G,,2 C,2E,,2 :|
V:1
"F7"F8 |]
V:2
[A,CF]8 |]
V:3
F,,8 |]
```
