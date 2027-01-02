# Accidentals, keys and modes

Three signs change a note: **^** raises it a semitone, **_ ** lowers it, and **=** cancels an earlier sign and makes the note natural. Double them for a whole tone: **^^** and **__**.

The K: field sets the key signature, which is the set of sharps or flats that apply to the whole tune without being written each time.

```abc
X:1
T:Accidentals
M:4/4
L:1/4
K:C
^C _E =C B | ^^F __A c4 |]
```

```abc
X:1
T:Three keys
M:4/4
L:1/4
K:D
D E ^F G | A B ^c d |]
```

The second example is in D major, which has two sharps in its signature, F and C, so the ^ before F and c is there only to show you what the signature is doing.

K: also takes a mode. **K:Gmaj** and **K:G** are the same; **K:Gm** is G minor; **K:Ador** is A Dorian; **K:Cmix** is C Mixolydian. The mode changes the signature, and so the colour of the tune.
