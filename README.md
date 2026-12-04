# Openingstrainer

Drill your own chess opening repertoire, mixed across openings, the way
Chessly drills a course, but with a scope you choose yourself: by colour,
by opening, or line by line.

Serve this folder locally, then open it in Chrome or Edge:

```powershell
python -m http.server 8010 --bind 127.0.0.1
```

Open `http://127.0.0.1:8010`.

## Repertoire

The repertoire lives in PGN files, not in this repository. Each game in a PGN
file is one line:

| Tag | Meaning |
| --- | --- |
| `[White "Ik"]` or `[Black "Ik"]` | The side you play in this line |
| `[Event "Caro-Kann"]` | The opening; also the name of its Obsidian note |
| `[ChesslyStudie "3.1 The Early Sidelines"]` | Where to study it (optional) |
| `[Frequentie "13.9%"]` | Share of games that reach this line (optional, default 1) |
| `[Gat "ja"]` | The course does not cover this line (optional) |

A comment after a move (`{ ... }`) is the explanation of that move.

Two ways to load the files:

- **Koppel Obsidian-map** (Chrome/Edge): pick the `Schaakopeningen` folder of
  the vault. The app reads every `.pgn` in its `Assets` subfolder (or in the
  folder itself when there is no `Assets`) and writes explanations back into
  those files. The folder is remembered; on a later visit the browser asks for
  permission again with one click (**Opnieuw verbinden**).
- **Open PGN-bestanden**: read-only. Explanations are kept in the browser
  (`opening-trainer-notes`) until you use **Download PGN**.

The PGN files are ignored by git (`.gitignore`), because the moves come from
paid Chessly courses.

## Training

- **Start run** picks lines from your selection. The opponent plays the moves
  of the line; you play yours. A legal move that is not your repertoire move
  is taken back and counts as a mistake; after two wrong tries the right move
  is shown. Illegal moves are simply refused.
- Lines are weighted by frequency × weakness: a line you never practised
  counts double, and every recent mistake makes it more likely
  (`lineWeight()` in `js/trainer.js`). The previous line is avoided.
- **Hint** marks the piece to move. **Toon zet** shows the move and counts as
  a mistake. Keys: H = hint, Space = next line.
- Practice set: All, Weakest 5, Missed in last run, or Never practised. When
  nothing matches, all selected lines are used.
- Lines with `[Gat "ja"]` end at the opponent's move; they are left out unless
  **Gaten in de cursus meenemen** is ticked.

## Explanations (Waarom)

Click a move in the list under the board to read or write its explanation.
Explanations are stored per position in the tree (the moves up to and including
that move), so a move shared by several lines gets the same text in every line.
Ctrl+Enter saves. **Open notitie in Obsidian** opens the opening's note
(`obsidian://open?vault=<vault name>&file=<folder>/<Event>`); set the vault
name under Settings.

## Progress

Stored in the browser (`opening-trainer-progress`): per line the attempts,
clean runs, the last 10 results and mistakes per move; and the top 10 runs
(fewest mistakes per line, then fastest). **Reset stats** asks for a second
click.

## Code

| File | Contents |
| --- | --- |
| `index.html`, `styles.css` | Layout and dark neon style |
| `js/repertoire.js` | Read and write PGN, explanations per position |
| `js/trainer.js` | Line selection, weighting, the drill, progress |
| `js/board.js` | The board (click or drag) |
| `js/vault.js` | Obsidian folder via the File System Access API |
| `js/app.js` | Wires everything together |
| `vendor/chess.js` | [chess.js](https://github.com/jhlywa/chess.js) 0.10.3, BSD licence |

Run the checks with Node:

```powershell
node --test "tests/*.test.cjs"
node --check js/app.js
```
