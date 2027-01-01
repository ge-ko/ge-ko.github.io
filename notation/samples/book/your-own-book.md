# Making your own book

1. Put your Markdown files in one folder. Folders inside it are fine.
2. Add a file called `index.md` with links to the others, in the order you want to read them.
   Nested lists become nested entries.
3. Press **Open**, then **Open a book**, and choose the folder.

At the top of `index.md` you can say who wrote the book:

```yaml
---
title: My Songbook
author: Your Name
language: en
---
```

The chapters are ordinary files. They can also live in a GitHub repository, in Google Drive or in Dropbox, and each one
is saved back to where it came from. [Back to the contents](index.md)
