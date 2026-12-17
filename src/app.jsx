// Connect Four – components App, Board, Field, Status and Controls (JSX).
//
// Entry point in index.html:
//   <script type="text/babel" data-type="module" data-presets="react" src="src/app.jsx">
// Babel standalone compiles this file and puts the code inline into index.html.
// Relative imports are therefore resolved relative to index.html, not
// relative to src/: so './src/game.js' instead of './game.js'.
// Preset "react" (not "react-demo"): react-demo turns ES modules into UMD.
// React and createRoot come in as globals from lib/react/react-demo.js.

import { COLS } from './src/game.js'
import { playMove, undoMove, resetGame, canUndo } from './src/history.js'
import { loadOrCreateAppState, save, saveSnapshot, loadSnapshot, hasSnapshot, isValidAppState } from './src/storage.js'

const { useState, useEffect } = React

const THEME_KEY = 'c4theme'

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

const PLAYER_NAMES = { r: 'Rot', b: 'Blau' }
const PIECE_NAMES = { r: 'roter Stein', b: 'blauer Stein', '': 'leer' }

// Field: a single cell of the board.
// type is 'r', 'b' or '' (empty).
// Renders <div class="field"><div class="piece red|blue"></div></div>,
// for an empty cell just <div class="field"></div>.
// A click or Enter/Space on a cell drops a piece into its column.
// After the game ends (disabled) the cell can't be used and can't be focused.
const Field = ({ type, row, col, onColumnClick, onColumnHover, highlighted, disabled }) => {
  const color = type === 'r' ? 'red' : type === 'b' ? 'blue' : null
  const label = 'Spalte ' + (col + 1) + ', Zeile ' + (row + 1) + ', ' + PIECE_NAMES[type]

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      // Space would scroll the page otherwise
      event.preventDefault()
      onColumnClick(col)
    }
  }

  return (
    <div
      className={highlighted ? 'field col-hover' : 'field'}
      role="button"
      aria-label={label}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : () => onColumnClick(col)}
      onKeyDown={disabled ? undefined : handleKeyDown}
      onMouseEnter={disabled ? undefined : () => onColumnHover(col)}
    >
      {color && <div className={'piece ' + color}></div>}
    </div>
  )
}

// Board: renders the board using the Field component.
// board is a 6×7 array (rows from top to bottom).
// The column under the mouse pointer is highlighted slightly
// (class col-hover on its cells) while the game is running.
const Board = ({ board, onColumnClick, disabled }) => {
  const [hoveredCol, setHoveredCol] = useState(null)

  const fields = board.flatMap((rowCells, row) =>
    rowCells.map((type, col) => (
      <Field
        key={row * COLS + col}
        type={type}
        row={row}
        col={col}
        onColumnClick={onColumnClick}
        onColumnHover={setHoveredCol}
        highlighted={!disabled && hoveredCol === col}
        disabled={disabled}
      />
    ))
  )

  return (
    <div
      className={'board' + (disabled ? ' finished' : '')}
      onMouseLeave={() => setHoveredCol(null)}
    >
      {fields}
    </div>
  )
}

// Status: shows whose turn it is, who won, or a draw.
const Status = ({ status, next, winner }) => {
  let text
  if (status === 'won') text = PLAYER_NAMES[winner] + ' gewinnt'
  else if (status === 'draw') text = 'Unentschieden'
  else text = PLAYER_NAMES[next] + ' ist am Zug'

  // Color of the dot: current player, on a win the winner (see styles.css)
  const tone = status === 'won' ? winner : status === 'playing' ? next : ''

  return (
    <p className={['status', status, tone].filter(Boolean).join(' ')} role="status">
      {text}
    </p>
  )
}

// Controls: buttons «Undo», «Neues Spiel», «Speichern», «Laden»,
// «Server speichern» and «Server laden» (in this order).
// Undo is disabled as long as there is no move to undo.
// «Laden» is disabled as long as no valid snapshot exists.
// The server buttons stay off on a static host (GitHub Pages, npx serve).
// They are on only when server.js has placed its variable into the page.
const Controls = ({
  onUndo,
  undoDisabled,
  onNewGame,
  onSave,
  onLoad,
  loadDisabled,
  onServerSave,
  serverSaveDisabled,
  onServerLoad,
  serverLoadDisabled,
}) => (
  <div className="controls">
    <button type="button" className="undo" aria-label="Zug rückgängig machen" disabled={undoDisabled} onClick={onUndo}>
      Undo
    </button>
    <button type="button" className="new-game" aria-label="Neues Spiel" onClick={onNewGame}>
      Neues Spiel
    </button>
    <button type="button" className="save" aria-label="Spielstand speichern" onClick={onSave}>
      Speichern
    </button>
    <button type="button" className="load" aria-label="Gespeicherten Spielstand laden" disabled={loadDisabled} onClick={onLoad}>
      Laden
    </button>
    <button
      type="button"
      className="save-server"
      aria-label="Spielstand auf dem Server speichern"
      disabled={serverSaveDisabled}
      title={serverSaveDisabled ? 'Nur lokal mit npm start, nicht auf GitHub Pages' : undefined}
      onClick={onServerSave}
    >
      Server speichern
    </button>
    <button
      type="button"
      className="load-server"
      aria-label="Spielstand vom Server laden"
      disabled={serverLoadDisabled}
      title={serverLoadDisabled ? (serverSaveDisabled ? 'Nur lokal mit npm start, nicht auf GitHub Pages' : 'Zuerst Server speichern') : undefined}
      onClick={onServerLoad}
    >
      Server laden
    </button>
  </div>
)

