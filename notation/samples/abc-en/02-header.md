# The header: X, T, M, L, Q, K

Every tune starts with a few fields, one per line, each a capital letter and a colon. They say what the tune is and how to read the notes that follow.

- **X:** the reference number. Always first. It only has to be different from the other tunes in the same file.
- **T:** the title. You can have more than one T: line; the second is a subtitle.
- **M:** the metre, the number of beats in a bar, written as a fraction.
- **L:** the unit note length, the length a plain letter has when nothing follows it.
- **Q:** the tempo, in beats per minute.
- **K:** the key. It comes last, and it is the only field that is compulsory: the tune begins where K: is.

```abc
X:1
T:Header example
M:3/4
L:1/8
Q:1/4=120
K:G
G2 A2 B2 | c2 B2 A2 | G6 |]
```

With L:1/8 a plain letter is an eighth note, so G2 is a quarter note, and the bar of M:3/4 holds three of them. The Q: field says 120 quarter notes a minute.

Change any one of them and the same notes come out differently: a different metre, a different speed, a different key.
