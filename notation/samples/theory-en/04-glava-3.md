# Chapter III. Rhythm. Meter. Tempo

## § 17. Rhythm. The notation of durations. The basic division

Rhythm is the organised succession of the durations of sounds.

A series of basic notational signs serves to designate the durations of sounds:

1. The **oval of the note**, which, as was said in [§ 5](02-glava-1.md#5-the-notation-of-a-sound-the-staff-the-initial-barline-the-brace), is used empty or filled in.
2. The **vertical stroke (stem)**, which is added to the oval. A filled oval always has a stem. The stem is written upwards on the right or downwards on the left.
3. **Tails (flags)**, from one to four (more rarely up to five, even six), added to the stem on the right. In a group of notes the tails mostly merge into common straight (parallel, if there are two or more) lines.

The basic relations of the durations of sounds in music are such that each larger duration stands to the nearest smaller one (in order of classification) as 2:1. This is reflected in the basic signs of musical notation as follows: the whole note, conventionally taken as the unit, is divided into two half notes, the half note into two quarter notes, the quarter note into two eighth notes and so on.

| Duration | Divides into | Notation in ABC |
| --- | --- | --- |
| whole | 2 half notes | `C4` |
| half | 2 quarter notes | `C2` |
| quarter | 2 eighth notes | `C` |
| eighth | 2 sixteenth notes | `C/2` |
| sixteenth | 2 thirty-second notes | `C/4` |
| thirty-second | 2 sixty-fourth notes | `C/8` |
| sixty-fourth | 2 hundred-and-twenty-eighth notes | `C/16` |
| hundred-and-twenty-eighth | 2 two-hundred-and-fifty-sixth notes | `C/32` |

```abc
X:1
T:Note values
M:4/4
L:1/4
Q:1/4=84
K:C
C4 | C2 C2 | C C C C | C/2C/2C/2C/2C/2C/2C/2C/2 |]
```

Hundred-and-twenty-eighth and two-hundred-and-fifty-sixth notes are met with occasionally. A large duration equal to two whole notes is also met with, called the breve.

```abc
X:1
T:Sixteenth notes
M:2/4
L:1/16
Q:1/4=84
K:C
C D E F G A B c |]
```

## § 18. The writing of stems

The direction of the stem (up or down) depends on the position of the note on the staff. If the note lies below the middle (third) line, the stem is written upwards. If the note lies above the middle line, the stem is written downwards. A note on the middle line itself may be written with the stem up or down (more often down).

```abc
X:1
T:The direction of stems
M:4/4
L:1/4
Q:1/4=80
K:C
C E | g c' |]
```

In a group of notes the direction of the stems depends on which notes are more numerous: those requiring stems up or those requiring stems down.

If two voices are set out on the staff, the notes of the upper voice are written with stems up and the notes of the lower voice with stems down. When both voices have the same rhythm, one stem may serve two notes; it is written up or down according to the general rule for the writing of stems.

If three or more voices are set out on the staff, one stem may serve them when their rhythm is the same; when the rhythms of the voices differ, the stems must point in different directions.

Two voices on one staff are written thus: the notes of the upper voice with stems up, the notes of the lower voice with stems down. In ABC typesetting this version of abcjs does not bring two voices onto one staff, so that case is shown here by description only.

## § 19. Rests. Staccato

A rest is a break in the sound (a time of silence). Rests are measured like durations.

Rests common to all the voices written on the staff are placed on its third line or near it. The half rest is written above the third line, the whole rest below the fourth. If only some of the voices are silent, their rests are placed nearer the outer lines of the staff, and if there is no room there, outside it; in the latter case whole and half rests need a ledger line.

A rest for a whole bar (4/4), whatever its variety, is shown as a whole rest.

```abc
X:1
T:Rests: whole, half, quarter
M:4/4
L:1/4
Q:1/4=80
K:C
z4 | z2 z2 | z z z z |]
```

A detached performance of sounds is called staccato. It could be shown by rests, but instead dots are written above or below the note or its stem. To designate the highest degree of staccato (staccatissimo) a short vertical stroke, narrowing downwards, is sometimes placed above the note instead of dots.

```abc
X:1
T:Staccato: dots above or below the note
M:4/4
L:1/4
Q:1/4=80
K:C
.C .C .C .C |]
```

## § 20. The signs that lengthen note values. Legato

The following signs are used to designate the prolongation of a sound.

**1. The tie**, that is a curve joining neighbouring identical notes. The notes joined by a tie form one larger duration equal to their sum.

```abc
X:1
T:The tie
M:4/4
L:1/4
Q:1/4=80
K:C
G2-G | A A A2 |]
```

If one voice is written on the staff, the tie curves in the direction opposite to that of the stems. If two voices are written, the upper tie curves upwards and the lower one downwards. If there are more than two voices, the ties are distributed to both sides. Rests are not joined by ties.

The tie is used for other purposes too. If it covers a group of notes (two different notes or more) and is written above or below them, it designates a connected performance called legato, in which each sound is held so that no rest, even the briefest, forms between it and the next sound.

**2. Dots** placed to the right of a note. One dot lengthens the note by half its basic duration; the numerator is then 3 and the denominator 2.

| Sign | Added | Share of the basic value | In ABC |
| --- | --- | --- | --- |
| one dot | half the basic duration | 3/2 | `C3` with `L:1/4` |
| two dots | half the duration of the first dot | 7/4 | `C7/2` |
| three dots | half the duration of the second dot | 15/8 | `C15/4` |

```abc
X:1
T:A dotted note
M:4/4
L:1/4
Q:1/4=80
K:C
C3 C |]
```

Notes with two dots are used more rarely. The second dot lengthens the note by half the duration of the first dot. A third dot, which lengthens the note by half the duration of the second dot, is rarely met with.

```abc
X:1
T:A note with two dots
M:4/4
L:1/4
Q:1/4=80
K:C
C7/2 C/2 |]
```

Dots are also placed by rests and have the same meaning.

```abc
X:1
T:A dotted rest
M:4/4
L:1/4
Q:1/4=80
K:C
z3 z |]
```

For a note that lies in the spaces between the lines of the staff the dots are written directly against it, and for a note on a line, above that line or, more rarely, below it.

**3. The fermata.** The fermata is a sign placed above or below a note which designates an arbitrary lengthening of the sound or the rest, depending on the character of the work and on the intentions and taste of the performer. With its curve upwards the fermata is written above the staff, with its curve downwards below it. The fermata is sometimes placed above or below a barline.

```abc
X:1
T:The fermata
M:4/4
L:1/4
Q:1/4=80
K:C
C2 C2 | !fermata!C4 |]
```

## § 21. The relativity of durations

The signs of note values and rests determine only the relation of their lengths to one another at a chosen speed. For example, if the quarter note equals half a second, then the half note equals a second and the eighth note a quarter of a second; if the whole note equals a second, then the half note is half a second, the quarter a quarter of a second and so on. The same notation can sound fast or slow: it depends on the tempo.

```abc
X:1
T:The same notation at a slow tempo
M:4/4
L:1/4
Q:1/4=60
K:C
C D E F | G A B c |]
```

```abc
X:1
T:The same notation at a fast tempo
M:4/4
L:1/4
Q:1/4=120
K:C
C D E F | G A B c |]
```
## § 22. Irregular divisions of durations

Irregular divisions of durations are the dividing of durations into an arbitrary number of equal parts that does not coincide with their basic division.

If a duration is divided into three parts instead of two, a triplet is formed.

```abc
X:1
T:Triplets
M:4/4
L:1/4
Q:1/4=80
K:C
(3CDE (3FGA |]
```

If a duration is divided into five parts instead of four, a quintuplet is formed; into six parts instead of four, a sextuplet; into seven parts instead of four, a septuplet.

```abc
X:1
T:Quintuplet
M:4/4
L:1/4
Q:1/4=80
K:C
(5:4:5C/2D/2E/2F/2G/2 (5:4:5A/2B/2c/2d/2e/2 |]
```

```abc
X:1
T:Sextuplet
M:4/4
L:1/4
Q:1/4=80
K:C
(6:4:6C/2D/2E/2F/2G/2A/2 |]
```

```abc
X:1
T:Septuplet
M:4/4
L:1/4
Q:1/4=80
K:C
(7:4:7C/2D/2E/2F/2G/2A/2B/2 |]
```

A double triplet (of whose six sounds the first and the fourth are accented) should not be confused with a sextuplet (of whose six sounds the first, the third and the fifth are accented).

A division into nine parts instead of eight gives a nonuplet, into ten parts instead of eight a decuplet. The division of a dotted duration into two parts instead of three gives a duplet, into four parts instead of three a quadruplet.

The nonuplet is set in ABC like any other group: `(9:8:9`. The decuplet and larger groups cannot be set in this version of ABC: it knows groups of no more than nine sounds. They remain a description here.

Other cases of arbitrary division are met with too, giving various replacements of a simpler division: groups of 11, 12, 13, 14 and so on sounds are formed. In every case of arbitrary division the writing of the resulting group is based on the durations of the simplest division that it replaces. Rests may enter any group of irregular division.

```abc
X:1
T:Quadruplet
M:4/4
L:1/4
Q:1/4=80
K:C
(4CDEF |]
```

## § 23. Accent

An accent is the singling out of a sound by greater loudness (and often also by greater duration) in comparison with the surrounding sounds. Accents are either real, that is physically present, or imagined (for example, on rests, or in playing the organ). An accent is designated by the signs > and ^, and also by the barline.

```abc
X:1
T:Accents
M:4/4
L:1/4
Q:1/4=80
K:C
!>!C D E F | !>!G A B c |]
```

## § 24. Meter

Meter is the continuously repeated succession of accented and unaccented rhythmic units of equal length (stretches of time). Meter is used to organise musical sounds by means of their differing weight.

The accents used to form the meter are called metric accents. The accented and unaccented rhythmic units of time of equal length that form the meter are called metric beats. An accented beat is called strong, an unaccented one weak.

Metric accents are mostly regularly periodic, that is they repeat after an equal number of beats: after one, after two and so on.

```abc
X:1
T:Meter with an accent every other beat
M:2/4
L:1/4
Q:1/4=80
K:C
!>!C D | !>!E F | !>!G A | !>!B c |]
```

```abc
X:1
T:Meter with an accent every third beat
M:3/4
L:1/4
Q:1/4=80
K:C
!>!C D E | !>!F G A |]
```

## § 25. Time signature. Bar

A time signature in musical notation is a meter whose beat is expressed by a definite rhythmic duration (a half note, a quarter note and so on). The time signature is designated by a fraction whose numerator states the number of its beats and whose denominator states the duration taken as the beat. The stroke of the fraction (the horizontal line) is not written, since the middle line of the staff serves as it. The time signature is placed to the right of the clef and of the key signature (the sharps or flats). Sometimes the time signature is designated by a whole number alone, indicating the number of beats.

A time signature given as a fraction is more exact; a whole number is more properly used to designate the meter, since a whole number gives an idea only of the number of beats, not of their concrete notation.

A bar is a part of a musical work, and also the corresponding part of the notation, which begins on a strong beat and ends before the next strong beat. A bar therefore represents the union of meter (that is of a definite combination of strong and weak beats) and rhythm (that is of the succession of durations), which separately are possible only as abstract notions, while in music they always exist simultaneously.

The barline is the vertical stroke across the staff that separates bars from one another. The barline is placed immediately before the strong beat of the bar and serves only to designate it. No other properties should as a rule be ascribed to the barline (for example, the separation of parts of a work according to their meaning).

A double barline across the staff is placed at the end of a work or of a sharply separated part of it (in printed music the right stroke is thicker than the left). A double barline with strokes of equal thickness is placed before new key-signature accidentals introduced inside a work, or before a new time signature (the latter is not obligatory).

```abc
X:1
T:Two bars of 2/4 and a double barline
M:2/4
L:1/4
Q:1/4=80
K:C
C D | E F |]
```

## § 26. Simple meters and time signatures

Simple are the meters and time signatures that have two or three beats with one accent.

Duple meter is used in the form of the time signatures 2/4, 2/8 (rarely), 2/2, 2/16 (very rarely). The time signature 2/2, called alla breve, is often designated by the sign C with a vertical stroke through it.

```abc
X:1
T:Time signature 2/4
M:2/4
L:1/4
Q:1/4=84
K:C
!>!C D | !>!E F |]
```

```abc
X:1
T:Time signature 2/2, alla breve
M:2/2
L:1/2
Q:1/2=60
K:C
!>!C D | !>!E F |]
```

Triple meter is used in the form of the time signatures 3/4, 3/8, 3/2 (rarely), 3/16 (very rarely).

```abc
X:1
T:Time signature 3/4
M:3/4
L:1/4
Q:1/4=84
K:C
!>!C D E | !>!F G A |]
```

```abc
X:1
T:Time signature 3/8
M:3/8
L:1/8
Q:3/8=60
K:C
!>!C D E | !>!F G A |]
```

## § 27. The grouping of durations in simple bars

Grouping is carried out by dividing the durations into groups joined by common tails, and by joining durations with a tie.

The rules of grouping in simple bars are these.

1. The basic beats of the bar must be clearly separated from one another by a break in the tails. A simple bar therefore contains as many groups as it has basic beats. The finer the rhythmic division, the more important it is to observe this rule.

```abc
X:1
T:Grouping by beats in 2/4
M:2/4
L:1/8
Q:1/4=88
K:C
CD EF | GA Bc |]
```

```abc
X:1
T:Grouping by beats in 3/4
M:3/4
L:1/8
Q:1/4=88
K:C
CD EF GA | Bc dE FG |]
```

2. If a beat is designated by a duration shorter than a quarter note (an eighth or a sixteenth), tails common to all the beats are used. With one common tail, the second, third and so on may for clarity be separate. A common tail is possible for the whole bar if there are no complex rhythmic divisions.

```abc
X:1
T:Sixteenths under a common tail
M:2/4
L:1/16
Q:1/4=88
K:C
CDEF GABc |]
```

3. Durations covering a whole number of the basic beats of the bar are widely used: exactly two beats, exactly three beats.

```abc
X:1
T:A duration of two beats of the bar
M:3/4
L:1/4
Q:1/4=88
K:C
C2 D | E2 F |]
```

4. Rests are grouped by the same rules as notes.

5. For the sake of simplifying the writing, the strict grouping that separates the basic beats of the bar from one another may be broken by dotted notes (much more rarely by notes with two dots, still more rarely by notes with three).

```abc
X:1
T:A dotted note across a beat
M:2/4
L:1/8
Q:1/4=88
K:C
C3 D | E3 F |]
```

6. If a beat group contains more than one note, a dot on the last note of that group, borrowing part of the next beat, is not recommended because it is insufficiently clear.

## § 28. Compound meters and time signatures. Strong and relatively strong beats

Compound are the meters and time signatures formed by the merging, in succession, of homogeneous simple meters (time signatures) and therefore having more than one accent. The number of accents equals the number of simple meters merged into one compound meter.

The accent of the first of the merged simple meters is stronger than the accents of the simple meters that follow it in the compound meter. The first beat of the whole compound meter is therefore called strong, and the first beats of the simple meters that enter into it are called relatively strong. The presence of one main accent, that is of a strong beat, to two or more simple meters is the reason for their merging into a compound meter.
Strictly speaking, the relatively strong beats and the degree of their emphasis depend on the rhythmic division, and also on the general speed, that is on the tempo, and on the character of the music.

Compound meters and time signatures are either duple or triple. Compound duple are the meters and time signatures formed by merging only duple simple meters. Of these only the four-beat meter is widely used. The time signature 4/4 is often designated by the sign C, and 4/2 by the sign C with a vertical stroke.

```abc
X:1
T:Compound time signature 4/4
M:4/4
L:1/4
Q:1/4=80
K:C
!>!C D !>!E F | !>!G A !>!B c |]
```

Compound triple are the meters and time signatures formed by merging only triple simple meters and time signatures. Almost exclusively the six-beat meter (3+3), the nine-beat (3+3+3) and the twelve-beat (3+3+3+3) are used.

```abc
X:1
T:Six-beat time signature 6/8
M:6/8
L:1/8
Q:3/8=60
K:C
!>!CDE !>!FGA |]
```

```abc
X:1
T:Nine-beat time signature 9/8
M:9/8
L:1/8
Q:3/8=60
K:C
!>!CDE !>!FGA !>!Bcd |]
```

```abc
X:1
T:Twelve-beat time signature 12/8
M:12/8
L:1/8
Q:3/8=60
K:C
!>!CDE !>!FGA !>!Bcd !>!EFG |]
```

## § 29. The grouping of durations in compound bars

The rules of grouping in compound bars are these.

1. The simple bars merged into a given compound bar must be clearly separated from one another. A compound bar therefore contains as many groups as it has simple bars. Within each of these simple bars the grouping is done by the rules set out in [§ 27](04-glava-3.md#27-the-grouping-of-durations-in-simple-bars).

```abc
X:1
T:Grouping in 6/8 by three eighths
M:6/8
L:1/8
Q:3/8=60
K:C
CDE FGA |]
```

2. Durations covering a whole number of simple bars are widely used: exactly two, exactly three, exactly four.

```abc
X:1
T:A duration of two simple bars
M:6/8
L:1/8
Q:3/8=60
K:C
C6 | D6 |]
```

## § 30. Compound mixed meters and time signatures

Compound mixed are the meters and time signatures formed by merging simple duple and triple meters and time signatures in their various combinations in order.

Five-beat meters (2+3 or 3+2) are used in the form of the time signatures 5/4 and 5/8.

```abc
X:1
T:Five-beat time signature 5/4: 2+3
M:5/4
L:1/4
Q:1/4=80
K:C
!>!C D !>!E F G |]
```

```abc
X:1
T:Five-beat time signature 5/4: 3+2
M:5/4
L:1/4
Q:1/4=80
K:C
!>!C D E !>!F G |]
```

Much more rarely there are seven-beat meters (2+2+3, 3+2+2 or 2+3+2) in the form of the time signatures 7/4 and 7/8. Both of these meters, especially the five-beat one, are met with in the Russian folk song, and not rarely in the music of the Russian classics.

```abc
X:1
T:Seven-beat time signature 7/8: 2+2+3
M:7/8
L:1/8
Q:1/4=80
K:C
!>!CD !>!EF !>!GAB |]
```

## § 31. Changing meters and time signatures. The idea of polymeter

Meters in which the number of beats changes throughout a work or a part of it are called changing.

Such meters may be regularly (periodically) changing, that is with the number of beats changing after equal stretches of time. In such cases the time signature may be designated by two (or three) fractions placed side by side.

```abc
X:1
T:Changing time signature 2/4 and 3/4
M:2/4
L:1/8
Q:1/4=88
K:C
CD EF | [M:3/4] GA Bc de | [M:2/4] fg ab | [M:3/4] c'4 z2 |]
```

No less often one meets irregularly (non-periodically) changing meters, with the number of beats changing after unequal stretches of time. Changing meters are very characteristic of slow (drawn-out) Russian folk songs and in part of works by Russian composers (more often those close to folk music).

Polymeter is the simultaneous combination of different meters. The main accents (the strong beats) may sometimes wholly or partly fail to coincide.

## § 32. Grouping in vocal music. Some important exceptions to the general rules of grouping

In notation for human voices the following rules of grouping are accepted.

1. If one syllable of the text falls on one sound, the note corresponding to it is not grouped with the neighbouring notes.

```abc
X:1
T:One syllable to one sound
M:2/4
L:1/8
Q:1/4=80
K:C
C D E F |]
```

2. If one syllable of the text falls on several (two or more) sounds, the notes corresponding to them follow the general rules of grouping set out in the preceding sections. All the notes falling on one syllable are covered by one common slur.

```abc
X:1
T:One syllable to several sounds
M:2/4
L:1/8
Q:1/4=80
K:C
(CD E) F |]
```

Grouping in vocalises, sung on a single vowel, follows the general rules.

The general rules of grouping are sometimes broken in order to indicate the desired phrasing. For this purpose the normal grouping is broken into parts and durations belonging to different groups are joined under one common tail (including across the barline).

## § 33. The anacrusis

The anacrusis is a group of durations forming an incomplete bar without a strong beat, with which a work begins (or any part of it).

```abc
X:1
T:The anacrusis
M:4/4
L:1/4
Q:1/4=80
K:C
G | c d e f | g4 |]
```

In the last bar of a work there are often as many durations missing as there were in the anacrusis.

## § 34. Syncopation

A syncopation is a sound that begins on a weak beat and is held over onto the strong beat that follows it. A syncopation is usually accompanied by a shift of the accent from the strong beat, on which the syncopated sound continues, to the weak beat on which it begins. The exceptions are those cases in which a real accent is absent altogether, as for example in playing the organ.

The most important kinds of syncopation are the two-beat ones, that is those which together represent a duration divisible by two (the relation of the parts being 1:1).

```abc
X:1
T:Two-beat syncopation
M:2/4
L:1/8
Q:1/4=80
K:C
C C2 C | D D2 D |]
```

Or the three-beat ones, that is those divisible by three (the relation of the parts being mostly 2:1, much more rarely 1:2).

```abc
X:1
T:Three-beat syncopation
M:3/4
L:1/4
Q:1/4=80
K:C
C D2- | D E2 |]
```

Syncopations of other structure are also met with (in the relation of the weak and strong beats): 3:1, 4:1, 6:1, 1:3, 1:4, 1:6 and so on.

## § 35. Rhythmic pattern. The meaning of rhythm and meter in music

The rhythmic pattern is the succession of the durations of sounds taken apart from the relations of their pitch. The importance of the rhythmic pattern for the expressiveness of music is very great. A rhythmic pattern alone can characterise certain kinds (genres) of music, a march, a waltz, a mazurka and so on, or produce a clear imitation of sound, for example the tramp of horses. A single rhythmic pattern is not enough to create an artistic image, just as no single means is, but its importance remains very great almost always.

The very notion of "rhythm" means, translated from the Greek, "flow". In all the arts, including music, this notion is on the one hand widened to the sense of a general succession or a general combination of the elements of a work of art. In this sense definiteness and clarity in the relation of both the large and the small constituent parts of a whole are of enormous importance, including definiteness in the relation of the durations of sounds to one another. It is expressed in particular in the generally accepted system of durations, based on division by two. Without this mark of definiteness music would be insufficiently organised, insufficiently memorable and in the end insufficiently definite in its effect on people.

On the other hand, definiteness in the relations of the durations of sounds has value only when their flow is conditioned by organisation in meaning, that is by unity, orderliness and articulateness. This is expressed in the formation, within a musical work, of successions (rhythmic combinations) of several durations of sounds, each succession being separated from its neighbours and at the same time forming with them something whole.

Finally, the notion of "rhythm" is narrowed to the sense of the repetition of some elements. The reason for this narrowing is that very often the means of conveying the unity of the content of a work is the sameness or similarity of its parts. In music, analogously, repetition of rhythmic combinations is used, preserving the character originally chosen; this repetition, full or partial, may be used in succession or in turn with other combinations.

Metric regularity in its more usual form, of roughly the last three centuries, is considered to derive from the regularity of folk song and dance music. If in vocal music the joint regularity of verse and music has a substantial organising effect, then in instrumental music this effect is in a certain sense still more important, since the leading role of the text is absent.

The relation of meter and rhythm is sometimes compared to canvas and embroidery. Meter, by its evenness, that is by the sameness of its beats, resembles the mesh of a canvas, in which the crossing threads and the holes are evenly spaced. Rhythm, by its variety, is as it were like the embroidery, which can be done in stitches now narrower, now broader.

```abc
X:1
T:The rhythmic pattern of a march
M:2/4
L:1/8
Q:1/4=100
K:C
C C C C | C C C2 |]
```

```abc
X:1
T:The rhythmic pattern of a waltz
M:3/4
L:1/4
Q:1/4=140
K:C
C D E | D2 z |]
```
## § 36. Tempo

Tempo is the speed of movement, more precisely the frequency of the pulsing of the metric beats. The tempo is designated at the beginning of a work or of a part of it by words written above the staff. Italian terminology is still very widespread.

**Slow tempos**

| Designation | Pronunciation | Meaning |
| --- | --- | --- |
| Largo | лярго | broad, drawn out |
| Larghetto | ляргэтто | a little faster than largo |
| Lento | лэнто | slowly |
| Adagio | ададжьо | slowly, heavily |
| Grave | гравэ | heavily |

**Moderate tempos**

| Designation | Pronunciation | Meaning |
| --- | --- | --- |
| Andante | андантэ | moderately |
| Andantino | андантино | somewhat faster than andante |
| Sostenuto | состэнуто | held back |
| Moderato | модэрато | moderately |
| Comodo | комодо | comfortably, calmly |

**Fast tempos**

| Designation | Pronunciation | Meaning |
| --- | --- | --- |
| Allegretto | аллэгрэтто | fairly lively |
| Allegro | аллэгро | lively, quick |
| Vivo | виво | vivacious |
| Vivace | вивачэ | quick |
| Veloce | вэлочэ | fast |
| Presto | прэсто | fast |
| Prestissimo | прэстиссимо | very fast |

Additional words are often added to these basic designations.

| Designation | Pronunciation | Meaning |
| --- | --- | --- |
| molto | мольто | very |
| assai | ассаи | very |
| possibile | поссибилэ | as far as possible |
| con moto | кон мото | with movement |
| moderato | модэрато | moderately (as an additional designation) |
| non troppo | нон троппо | not too much |
| non tanto | нон танто | not so much |
| sempre | сэмпрэ | all the time |
| poco | поко | a little |
| un poco | ун поко | a little |
| poco a poco | поко а поко | little by little |
| alquanto | алькуанто | somewhat |
| pochissimo | покиссимо | very little |

Gradual changes of tempo in the course of a work are often introduced by the following designations.

| For speeding up | Pronunciation | Meaning |
| --- | --- | --- |
| accelerando | аччэлэрандо | speeding up |
| animando | анимандо | becoming more animated |
| stretto | стрэтто | pressed together |
| stringendo | стринджэндо | driving on (pressing) |
| incalzando | инкальцандо | pressing forward |
| precipitando | прэчипитандо | impetuously |

| For slowing down | Pronunciation | Meaning |
| --- | --- | --- |
| ritenuto (abbreviated rit., riten.) | ритэнуто | holding back |
| ritardando (abbreviated ritard.) | ритардандо | delaying |
| rallentando (abbreviated rall.) | раллэнтандо | slowing |
| allargando | алляргандо | broadening |
| slentando | злэнтандо | slowing |

To designate the greatest gradualness in a change of tempo, poco a poco, that is little by little, is written before these words. To introduce a new and more constant tempo the basic designations are used.

An exact designation of tempo is given by the metronome. The metronome has a scale with divisions and figures; each figure states how many strokes a minute the pendulum will make if the weight is set against it. One stroke of the pendulum may be designated by any rhythmic duration (a quarter, a half and so on); usually the duration serving as the beat of the bar is chosen as the basic unit of measurement. After the word designation of the tempo (and sometimes even without it) M.M. is placed, then the note that expresses the counting unit, an equals sign and the figure of the metronome, which gives the required speed. For example: Allegro M.M. quarter = 92, or often Allegro ♩ = 92, and sometimes simply ♩ = 92 without the name of the tempo.

```abc
X:1
T:Tempo by the metronome
M:4/4
L:1/4
Q:1/4=92
K:C
C D E F | G A B c |]
```

## § 37. The meaning of tempo in music

The meaning of tempo in music is very great, since to the character of every musical image there corresponds a more or less definite speed of movement. For example, a state of agitation usually corresponds to a fast tempo. A lively dance is naturally bound up with a fast tempo. Fast or moderately fast tempos are often met with in music expressing triumph or elation. Music of a pastoral character is mostly in a moderate tempo. Slow tempos are met with in music of various characters too: for example, of a mournful one, in funeral marches, but also in calmly narrative music.

Any considerable departure from the tempo normal for a given work leads to a distortion of the character of the musical images contained in it.

The replacement of one tempo by another is sometimes used for artistic purposes: a melody in a fast tempo expresses energy, while its performance in a moderate tempo has a calm, epic character.

```abc
X:1
T:The same melody at a fast tempo
M:4/4
L:1/8
Q:1/4=132
K:C
C D E F G A B c |]
```

```abc
X:1
T:The same melody at a moderate tempo
M:4/4
L:1/8
Q:1/4=76
K:C
C D E F G A B c |]
```
