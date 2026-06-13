# Wordsmith 🔤

A fast, colourful browser word game. Reshape a word one move at a time — but
every change has to stay a real dictionary word.

## How to play

You start with a random 6‑letter word, **3 lives**, and **15 seconds** on the
clock. Each turn the game tells you to do exactly one thing:

- **Change** the letter in a specific numbered position.
- **Add** a letter (the word may grow to 8 letters).
- **Remove** a letter (the word may shrink to 4 letters).

Whatever you do, the result **must be a valid dictionary word**. If it isn't,
you lose a life and the word reverts to how it started the turn.

You can also **Skip** a turn at the cost of a life.

Every valid move scores **+1 point** and adds **+5 seconds** (up to a 60‑second
cap). The game ends when you run out of lives or the clock hits zero. Your best
score is remembered between games — beat it and the game lets you know. 🏆

### Controls

- **On‑screen keyboard** or your **physical keyboard** to choose letters.
- For **add** turns, click a `+` gap (or press its number) to choose where the
  new letter goes.
- For **remove** turns, click the letter to delete (or press its number).
- **Enter** submits a move, **Esc** skips the turn.

## Running it

It's a static site with no build step — just open `index.html` in a browser,
or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup and layout |
| `style.css` | Colourful, animated styling |
| `game.js` | Game logic, turns, timer, scoring |
| `words.js` | Bundled dictionary of valid 4–8 letter words |

The dictionary is derived from the public
[dwyl/english-words](https://github.com/dwyl/english-words) list, filtered to
lowercase words of 4–8 letters so validation works entirely offline.