// Reads the variable server.js copied into the page. On GitHub Pages the
// variable is missing: both server buttons stay off and nothing is requested.
function readServerSlot() {
  try {
    const active = window.__C4_SERVER__ === true
    const raw = window.__C4_SERVER_GAME__
    const game = isValidAppState(raw) ? { state: raw.state, stateSeq: raw.stateSeq } : null
    return { active, game }
  } catch {
    return { active: false, game: null }
  }
}

// App: container component, keeps the app state with useState.
// The state is the AppState object from src/history.js ({ state, stateSeq }):
// state is the current game state, stateSeq the undo history.
// All changes go through the pure functions playMove/undoMove/resetGame.
// On start the saved state is loaded from LocalStorage
// (or a new initial state is created). After every change it is saved
// automatically under the key c4game.
// «Speichern» / «Laden»: «Speichern» additionally stores a snapshot of the
// current app state (including the undo history) under c4game-snapshot.
// «Laden» restores that snapshot. Moves, undo and «Neues Spiel» never
// touch the snapshot.
// «Server speichern» / «Server laden»: with npm start the game is kept in a
// variable of that process. The page does not call an API. «Server speichern»
// posts the page so the process can assign the variable and send it back.
// «Server laden» reads that variable. A static host never sets it.
const App = () => {
  const [appState, setAppState] = useState(loadOrCreateAppState)
  // Separate from the app state, because saving doesn't change the app state.
  // Checked on start as well, so a snapshot from before a reload enables «Laden».
  const [snapshotAvailable, setSnapshotAvailable] = useState(() => hasSnapshot())
  // Copied from the local process when the page was sent. Stays empty on
  // GitHub Pages, so the server buttons stay disabled without a request.
  const [serverSlot] = useState(readServerSlot)
  const [theme, setTheme] = useState(readTheme)
  const { state, stateSeq } = appState

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Storage can be blocked. The chosen look still applies to this page.
    }
  }, [theme])

  // Save automatically whenever the app state changes (move, undo,
  // «Neues Spiel»). On no-ops playMove/undoMove return the same reference,
  // so the effect doesn't run again.
  useEffect(() => {
    save(appState)
  }, [appState])

  const handleColumnClick = (col) => {
    setAppState((current) => playMove(current, col))
  }

  // Undo also works after a win or a draw and unlocks the game again.
  const handleUndo = () => {
    setAppState((current) => undoMove(current))
  }

  // «Neues Spiel» clears the board and the history.
  const handleNewGame = () => {
    setAppState(resetGame())
  }

  // «Speichern» stores the current app state as a snapshot.
  // «Laden» is enabled only if a valid snapshot exists afterwards: if saving
  // failed, an older valid snapshot may still be there.
  const handleSave = () => {
    const saved = saveSnapshot(appState)
    setSnapshotAvailable(saved || hasSnapshot())
  }

  // «Laden» restores the snapshot (board, status and undo history).
  // A won or drawn snapshot comes back exactly as saved, so the board stays
  // locked until «Undo» is pressed. The save effect then writes it to c4game.
  const handleLoad = () => {
    const snapshot = loadSnapshot()
    if (snapshot !== null) setAppState(snapshot)
    else setSnapshotAvailable(false)
  }

  // Hands the current game to the local process. The process stores it in
  // savedGame and answers with the same page, now carrying that variable.
  const handleServerSave = () => {
    if (window.__C4_SERVER__ !== true) return
    const form = document.createElement('form')
    form.method = 'post'
    form.action = window.location.pathname
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = 'game'
    input.value = JSON.stringify({ state: appState.state, stateSeq: appState.stateSeq })
    form.append(input)
    document.body.append(form)
    form.submit()
  }

  // Restores the variable the process placed in this page. No request.
  const handleServerLoad = () => {
    if (serverSlot.game) setAppState(serverSlot.game)
  }

  const handleTheme = () => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'))
  }

  const finished = state.status !== 'playing'
  const dark = theme === 'dark'

  return (
    <main className="app">
      <h1 className="title">Vier gewinnt</h1>
      <Status status={state.status} next={state.next} winner={state.winner} />
      <Board board={state.board} onColumnClick={handleColumnClick} disabled={finished} />
      <Controls
        onUndo={handleUndo}
        undoDisabled={!canUndo(stateSeq)}
        onNewGame={handleNewGame}
        onSave={handleSave}
        onLoad={handleLoad}
        loadDisabled={!snapshotAvailable}
        onServerSave={handleServerSave}
        serverSaveDisabled={!serverSlot.active}
        onServerLoad={handleServerLoad}
        serverLoadDisabled={serverSlot.game == null}
      />
      <button
        type="button"
        className="theme-toggle"
        aria-pressed={dark}
        aria-label={dark ? 'Hellen Modus einschalten' : 'Dunklen Modus einschalten'}
        onClick={handleTheme}
      >
        <span className="theme-switch" aria-hidden="true">
          <svg className="theme-icon theme-icon-sun" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.4v2.2M12 19.4v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.4 12h2.2M19.4 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
          </svg>
          <svg className="theme-icon theme-icon-moon" viewBox="0 0 24 24">
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
          </svg>
          <span className="theme-knob" />
        </span>
      </button>
      <footer className="footer">
        <a className="doc-link" href="docs/index.html">Doku</a>
      </footer>
    </main>
  )
}

const root = createRoot(document.getElementById('root'))
root.render(<App />)
