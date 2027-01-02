# Words and music: first steps

> **Source:** Minuet in G from the *Notebook for Anna Magdalena Bach* (1725), and the “Ode to Joy” theme from
> Beethoven’s Ninth Symphony (1824). Details are beside each piece below.
>
> **Copyright:** public domain (Petzold died in 1733, Beethoven in 1827). The Mutopia edition is public domain too.

This page is an ordinary **Markdown** file. Text, lists, tables and links work as usual, and every
code block tagged `abc` becomes a score you can *play*.

![A small drawing of a staff with a few notes](samples/first-steps.svg)

## Things to try

1. Press **Play**. The notes light up on the staff as they sound.
2. Switch to **Piano keys** or **Falling notes**, or show **Both**.
3. Give a voice another instrument. The file itself changes, so **Save** keeps your choice.
4. Slow the tempo down:
   - the pitch stays the same
   - the highlight stays with the sound
5. Point at a score, press the pencil on its left (on a phone it is above the score) and change a note. Only that score
   is drawn again.

> The two pieces are independent. Each has its own tempo, volume and instruments.

## A minuet for two instruments

This minuet was long credited to
J. S. Bach and is now attributed to **Christian Petzold**. The notes follow the public-domain
[Mutopia edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=75). The chord names
above the staff were added for this sample and are for reading only.

| Voice | Instrument | MIDI program |
| --- | --- | ---: |
| Melody | Flute | 73 |
| Bass | Cello | 42 |

```abc
X:1
T:Minuet in G, BWV Anh. 114
C:attr. Christian Petzold
M:3/4
L:1/8
Q:1/4=120
%%score {1 | 2}
V:1 clef=treble name="Melody"
V:2 clef=bass name="Bass"
K:G
V:1
%%MIDI program 73
%%MIDI gchordoff
|: "G"d2 GABc | d2 G2 G2 | "C"e2 !mordent!cdef | "G"g2 G2 G2 |
V:2
%%MIDI program 42
|: [G,B,D]4 A,2 | B,6 | C6 | B,6 |
V:1
"Am"!mordent!c2 dcBA | "G"B2 cBAG | "D"F2 GABG | {B}A6 |
V:2
A,6 | G,6 | D2 B,2 G,2 | D2 D,CB,A, |
V:1
"G"d2 GABc | d2 G2 G2 | "C"e2 !mordent!cdef | "G"g2 G2 G2 |
V:2
B,4 A,2 | G,2 B,2 G,2 | C6 | B,2 CB,A,G, |
V:1
"Am"!mordent!c2 dcBA | "G"B2 cBAG | "Am"A2 "D7"BAGF | "G"G6 :|
V:2
A,4 F,2 | G,4 B,2 | C2 D2 D,2 | G,4 G,,2 :|
V:1
|: "G"b2 gabg | "D"a2 defd | "Em"g2 efgd | "A"^c2 B^cA2 |
V:2
|: G,6 | F,6 | E,2 G,2 E,2 | A,4 A,,2 |
V:1
AB^cdef | g2 f2 e2 | "D"f2 "A"A2 ^c2 | "D"d6 |
V:2
A,6 | B,2 D2 ^C2 | D2 F,2 A,2 | D2 D,2 =C2 |
V:1
"G"d2 GFG2 | "C"e2 GFG2 | d2 c2 B2 | "D"AGFGA2 |
V:2
z2 D4 & B,4 B,2 | z2 E4 & C4 C2 | B,2 A,2 G,2 | D4 z2 |
V:1
DEFGAB | c2 B2 !trill!A2 | "G"Bd G2 "D"F2 | "G"[B,DG]6 :|
V:2
z4 F,2 & D,6 | E,2 G,2 F,2 | G,2 B,,2 D,2 | G,2 D,2 G,,2 :|
```

## A short tune with chords

The theme from the last movement of Beethoven's Ninth Symphony, in its familiar hymn form.
Here the chord names *are* played, as a simple accompaniment.

```abc
X:2
T:Ode to Joy
C:Ludwig van Beethoven
M:4/4
L:1/4
Q:1/4=112
%%MIDI program 40
K:D
"D"F F G A | "A7"A G F E | "D"D D E F | "A7"F3/2 E/ E2 |
"D"F F G A | "A7"A G F E | "D"D D E F | "A7"E3/2 D/ "D"D2 |
"A7"E E "D"F D | "A7"E F/G/ "D"F D | "A7"E F/G/ "D"F E | D "E7"E "A"A,2 |
"D"F F G A | "A7"A G F E | "D"D D E F | "A7"E3/2 D/ "D"D2 |]
```

Ordinary code blocks stay code:

```js
const beat = 60 / 120; // seconds per quarter note at 120 BPM
```
