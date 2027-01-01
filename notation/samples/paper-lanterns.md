# Paper Lanterns

> **Source:** written for this app in the style of a pop song, words included.
>
> **Copyright:** Original piece, written for this app. It does not copy or quote any existing song. Use it freely.

A verse of eight bars and a hook of eight, over the four-chord loop that much pop music leans on.
The words sit under the notes with `w:` lines. The fourth voice is a drum kit: a percussion staff on
MIDI channel 10, with `%%percmap` lines that say which drum each written note plays.

```abc
X:1
T:Paper Lanterns
C:written for this app
M:4/4
L:1/8
Q:1/4=104
%%percmap F 36
%%percmap c 38
%%percmap g 42 x
%%percmap a 46 x
%%percmap b 49 x
%%score 1 | 2 | 3 | 4
V:1 clef=treble name="Voice"
V:2 clef=treble name="E. piano"
V:3 clef=bass name="Bass"
V:4 clef=perc name="Drums"
K:C
V:1
%%MIDI program 52
%%MIDI gchordoff
"C"e2d2 e2g2 | "G"d3c d2B2 | "Am"c2B2 c2e2 | "F"c2A4z2 |
w: Pa- per lan- terns o- ver the bay, car- ry the dark a- way.
V:2
%%MIDI program 4
[G,CE]3[G,CE] z2[G,CE]2 | [G,B,D]3[G,B,D] z2[G,B,D]2 | [A,CE]3[A,CE] z2[A,CE]2 | [A,CF]3[A,CF] z2[A,CF]2 |
V:3
%%MIDI program 33
C,3C, E,2G,2 | G,,3G,, B,,2D,2 | A,,3A,, C,2E,2 | F,,3F,, A,,2C,2 |
V:4
%%MIDI channel 10
[Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g |
V:1
"C"G2c2 d2e2 | "G"dd3 cBB2 | "Am"c2c2 e2d2 | "F"c6z2 |
w: One for the night, and one for the day, one to light the way.
V:2
[G,CE]3[G,CE] z2[G,CE]2 | [G,B,D]3[G,B,D] z2[G,B,D]2 | [A,CE]3[A,CE] z2[A,CE]2 | [A,CF]3[A,CF] z2[A,CF]2 |
V:3
C,3C, E,2G,2 | G,,3G,, B,,2D,2 | A,,3A,, C,2E,2 | F,,3F,, A,,2C,2 |
V:4
[Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg]cc |
V:1
"F"a2f4e2 | "G"d6z2 | "Am"c2d2 e2g2 | "F"a6z2 |
w: Hold on, hold on till the morn- ing comes.
V:2
[A,CF]3[A,CF] z2[A,CF]2 | [G,B,D]3[G,B,D] z2[G,B,D]2 | [A,CE]3[A,CE] z2[A,CE]2 | [A,CF]3[A,CF] z2[A,CF]2 |
V:3
F,,3F,, A,,2C,2 | G,,3G,, B,,2D,2 | A,,3A,, C,2E,2 | F,,3F,, A,,2C,2 |
V:4
[Fb]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g |
V:1
"C"g2e4d2 | "G"d6z2 | "F"A2c2 d2f2 | "C"e2c6 |]
w: Hold on, hold on, lit by a hun- dred suns.
V:2
[G,CE]3[G,CE] z2[G,CE]2 | [G,B,D]3[G,B,D] z2[G,B,D]2 | [A,CF]3[A,CF] z2[A,CF]2 | [G,CE]8 |]
V:3
C,3C, E,2G,2 | G,,3G,, B,,2D,2 | F,,3F,, A,,2C,2 | C,8 |]
V:4
[Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fg]g[cg]g [Fg][Fg][cg]g | [Fb]4z4 |]
```
