# The characters over the typing box

All of them are drawn in `art.js` as vectors (our own drawings), each in 16 looks: the head turning after the words, looking at
the person, eyes closed, thinking, reading, laughing and sad. `www/peek/*.webp` are pictures of those drawings.

    python3 make.py ../../www/peek && cd ../.. && npm run manifest

The order of the looks is in `POSES` here and in `LOOKS` in `www/peek.js`; the order of the characters is `KINDS` in both.
