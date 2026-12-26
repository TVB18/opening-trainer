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
| `[ChesslyHoofdstuk "4 White ONLY Plays Nf3"]` | The chapter of that study (optional) |
| `[Gat "ja"]` | The course does not cover this line (optional) |
| `[Transpositie "ja"]` | The line reaches a course position by another move order (optional) |
| `[TranspositieVan "6.1 The 2. Nf3 London"]` | The study the line starts in (optional) |
| `[TranspositieZet "3.c4"]` | The opponent's move that leads into the study above (optional) |

In a transposition your own moves still come from the course: Chessly looks up
the answer by position, not by move order. The drill shows it as
"↪ Transpositie: begint in 6.1 …; met 3.c4 kom je in 4.1 The Catalan".

A comment after a move (`{ ... }`) is the explanation of that move. A hint
for one of your moves goes in the same comment as `[%hint ...]`, for example
`5. Nf3 { [%hint The pawn on e5 hangs.] Develops and attacks e5. }`. Most
chess programs hide `[%...]` commands, so the PGN stays readable.
Arrows and marked squares use the ChessBase/Lichess notation in that comment:
`[%cal Gg1f3,Rd1h5]` (arrows) and `[%csl Ye5]` (squares), with G, R, Y or B for
green, red, yellow or blue.

Two ways to load the files:

- **Koppel Obsidian-map** (Chrome/Edge): pick the `Schaakopeningen` folder of
  the vault. The app reads every `.pgn` in its `Assets` subfolder (or in the
  folder itself when there is no `Assets`) and writes explanations back into
  those files. The folder is remembered; on a later visit the browser asks for
  permission again with one click (**Opnieuw verbinden**).
- **Open PGN-bestanden**: read-only. Explanations, hints and drawings are kept in
  the browser (`opening-trainer-notes`, `-hints`, `-shapes`) until you use
  **Download PGN**.

The PGN files are ignored by git (`.gitignore`), because the moves come from
paid Chessly courses.

## Training

- **Start run** picks lines from your selection. The opponent plays the moves
  of the line; you play yours. A legal move that is not your repertoire move
  is taken back and counts as a mistake; after two wrong tries the right move
  is shown. Illegal moves are simply refused.
- **Losse lijnen kiezen** lists the lines per opening, chapter and study. Tick a
  chapter, a study or a single line on or off. The search field filters while you
  type, on names (`catalan`), a study or chapter number (`9.1`, `9`), moves from the
  start (`1.c4 e6 2.Nf3` or `c4 e6 Nf3`), a move at a given number (`4...dxc4`), one
  move anywhere (`Ne5`), or a combination (`catalan Ne5`). While searching,
  **Alle aan** and **Alle uit** only change the lines found (`js/finder.js`).
- **Oefen alleen deze** starts a run with only that chapter, study or search
  result, also lines you had ticked off. Your own selection is kept: **Terug naar
  mijn selectie** restores it, and so does changing the colour, an opening or a tick.
- Lines are weighted by frequency × weakness: a line you never practised
  counts double, and every recent mistake makes it more likely
  (`lineWeight()` in `js/trainer.js`). The previous line is avoided.
- **Hint** works in steps: first your own hint text (if the move has one; a
  dot on the button shows that), then the piece to move. **Toon zet** shows
  the move and counts as a mistake. Keys: H = hint, Space = next line.
- **Browsing back:** the buttons « ‹ › » under the move list (or the arrow
  keys, Home and End) show earlier positions of the line. Clicking a move in
  the list does the same. The Waarom card and Stockfish follow the shown move.
  While you look back the board has a dashed amber border and you cannot
  move; » or End brings you back to the current position.
- **Kopieer FEN / Kopieer PGN** copy the position on the board (FEN) or the
  moves up to it (PGN), also while browsing back. Paste them into Lichess or
  Chess.com analysis (Load FEN / Paste PGN).
- **Arrows and circles** (mouse only, as on Lichess): right-click a square for
  a circle, hold the right button and drag for an arrow. Green by default;
  Shift or Ctrl = red, Alt = blue, Shift + Alt = yellow. Draw the same one
  again to remove it; a left click on the board clears all. Without saving
  they disappear when the position changes; see below for keeping them.
- **Snelheid zetten** (Instellingen) sets how long a piece slides over the
  board: opponent moves and stepping with ‹ ›. Castling moves the rook too, and
  a captured piece stays visible until the attacker arrives. Far left = off.
  This is separate from **Tempo tegenstander**, the wait before the opponent moves.
- Practice set: All, Weakest 5, Missed in last run, or Never practised. When
  nothing matches, all selected lines are used.
- Lines with `[Gat "ja"]` end at the opponent's move; they are left out unless
  **Gaten in de cursus meenemen** is ticked.

## Explanations and hints (Waarom)

Click a move in the list under the board to read or write its explanation.
For your own moves there is a second box, **Hint**: the text you see before
you play that move. **Opslaan** saves both.
Explanations and hints are stored per position in the tree (the moves up to
and including that move), so a move shared by several lines gets the same text
in every line. Moves with a hint have an amber line in the move list.
Ctrl+Enter saves. **Open notitie in Obsidian** opens the opening's note
(`obsidian://open?vault=<vault name>&file=<folder>/<Event>`); set the vault
name under Settings.

If a PGN file was changed outside the app since it was loaded (by a script, another
tab or OneDrive), **Opslaan** does not overwrite it. Your text stays in the box and
**Nieuwe versie laden en opslaan** loads the new version, keeps your drill going and
puts your text in it. If the same move got a different text there, the app shows it
and asks you to click **Opslaan** again before replacing it.

### Reusing an explanation (Vergelijkbare uitleg)

