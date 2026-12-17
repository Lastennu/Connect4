# Connect Four – mini project WBE HS26

**Author:** Luca Fatzer (solo project, ZHAW Informatik, class `bamc_aWin`)

## Links

- **Live demo (GitHub Pages):** [Enter deployment URL after enabling Pages]
- **Git repository:** [Enter URL of the ZHAW repo on github.zhaw.ch]

## Features

- Board with 6 rows and 7 columns. Clicking a cell drops the piece into the lowest free cell of that column; full columns are ignored.
- Win detection in all four directions (horizontal, vertical, both diagonals), and a draw when the board is full without a win.
- When the game is over, a message appears and no more moves can be made.
- Multiple **undo** goes back step by step to the empty board, also after a win or a draw.
- **New game** ("Neues Spiel") resets the board and the undo history.
- The game state, including the undo history, is saved automatically in LocalStorage and restored after a reload.
- **Save** ("Speichern") stores a snapshot of the current state, including the undo history, under the LocalStorage key `c4game-snapshot`. **Load** ("Laden") restores this snapshot; it is disabled as long as no valid snapshot exists. Moves, undo and "Neues Spiel" do not change the snapshot.
- Keyboard controls (Tab, Enter, Space), aria-labels and a responsive, minimalist design for desktop and mobile.

## Tech & architecture

- React with JSX, compiled in the browser with Babel Standalone, no build step.
- All components (App, Board, Field, Status, Controls) are in `src/app.jsx`.
- The pure game logic is in native ES modules: `winner.js` (win/draw), `immutable.js`, `game.js`, `history.js` (undo) and `storage.js`.
- State changes are non-destructive (`setInList`/`setInObj`); earlier game states stay in the `stateSeq` array for undo.
- The state is saved under the LocalStorage key `c4game`. When loading, the content is checked strictly; corrupted data leads back to the initial state.

## Screenshots

| Game in progress (desktop) | Win (desktop) | Mobile (390 px) |
|---|---|---|
| ![Game in progress](screenshots/desktop-midgame.png) | ![Win](screenshots/desktop-win.png) | ![Mobile view](screenshots/mobile-390.png) |

## Tests

The tests run with `npm test` (Node test runner `node:test`). They include unit tests of the game logic and smoke tests in headless Chrome that play the game in the browser.
