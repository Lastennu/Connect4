# Connect Four – mini project WBE HS26

Browser game "Connect Four" (Vier gewinnt) with React (JSX via Babel, no build step). It detects wins and draws, supports multiple undo and saves the game state automatically in LocalStorage. With "Speichern" a snapshot can be stored under `c4game-snapshot` and restored with "Laden". A sun/moon toggle switches between light and dark mode (stored under `c4theme`).

**Live demo:** https://lastennu.github.io/Connect4/ · **Repository:** https://github.com/Lastennu/Connect4

**Author:** Luca Fatzer (solo project, ZHAW Informatik, class `bamc_aWin`)

Short docs: [docs/README.md](docs/README.md) (Markdown, for the Moodle submission) or [docs/index.html](docs/index.html) (HTML view, linked from the "Doku" link on the game page).

## Project structure

```
index.html              game page, loads Babel, React and src/app.jsx
styles.css              styling (light and dark theme)
lib/
  babel/                Babel Standalone (compiles JSX in the browser)
  react/                React bundle incl. createRoot
src/
  app.jsx               all components (App, Board, Field, Status, Controls)
  winner.js             connect4Winner, isBoardFull, isEmptyCell
  immutable.js          setInList, setInObj (non-destructive updates)
  game.js               game logic: dropPiece, newGame, getStatus, …
  history.js            undo history (stateSeq) and app state
  storage.js            LocalStorage (c4game, c4game-snapshot) with validation
server.js               local process; one game kept in a variable
docs/
  README.md             short docs (Moodle submission)
  index.html            short docs as HTML page
  screenshots/          screenshots for the docs
tests/                  unit tests (node:test) and browser smoke tests
package.json            npm test = node --test tests/*.test.js
.gitignore
```

## Run locally

```bash
cd Connect4
npx serve .
# or
python3 -m http.server 8000
```

Then open `http://localhost:3000` (or `http://localhost:8000`) in the browser. The page has to run over HTTP: it uses ES modules, and for security reasons browsers block loading modules over `file://` (double-clicking `index.html`).

"Server speichern" and "Server laden" need the local process. It keeps one game, including the undo history, in a variable. The page does not call an API. GitHub Pages and `npx serve` do not run the process, so those two buttons stay off.

```bash
npm start
```

Open `http://127.0.0.1:3000`. "Server speichern" stores the current game in the process and reloads the page. "Server laden" restores that variable. Restarting the process clears it.

## Tests

```bash
npm test
```

The browser smoke tests need Chrome/Chromium; if the browser isn't found automatically, they are skipped. Set `CHROME_PATH=/path/to/chrome npm test` to run them.

## Enable GitHub Pages

1. Commit and push all project files, **without** `testbericht-schritt*.md`.
2. Open **Settings → Pages** in the repository.
3. Under "Build and deployment" choose **Deploy from a branch** as the source, branch `main`, folder `/ (root)`, then **Save**.
4. After a short while the page is published. All paths are relative, so they also work under `/<repo>/`.
5. Add the published URL and the repo URL to `docs/README.md` and `docs/index.html`.

## Checklist for the Moodle submission (until Sat 19.12.2026, 23:59)

- [x] Deployment URL and repo URL added to `docs/README.md` and `docs/index.html`
- [ ] Live page checked: playing, undo, "Neues Spiel", reload restores the state, "Doku" link works
- [ ] `npm test` green locally
- [ ] Docs (`docs/README.md`) uploaded to Moodle