Under the text box is a list of explanations you wrote for similar moves: first
the same position through another move order, then the same move in the same
opening, then the same move in other openings. Identical texts are listed once.
The search field looks through all your explanations, also at other moves.
**Overnemen** puts the text in the box (after what is already there); edit it
and click **Opslaan**. It is a copy: changing one does not change the other.
Click a result to see its position on a small board, from the same side as
your own board. Amber squares hold something else than on your board; the last
move has a cyan outline. The small board is for looking only.
The list stays closed when it is your turn in a drill.

### Saving arrows and circles

Draw on the board and click **Opslaan**: the drawing is stored with the move
that led to the position on the board, and appears there from then on. A saved
drawing follows the same rule as explanations: every line with the same moves
up to there gets it. Such moves have a green ↗ in the move list.

- When it is your turn in a drill, a saved drawing stays hidden because it could
  give away your move. **Toon** shows it anyway; looking back shows it too.
- A left click on the board only hides a saved drawing. To delete it, click
  **Wissen** and then **Opslaan**.
- **Kopieer PGN** copies moves only; **Download PGN** includes the drawings.

## Importing your own variations

Variations you write down in an Obsidian note can be merged into the
repertoire PGN. The note uses `# Chapter 1: …`, `## Study 2: …`,
`### Variation 3:` and one line of moves (`1. d4 d5 2. c4 e6 …`) per variation;
empty variations are skipped.

```powershell
node tools/import-variations.cjs "<note>.md" "<vault>\Repertoire zwart.pgn" "Queen's Gambit Declined"
```

This is a dry run; add `--write` to save. Running it again only adds what is
new. Nothing is saved when a move is illegal or when two lines give a different
own move in the same position. Reload the PGN in the app before you save a note
there: the app writes the lines it has in memory.

- `--recalc` also recalculates the percentages of the lines already in that
  opening, from the Lichess figures in the local cache (`local/`, not in Git).
  Without figures, the percentage is split evenly. For White's first three
  moves the real share counts, so a rare sideline stays rare; after that a
  branch's weight is divided over its continuations.
- `--zonder-laatste=8.1/4` leaves out the last move of variation 4 in study 8.1,
  for example when it clashes with your answer in the same position elsewhere.
- The import only adds and extends lines. If you shorten or change a variation
  in the note, remove the old line from the PGN yourself.

Notes, hints and drawings belong to the sequence of moves. A note on `3...a6` therefore
shows in every line that starts with the same moves, but not in a line that
reaches the position through another move order.

## Stockfish (Waarom)

Below the explanation, the Waarom card shows a Stockfish analysis of the
selected move (depth 14, about a second; switch it off under Settings with
**Stockfish-analyse in Waarom**):

- the evaluation after the move and before it, always from your side
  (+ is good for you, 1.00 is about a pawn), in words and as a bar;
- the three best moves in the position before the move, with the played move
  ticked, or shown separately when it is not in the top 3;
- for your moves: how far the next choice (or your move) is from the best;
  for opponent moves: whether the move gives you something extra.

In an opening the evaluation barely changes after a good move; the gap to the
alternatives says more. Differences under 0.2 are noise. The analysis only
looks at the move that was already played, so it never gives away the move
you still have to find. Results are cached per position in the browser
(`opening-trainer-engine`). The engine is
[stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2, lite
single-threaded (`vendor/stockfish/`, GPL-3.0, see `Copying.txt`); it runs in
a Web Worker and needs no special server headers.

## Look

Under Settings, **Stukken** picks the piece set and **Bord** the square colours
(dark neon or light). A piece set is a folder in `pieces/` with 12 SVG files:
`wK wQ wR wB wN wP bK bQ bR bB bN bP` (`.svg`), square, transparent background.
To add your own set, put such a folder in `pieces/` and add an `<option>` with
the folder name to `#pieceSet` in `index.html`.

The neon sets are generated by `tools/neon-pieces.cjs`: `neon` (cyan and pink,
both dark) and `neon-licht` (white pieces light, black pieces dark, so the sides
differ in brightness). Change shapes or colours there and run
`node tools/neon-pieces.cjs` for all sets, or `node tools/neon-pieces.cjs neon-licht`
for one. The app only loads the SVG files; it never runs the generator. Running
it again overwrites any hand edits in that set's folder.

## Progress

Stored in the browser (`opening-trainer-progress`): per line the attempts,
clean runs, the last 10 results and mistakes per move; and the top 10 runs
(fewest mistakes per line, then fastest). **Reset stats** asks for a second
click.

In the line table, the Opening column also shows the Chessly chapter and study
(for example "White ONLY Plays Nf3 › 4.1 The Catalan"), and marks transpositions
and gaps.

## Code

| File | Contents |
| --- | --- |
| `index.html`, `styles.css` | Layout and dark neon style |
| `js/repertoire.js` | Read and write PGN, explanations per position |
| `js/trainer.js` | Line selection, weighting, the drill, progress |
| `js/board.js` | The board (click or drag) |
| `pieces/neon/`, `pieces/neon-licht/`, `tools/neon-pieces.cjs` | Neon piece sets and their generator |
| `js/vault.js` | Obsidian folder via the File System Access API |
| `js/engine.js` | Stockfish in a Web Worker: UCI parsing, scores, cache |
| `js/app.js` | Wires everything together |
| `vendor/chess.js` | [chess.js](https://github.com/jhlywa/chess.js) 0.10.3, BSD licence |
| `vendor/stockfish/` | [stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 lite single-threaded, GPL-3.0 (`Copying.txt`) |

Run the checks with Node:

```powershell
node --test "tests/*.test.cjs"
node --check js/app.js
```
