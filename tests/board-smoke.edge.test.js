// Additional edge-case tests for step 4 (making it playable) and step 5 (multiple undo).
// Added by Tim (tester). Test file only, no production code changed.
// Replaces the edge-case tests from step 1 (static example board): since step 4 the app
// starts with an empty board. No dependency anymore on
// src/example-board.js (file removed in step 5).
//
// Checked for desktop 1280×800 and mobile 390×844 each:
// - empty start board (1 board, 42 empty cells, 7×6, colors, round cells,
//   title/heading, «Rot ist am Zug», button «Neues Spiel», HTTP, console)
// - clicks on lower rows: the piece falls into the lowest free cell of the
//   clicked column (empty and partly filled columns, columns 0..6)
// - player switch, stacking, full column
// - diagonal win ↗ and ↘, win for blue, locked after game over
// - draw (42 moves), locked afterwards, «Neues Spiel»
// - «Neues Spiel» in the middle of a game and after a win
// - aria-labels of the cells (update after moves), role, aria-disabled
// - layout: no horizontal overflow, important elements visible
// Step 6, additionally for each viewport:
// - reload in the middle of a game (board vs. game.js, status, undo history), then multiple
//   undo until empty and another reload
// - reload after a win (diagonal ↗ red, horizontal blue): locked, undo after reload,
//   keep playing, another reload
// - reload after a 42-move draw, undo after reload
// - «Neues Spiel» + reload
// - corrupted data under 'c4game' (broken JSON, manipulated board, inconsistent
//   status, invalid stateSeq entry) + reload
// - the buttons «Undo», «Neues Spiel», «Speichern» and «Laden»
// Step 7, additionally for each viewport:
// - column hover (.col-hover): exactly one column highlighted, switching, leaving the board,
//   no hover after a win/draw (even if the mouse was already on the board before),
//   hover active again right after undo from a win, hover after reload
// - status: colored dot (::before) red/blue, white pill on win and draw,
//   draw without a red/blue dot
// - :focus-visible rings via real Tab key on a cell, Undo and «Neues Spiel»
// - drop animation 200 ms and prefers-reduced-motion: reduce
// - layout: no horizontal and no vertical overflow (start, game, win, draw),
//   undo enabled vs. disabled distinguishable, contrast
// Step 8, additionally:
// - Node checks: no absolute root paths, all locally linked docs files exist,
//   docs/screenshots contains exactly the 3 PNGs used, .gitignore covers testbericht-schritt*.md,
//   placeholders and length of the docs, content of the root README
// - game page with docs footer for desktop 1280×800 and mobile 390×844 each: footer visible and in the
//   viewport, exactly 4 buttons, no horizontal/vertical overflow, docs link via Tab with
//   :focus-visible, status on draw without player class r/b (Anna's S7 nit), game state after
//   coming back from the docs
// - docs page and navigation under / and under /connect4/ (like GitHub Pages), desktop and mobile each:
//   click on «Doku», 3 screenshots loaded with HTTP 200, README.md HTTP 200, no horizontal
//   overflow, back link to the game (42 cells, click places a piece), direct requests HTTP 200
// The step 5 test «undo button present at start …» reloads the page and, since
// step 6, clears LocalStorage first, because otherwise the game state would be kept.
// Step 5, additionally for each viewport:
// - undo button disabled at start, multiple undo until empty, full column doesn't extend
//   the history, undo after a win (red vertical, blue diagonal, red diagonal),
//   undo after a 42-move draw, undo after «Neues Spiel» disabled
// - branching: undo + new move, then undo
// - keyboard: tabindex, focus via Tab, real Enter/Space keys, locked after game over
// - layout incl. undo button
//
// The move sequences for diagonals and draws come from
// tests/game.test.js and tests/game.edge.test.js (already checked there) and
// are additionally checked against src/game.js.
//
// Cleanup: debugging port 0 (free port from the system, read from
// DevToolsActivePort), own user-data-dir /tmp/tim-c4-edge-*. Chrome is
// stopped together with its child processes (own process group) and the directory is
// deleted afterwards. The server is closed including open connections.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { createInitialState, dropPiece } from '../src/game.js'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

function findBrowser() {
  const candidates = [process.env.CHROME_PATH, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean)
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { stdio: 'ignore' })
    if (!result.error && result.status === 0) return candidate
  }
  return null
}

function startServer() {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.join(projectRoot, pathname)
    if (!file.startsWith(projectRoot)) return void res.writeHead(403).end()
    fs.readFile(file, (error, data) => {
      if (error) return void res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] ?? 'application/octet-stream' })
      res.end(data)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function killTree(chrome, signal = 'SIGTERM') {
  try {
    process.kill(-chrome.pid, signal)
  } catch {
    try {
      chrome.kill(signal)
    } catch {}
  }
}

async function launchBrowser(browserPath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tim-c4-edge-'))
  const chrome = spawn(
    browserPath,
    ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + userDataDir, 'about:blank'],
    { stdio: 'ignore', detached: true }
  )
  let hasExited = false
  const exited = new Promise((resolve) =>
    chrome.on('exit', () => {
      hasExited = true
      resolve()
    })
  )
  const cleanup = async () => {
    killTree(chrome)
    const done = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)])
    if (!done) {
      killTree(chrome, 'SIGKILL')
      await Promise.race([exited, sleep(2000)])
    }
    fs.rmSync(userDataDir, { recursive: true, force: true })
  }

  let port = null
  for (let i = 0; i < 100 && !port; i++) {
    try {
      port = fs.readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim() || null
    } catch {}
    if (!port) await sleep(100)
  }
  let targets = []
  for (let i = 0; i < 50 && port; i++) {
    try {
      targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json()
      if (targets.some((t) => t.type === 'page')) break
    } catch {}
    await sleep(100)
  }
  const page = targets.find((t) => t.type === 'page')
  if (!page) {
    await cleanup()
    throw new Error('Headless browser not reachable')
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve) => (ws.onopen = resolve))

  let id = 0
  const pending = new Map()
  const consoleErrors = []
  const consoleWarnings = []
  const badResponses = []
  const failedLoads = []
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((a) => a.value ?? a.description).join(' ')
      if (message.params.type === 'error') consoleErrors.push(text)
      if (message.params.type === 'warning') consoleWarnings.push(text)
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails
      consoleErrors.push(details.exception?.description ?? details.text)
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      consoleErrors.push(message.params.entry.text + ' ' + (message.params.entry.url ?? ''))
    }
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
      badResponses.push(message.params.response.status + ' ' + message.params.response.url)
    }
    if (message.method === 'Network.loadingFailed' && !message.params.canceled) {
      failedLoads.push(message.params.errorText + ' ' + (message.params.type ?? ''))
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(new Error('Connection to browser closed'))
      const i = ++id
      pending.set(i, resolve)
      ws.send(JSON.stringify({ id: i, method, params }))
    })

  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('Network.enable')

  return {
    consoleErrors,
    consoleWarnings,
    badResponses,
    failedLoads,
    async setViewport(width, height, mobile) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
    },
    async open(url) {
      await send('Page.navigate', { url })
    },
    async evaluate(expression) {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.result.exceptionDetails) {
        const details = response.result.exceptionDetails
        throw new Error(details.exception?.description ?? details.text)
      }
      return response.result.result.value
    },
    // Real key presses via the DevTools Protocol (not synthetic events)
    async pressKey(key) {
      const map = {
        Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
        ' ': { code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
        Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
      }
      const info = map[key]
      await send('Input.dispatchKeyEvent', { type: info.text ? 'keyDown' : 'rawKeyDown', key, ...info })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: info.code, windowsVirtualKeyCode: info.windowsVirtualKeyCode })
      await sleep(40)
    },
    // Real mouse movement via the DevTools Protocol (step 7: column hover)
    async mouseMove(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
      await sleep(60)
    },
    // Emulate media features (step 7: prefers-reduced-motion)
    async setMedia(features) {
      await send('Emulation.setEmulatedMedia', { features })
      await sleep(60)
    },
    async screenshot(file) {
      const response = await send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(file, Buffer.from(response.result.data, 'base64'))
    },
    async close() {
      ws.close()
      await cleanup()
      if (!hasExited) killTree(chrome, 'SIGKILL')
      chrome.unref()
    },
  }
}

// Reads board, status, labels, layout and colors from the DOM
const READ_PAGE = `(() => {
  const fields = [...document.querySelectorAll('.board .field')]
  const values = fields.map((f) => {
    const children = [...f.children]
    if (children.length === 0) return ''
    if (children.length !== 1) return '?'
    const p = children[0]
    if (p.tagName !== 'DIV' || !p.classList.contains('piece')) return '?'
    if (p.classList.contains('red')) return 'r'
    if (p.classList.contains('blue')) return 'b'
    return '?'
  })
  const board = document.querySelector('.board')
  const cs = board ? getComputedStyle(board) : null
  const distinct = (list) => new Set(list).size
  const tops = fields.map((f) => Math.round(f.getBoundingClientRect().top))
  const lefts = fields.map((f) => Math.round(f.getBoundingClientRect().left))
  let domOrderMatchesGeometry = true
  for (let i = 1; i < fields.length; i++) {
    const a = fields[i - 1].getBoundingClientRect()
    const b = fields[i].getBoundingClientRect()
    const sameRowNextCol = Math.round(a.top) === Math.round(b.top) && b.left > a.left
    const nextRow = b.top > a.top && b.left < a.left
    if (!sameRowNextCol && !nextRow) domOrderMatchesGeometry = false
  }
  const shapes = fields.map((f) => {
    const r = f.getBoundingClientRect()
    return Math.abs(r.width - r.height) < 1 && getComputedStyle(f).borderRadius === '50%'
  })
  const bg = (el) => getComputedStyle(el).backgroundColor
  const pieceColor = (cls) => {
    const el = document.querySelector('.board .field > .piece.' + cls)
    return el ? bg(el) : null
  }
  const emptyField = fields.find((f) => f.children.length === 0)
  const status = document.querySelector('.status')
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Neues Spiel')
  const visible = (el) => {
    if (!el) return false
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' &&
      r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5
  }
  // Is this element really at the center of each cell and of the button?
  const hitFields = fields.filter((f) => {
    const r = f.getBoundingClientRect()
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return el && (el === f || f.contains(el))
  }).length
  let buttonHit = false
  if (button) {
    const r = button.getBoundingClientRect()
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    buttonHit = !!el && (el === button || button.contains(el))
  }
  return {
    boards: document.querySelectorAll('.board').length,
    fields: fields.length,
    values,
    red: values.filter((v) => v === 'r').length,
    blue: values.filter((v) => v === 'b').length,
    pieces: values.filter((v) => v === 'r' || v === 'b').length,
    cssColumns: cs ? cs.gridTemplateColumns.split(' ').filter(Boolean).length : 0,
    cssRows: cs ? cs.gridTemplateRows.split(' ').filter(Boolean).length : 0,
    geoColumns: distinct(lefts),
    geoRows: distinct(tops),
    domOrderMatchesGeometry,
    allSquareAndRound: shapes.length > 0 && shapes.every(Boolean),
    redBg: pieceColor('red'),
    blueBg: pieceColor('blue'),
    emptyBg: emptyField ? bg(emptyField) : null,
    title: document.title,
    h1: document.querySelector('h1') ? document.querySelector('h1').textContent.trim() : null,
    babel: typeof Babel !== 'undefined',
    react: typeof React !== 'undefined',
    createRoot: typeof createRoot === 'function',
    status: status ? status.textContent.trim() : null,
    statusRole: status ? status.getAttribute('role') : null,
    statusClass: status ? status.className : null,
    boardFinished: board ? board.classList.contains('finished') : null,
    fieldLabels: fields.map((f) => f.getAttribute('aria-label')),
    fieldRoles: fields.map((f) => f.getAttribute('role')),
    fieldDisabled: fields.map((f) => f.getAttribute('aria-disabled')),
    newGame: button ? { ariaLabel: button.getAttribute('aria-label'), disabled: button.disabled } : null,
    fieldTabIndexes: fields.map((f) => f.getAttribute('tabindex')),
    active: (() => {
      const el = document.activeElement
      const idx = fields.indexOf(el)
      if (idx >= 0) return { kind: 'field', index: idx, focusVisible: el.matches(':focus-visible') }
      if (el && el.classList.contains('undo')) return { kind: 'undo' }
      if (el && el.classList.contains('new-game')) return { kind: 'new-game' }
      return { kind: el ? el.tagName : null }
    })(),
    undo: (() => {
      const undo = document.querySelector('button.undo')
      if (!undo) return null
      const r = undo.getBoundingClientRect()
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return {
        text: undo.textContent.trim(),
        disabled: undo.disabled,
        ariaLabel: undo.getAttribute('aria-label'),
        visible: visible(undo),
        hit: !!el && (el === undo || undo.contains(el)),
        color: getComputedStyle(undo).color,
        rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      }
    })(),
    newGameRect: button ? (() => { const r = button.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } })() : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    visible: {
      title: visible(document.querySelector('h1')),
      status: visible(status),
      board: visible(board),
      newGame: visible(button),
    },
    hitFields,
    buttonHit,
    innerWidth: window.innerWidth,
    buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()),
    stored: (() => {
      try {
        const raw = localStorage.getItem('c4game')
        return raw === null ? null : JSON.parse(raw)
      } catch {
        return 'unparsable'
      }
    })(),
  }
})()`

// Clicks the cell in row (0 = top) and column col (0 = left)
const clickField = (row, col) => `(async () => {
  document.querySelectorAll('.board .field')[${row} * 7 + ${col}].click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

const clickUndo = `(async () => {
  document.querySelector('button.undo').click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

// Focuses the cell in row, column col and reports whether it has focus
const focusField = (row, col) => `(() => {
  const f = document.querySelectorAll('.board .field')[${row} * 7 + ${col}]
  f.focus()
  return document.activeElement === f
})()`

const clickNewGame = `(async () => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Neues Spiel')
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

const at = (page, row, col) => page.values[row * 7 + col]

// Expected board and expected status from the pure game logic
function expectedGame(moves) {
  let state = createInitialState()
  for (const { col } of moves) state = dropPiece(state, col)
  return state
}

function expectedStatusText(state) {
  const names = { r: 'Rot', b: 'Blau' }
  if (state.status === 'won') return names[state.winner] + ' gewinnt'
  if (state.status === 'draw') return 'Unentschieden'
  return names[state.next] + ' ist am Zug'
}

// Move sequences from tests/game.test.js / tests/game.edge.test.js
const DIAG_UP_RIGHT_RED = [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3] // ↗, red: (5,0) (4,1) (3,2) (2,3)
const DIAG_DOWN_RIGHT_BLUE = [0, 6, 4, 2, 1, 2, 5, 6, 6, 3, 1, 1, 3, 4, 4, 6, 0, 5, 0, 0] // ↘, blue
const DIAG_UP_LEFT_RED = [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]
const BLUE_HORIZONTAL = [6, 0, 6, 1, 5, 2, 4, 3]
const BLUE_VERTICAL = [0, 1, 0, 1, 0, 1, 6, 1]
const DRAW_SEQUENCE = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
]

const browserPath = findBrowser()
const skipReason = browserPath ? false : 'No Chrome/Chromium found – browser tests skipped (set CHROME_PATH).'

for (const viewport of [
  { label: 'Desktop 1280×800', width: 1280, height: 800, mobile: false },
  { label: 'Mobile 390×844', width: 390, height: 844, mobile: true },
]) {
  describe('Step 4 edge cases – ' + viewport.label, { skip: skipReason }, () => {
    let server
    let browser

    const read = () => browser.evaluate(READ_PAGE)
    const click = (row, col) => browser.evaluate(clickField(row, col))
    const reset = () => browser.evaluate(clickNewGame)
    const undo = () => browser.evaluate(clickUndo)
    // Plays columns, clicking on different rows alternately
    const playColumns = async (columns, rows = [0, 2, 5, 1, 4, 3]) => {
      for (let i = 0; i < columns.length; i++) await click(rows[i % rows.length], columns[i])
    }
    const reload = async () => {
      await browser.open('http://127.0.0.1:' + server.address().port + '/')
      for (let i = 0; i < 50; i++) {
        const count = await browser.evaluate("document.querySelectorAll('.board .field').length")
        if (count > 0) break
        await sleep(200)
      }
    }
    const assertMatchesLogic = (page, state, message) => {
      assert.deepEqual(page.values, state.board.flat(), message + ': board')
      assert.equal(page.status, expectedStatusText(state), message + ': Status')
    }

    before(async () => {
      server = await startServer()
      browser = await launchBrowser(browserPath)
      await browser.setViewport(viewport.width, viewport.height, viewport.mobile)
      await reload()
    })

    after(async () => {
      await browser?.close()
      server?.closeAllConnections?.()
      await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
    })

    // ----- Empty start board -----

    test('start: exactly one board with 42 empty cells', async () => {
      const page = await read()
      assert.equal(page.boards, 1)
      assert.equal(page.fields, 42)
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.pieces, 0)
    })

    test('start: layout 7 columns × 6 rows, DOM order row by row', async () => {
      const page = await read()
      assert.equal(page.cssColumns, 7)
      assert.equal(page.cssRows, 6)
      assert.equal(page.geoColumns, 7)
      assert.equal(page.geoRows, 6)
      assert.equal(page.domOrderMatchesGeometry, true)
      assert.equal(page.allSquareAndRound, true)
    })

    test('start: «Rot ist am Zug», «Neues Spiel» button, title and heading', async () => {
      const page = await read()
      assert.equal(page.status, 'Rot ist am Zug')
      assert.ok(page.newGame, '«Neues Spiel» button missing')
      assert.equal(page.newGame.disabled, false)
      assert.equal(page.title, 'Vier gewinnt')
      assert.equal(page.h1, 'Vier gewinnt')
      assert.equal(page.babel, true)
      assert.equal(page.react, true)
      assert.equal(page.createRoot, true)
      assert.equal(page.boardFinished, false)
    })

    test('empty cells are light, all cells square and round', async () => {
      const page = await read()
      assert.ok(page.emptyBg, 'no empty cell found')
      const [er, eg, eb] = page.emptyBg.match(/\d+/g).slice(0, 3).map(Number)
      assert.ok(Math.min(er, eg, eb) > 200, 'empty cell is not light: ' + page.emptyBg)
      assert.equal(page.allSquareAndRound, true)
    })

    // ----- Clicks on lower rows -----

    test('click on lower rows of an empty column: piece falls all the way down', async () => {
      await reset()
      // Row 2 (index 1), column 0 → bottom row 6 (index 5), red
      await click(1, 0)
      let page = await read()
      assert.equal(at(page, 5, 0), 'r')
      assert.equal(page.pieces, 1)
      assert.equal(page.status, 'Blau ist am Zug')

      // Row 5 (index 4), column 6 → bottom row, blue
      await click(4, 6)
      page = await read()
      assert.equal(at(page, 5, 6), 'b')
      assert.equal(page.pieces, 2)

      // Top row (index 0), column 3 → bottom row, red
      await click(0, 3)
      page = await read()
      assert.equal(at(page, 5, 3), 'r')
      assert.equal(page.pieces, 3)
      // Nothing in other rows of these columns
      assert.equal(at(page, 1, 0), '')
      assert.equal(at(page, 4, 6), '')
      assert.equal(at(page, 0, 3), '')
    })

    test('click on lower rows of a partly filled column: piece lands on the stack', async () => {
      await reset()
      await click(5, 2) // red at the bottom
      await click(1, 2) // blue on top of red, clicked in row 2
      let page = await read()
      assert.equal(at(page, 5, 2), 'r')
      assert.equal(at(page, 4, 2), 'b')
      assert.equal(page.pieces, 2)

      await click(2, 2) // red, clicked in row 3
      page = await read()
      assert.deepEqual([3, 4, 5].map((row) => at(page, row, 2)), ['r', 'b', 'r'])
      assert.equal(at(page, 2, 2), '')
      assert.equal(page.pieces, 3)
      // Other columns stay empty
      for (const col of [0, 1, 3, 4, 5, 6]) {
        for (let row = 0; row < 6; row++) assert.equal(at(page, row, col), '', 'column ' + col + ' row ' + row)
      }
    })

    test('row-column mapping: every column 0..6, clicked in changing rows', async () => {
      await reset()
      const moves = []
      // First round: one piece each in columns 0..6 (no win possible, only bottom row)
      const rowsFirst = [2, 5, 1, 4, 0, 3, 2]
      for (let col = 0; col < 7; col++) {
        await click(rowsFirst[col], col)
        moves.push({ col })
      }
      let page = await read()
      assertMatchesLogic(page, expectedGame(moves), 'first round')
      // 7 moves: columns 0,2,4,6 red, columns 1,3,5 blue
      for (let col = 0; col < 7; col++) assert.equal(at(page, 5, col), col % 2 === 0 ? 'r' : 'b', 'column ' + col)

      // Second round backwards 6..0, again clicked from different rows
      const rowsSecond = [5, 0, 4, 1, 3, 2, 5]
      for (let i = 0, col = 6; col >= 0; col--, i++) {
        await click(rowsSecond[i], col)
        moves.push({ col })
      }
      page = await read()
      assertMatchesLogic(page, expectedGame(moves), 'second round')
      // First round 0..6, second round backwards 6..0: each column has exactly 2 pieces,
      // at the bottom the color from the first round, above it the other one
      for (let col = 0; col < 7; col++) {
        assert.equal(at(page, 5, col), col % 2 === 0 ? 'r' : 'b', 'column ' + col + ' bottom')
        assert.equal(at(page, 4, col), col % 2 === 0 ? 'b' : 'r', 'column ' + col + ' top')
        for (let row = 0; row < 4; row++) assert.equal(at(page, row, col), '', 'column ' + col + ' row ' + row)
      }
      assert.equal(page.pieces, 14)
    })

    test('click on an already occupied cell affects its column', async () => {
      await reset()
      await click(5, 4) // red in (5,4)
      await click(5, 4) // click on the red piece itself → blue on top
      const page = await read()
      assert.equal(at(page, 5, 4), 'r')
      assert.equal(at(page, 4, 4), 'b')
      assert.equal(page.pieces, 2)
    })

    // ----- Player switch, stacking, full column -----

    test('player switch: red and blue alternate, status changes with them', async () => {
      await reset()
      const columns = [1, 3, 5, 0, 6, 2]
      const expectedTurn = ['Blau ist am Zug', 'Rot ist am Zug']
      for (let i = 0; i < columns.length; i++) {
        await click(i % 6, columns[i])
        const page = await read()
        assert.equal(page.status, expectedTurn[i % 2], 'after move ' + (i + 1))
        assert.equal(at(page, 5, columns[i]), i % 2 === 0 ? 'r' : 'b')
      }
    })

    test('stacking: 6 pieces in one column, 7th click on full column changes nothing', async () => {
      await reset()
      const rows = [0, 5, 2, 4, 1, 3]
      for (let i = 0; i < 6; i++) await click(rows[i], 3)
      let page = await read()
      assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => at(page, row, 3)), ['b', 'r', 'b', 'r', 'b', 'r'])
      assert.equal(page.pieces, 6)
      assert.equal(page.status, 'Rot ist am Zug')

      // 7th click, on the top row and on a middle row of the full column
      await click(0, 3)
      await click(3, 3)
      const afterFull = await read()
      assert.deepEqual(afterFull.values, page.values)
      assert.equal(afterFull.status, 'Rot ist am Zug')

      // Red is still to move and can play in another column
      await click(2, 5)
      page = await read()
      assert.equal(at(page, 5, 5), 'r')
      assert.equal(page.status, 'Blau ist am Zug')
    })

    // ----- Diagonals and win for blue -----

    test('diagonal win ↗ for red, further clicks locked afterwards', async () => {
      await reset()
      await playColumns(DIAG_UP_RIGHT_RED)
      const page = await read()
      const state = expectedGame(DIAG_UP_RIGHT_RED.map((col) => ({ col })))
      assert.equal(state.status, 'won')
      assertMatchesLogic(page, state, 'diagonal ↗')
      assert.equal(page.status, 'Rot gewinnt')
      assert.deepEqual([at(page, 5, 0), at(page, 4, 1), at(page, 3, 2), at(page, 2, 3)], ['r', 'r', 'r', 'r'])

      for (const [row, col] of [[0, 0], [2, 2], [5, 4], [1, 5], [3, 6], [4, 1]]) await click(row, col)
      const locked = await read()
      assert.deepEqual(locked.values, page.values)
      assert.equal(locked.status, 'Rot gewinnt')
    })

    test('diagonal win ↘ for blue, further clicks locked afterwards', async () => {
      await reset()
      await playColumns(DIAG_DOWN_RIGHT_BLUE)
      const page = await read()
      const state = expectedGame(DIAG_DOWN_RIGHT_BLUE.map((col) => ({ col })))
      assert.equal(state.status, 'won')
      assert.equal(state.winner, 'b')
      assertMatchesLogic(page, state, 'diagonal ↘')
      assert.equal(page.status, 'Blau gewinnt')

      for (const [row, col] of [[0, 0], [2, 3], [5, 6], [1, 2], [3, 5]]) await click(row, col)
      const locked = await read()
      assert.deepEqual(locked.values, page.values)
      assert.equal(locked.status, 'Blau gewinnt')
    })

    test('diagonal win ↖ for red', async () => {
      await reset()
      await playColumns(DIAG_UP_LEFT_RED)
      const page = await read()
      assertMatchesLogic(page, expectedGame(DIAG_UP_LEFT_RED.map((col) => ({ col }))), 'Diagonale ↖')
      assert.equal(page.status, 'Rot gewinnt')
    })

    test('vertical win for blue, clicks on other columns locked afterwards', async () => {
      await reset()
      await playColumns(BLUE_VERTICAL)
      const page = await read()
      assert.equal(page.status, 'Blau gewinnt')
      assert.deepEqual([2, 3, 4, 5].map((row) => at(page, row, 1)), ['b', 'b', 'b', 'b'])
      for (const col of [0, 2, 3, 4, 5, 6]) await click(2, col)
      const locked = await read()
      assert.deepEqual(locked.values, page.values)
      assert.equal(locked.status, 'Blau gewinnt')
    })

    test('horizontal win for blue', async () => {
      await reset()
      await playColumns(BLUE_HORIZONTAL)
      const page = await read()
      assertMatchesLogic(page, expectedGame(BLUE_HORIZONTAL.map((col) => ({ col }))), 'blue horizontal')
      assert.equal(page.status, 'Blau gewinnt')
    })

    // ----- Draw -----

    test('draw: 42 moves without a win, all cells occupied, further clicks locked', async () => {
      await reset()
      const moves = []
      for (let i = 0; i < DRAW_SEQUENCE.length; i++) {
        await click((i * 5 + 2) % 6, DRAW_SEQUENCE[i])
        moves.push({ col: DRAW_SEQUENCE[i] })
        if (i < DRAW_SEQUENCE.length - 1) {
          const mid = await read()
          assert.notEqual(mid.status, 'Unentschieden', 'draw too early after move ' + (i + 1))
          assert.ok(!/gewinnt/.test(mid.status), 'unexpected win after move ' + (i + 1) + ': ' + mid.status)
        }
      }
      const page = await read()
      const state = expectedGame(moves)
      assert.equal(state.status, 'draw')
      assertMatchesLogic(page, state, 'draw')
      assert.equal(page.status, 'Unentschieden')
      assert.equal(page.pieces, 42)
      assert.equal(page.red, 21)
      assert.equal(page.blue, 21)
      assert.ok(!page.values.includes(''))

      for (let col = 0; col < 7; col++) await click(col % 6, col)
      const locked = await read()
      assert.deepEqual(locked.values, page.values)
      assert.equal(locked.status, 'Unentschieden')

      await reset()
      const fresh = await read()
      assert.deepEqual(fresh.values, Array(42).fill(''))
      assert.equal(fresh.status, 'Rot ist am Zug')
    })

    // ----- New game -----

    test('«Neues Spiel» in the middle of a game resets, red to move afterwards', async () => {
      await reset()
      await playColumns([2, 2, 3, 4, 0])
      let page = await read()
      assert.equal(page.pieces, 5)
      await reset()
      page = await read()
      assert.equal(page.fields, 42)
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.status, 'Rot ist am Zug')
      await click(1, 6)
      page = await read()
      assert.equal(at(page, 5, 6), 'r')
      assert.equal(page.status, 'Blau ist am Zug')
    })

    test('«Neues Spiel» after a win resets and unlocks clicks again', async () => {
      await reset()
      await playColumns(DIAG_UP_RIGHT_RED)
      let page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      await reset()
      page = await read()
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.status, 'Rot ist am Zug')
      assert.equal(page.boardFinished, false)
      await click(4, 3)
      page = await read()
      assert.equal(at(page, 5, 3), 'r')
      assert.equal(page.pieces, 1)
    })

    test('«Neues Spiel» on an empty board stays empty', async () => {
      await reset()
      await reset()
      const page = await read()
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.status, 'Rot ist am Zug')
    })

    // ----- aria-labels / accessibility -----

    test('aria-labels: «Spalte n, Zeile m, leer» at start, role=button, aria-disabled=false', async () => {
      await reset()
      const page = await read()
      assert.equal(page.fieldLabels.length, 42)
      page.fieldLabels.forEach((label, index) => {
        const row = Math.floor(index / 7) + 1
        const col = (index % 7) + 1
        assert.equal(label, 'Spalte ' + col + ', Zeile ' + row + ', leer', 'cell ' + index)
      })
      assert.ok(page.fieldRoles.every((role) => role === 'button'))
      assert.ok(page.fieldDisabled.every((d) => d === 'false'))
      assert.equal(page.newGame.ariaLabel, 'Neues Spiel')
      assert.equal(page.statusRole, 'status')
    })

    test('aria-labels update after moves and «Neues Spiel»', async () => {
      await reset()
      await click(1, 2) // red → (5,2)
      await click(5, 2) // blue → (4,2)
      let page = await read()
      assert.equal(page.fieldLabels[5 * 7 + 2], 'Spalte 3, Zeile 6, roter Stein')
      assert.equal(page.fieldLabels[4 * 7 + 2], 'Spalte 3, Zeile 5, blauer Stein')
      assert.equal(page.fieldLabels[3 * 7 + 2], 'Spalte 3, Zeile 4, leer')
      await reset()
      page = await read()
      assert.ok(page.fieldLabels.every((label) => label.endsWith(', leer')))
    })

    test('aria-disabled and class finished after game over, reset after «Neues Spiel»', async () => {
      await reset()
      await playColumns(BLUE_VERTICAL)
      let page = await read()
      assert.equal(page.status, 'Blau gewinnt')
      assert.ok(page.fieldDisabled.every((d) => d === 'true'))
      assert.equal(page.boardFinished, true)
      await reset()
      page = await read()
      assert.ok(page.fieldDisabled.every((d) => d === 'false'))
      assert.equal(page.boardFinished, false)
    })

    // ----- Layout -----

    test('layout: no horizontal overflow, important elements visible and clickable', async () => {
      await reset()
      await playColumns([3, 3, 4, 2])
      const page = await read()
      assert.equal(page.innerWidth, viewport.width)
      assert.ok(page.scrollWidth <= page.clientWidth, 'horizontal overflow: ' + page.scrollWidth + ' > ' + page.clientWidth)
      assert.ok(page.bodyScrollWidth <= page.clientWidth, 'body overflow: ' + page.bodyScrollWidth + ' > ' + page.clientWidth)
      assert.deepEqual(page.visible, { title: true, status: true, board: true, newGame: true })
      assert.equal(page.hitFields, 42, 'not all cells are clickable at their center')
      assert.equal(page.buttonHit, true, '«Neues Spiel» button is not clickable')
    })

    // ----- Piece colors -----

    test('colors: red and blue pieces are red and blue and distinguishable from empty cells', async () => {
      await reset()
      await click(2, 1)
      await click(3, 4)
      const page = await read()
      assert.ok(page.redBg && page.blueBg && page.emptyBg)
      const parse = (c) => c.match(/\d+/g).slice(0, 3).map(Number)
      const [rr, rg, rb] = parse(page.redBg)
      const [br, bgc, bb] = parse(page.blueBg)
      assert.ok(rr > rg + 60 && rr > rb + 60, 'red piece is not red: ' + page.redBg)
      assert.ok(bb > br + 60 && bb > bgc + 40, 'blue piece is not blue: ' + page.blueBg)
      assert.notEqual(page.emptyBg, page.redBg)
      assert.notEqual(page.emptyBg, page.blueBg)
    })

    // =====================================================================
    // Step 5: multiple undo
    // =====================================================================

    test('Step 5 – undo button present at start, labeled and disabled', async () => {
      // Since step 6 the game state survives a reload: clear LocalStorage first
      await browser.evaluate("localStorage.removeItem('c4game')")
      await reload()
      const page = await read()
      assert.ok(page.undo, 'button .undo missing')
      assert.equal(page.undo.text, 'Undo')
      assert.equal(page.undo.disabled, true)
      assert.ok(page.undo.ariaLabel, 'aria-label on button .undo missing')
      assert.equal(page.undo.visible, true)

      // Clicking the disabled button changes nothing
      await undo()
      const after = await read()
      assert.deepEqual(after.values, Array(42).fill(''))
      assert.equal(after.undo.disabled, true)
    })

    test('Step 5 – after the first move undo is enabled, multiple undo down to the empty board', async () => {
      await reset()
      const moves = [3, 2, 3, 4, 0, 6, 6]
      const boards = [(await read()).values]
      for (const col of moves) {
        await click(2, col)
        const page = await read()
        assert.equal(page.undo.disabled, false, 'undo after move in column ' + col)
        boards.push(page.values)
      }
      // Back step by step, exactly one piece less each time, previous board
      for (let i = moves.length; i > 0; i--) {
        await undo()
        const page = await read()
        assert.deepEqual(page.values, boards[i - 1], 'board after undo to ' + (i - 1) + ' pieces')
        assert.equal(page.pieces, i - 1)
        assert.equal(page.status, (i - 1) % 2 === 0 ? 'Rot ist am Zug' : 'Blau ist am Zug')
        assert.equal(page.undo.disabled, i - 1 === 0, 'disabled after undo to ' + (i - 1))
      }
      const empty = await read()
      assert.deepEqual(empty.values, Array(42).fill(''))
      assert.equal(empty.status, 'Rot ist am Zug')
      assert.equal(empty.undo.disabled, true)

      // Another undo on an empty history changes nothing
      await undo()
      const again = await read()
      assert.deepEqual(again.values, Array(42).fill(''))
      assert.equal(again.undo.disabled, true)
    })

    test('Step 5 – click on a full column doesn\'t extend the history', async () => {
      await reset()
      // Fill column 3 six times (alternating, no vertical win), clicks from different rows
      for (let i = 0; i < 6; i++) await click(i, 3)
      // Then red in column 5
      await click(4, 5)
      let page = await read()
      assert.equal(page.pieces, 7)
      assert.equal(page.status, 'Blau ist am Zug')

      // Blue clicks the full column 3 twice: nothing happens
      await click(0, 3)
      await click(3, 3)
      page = await read()
      assert.equal(page.pieces, 7)
      assert.equal(page.status, 'Blau ist am Zug')

      // 1× undo removes exactly the last real piece (red in column 5)
      await undo()
      page = await read()
      assert.equal(page.pieces, 6)
      assert.equal(at(page, 5, 5), '')
      assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => at(page, row, 3)), ['b', 'r', 'b', 'r', 'b', 'r'])
      assert.equal(page.status, 'Rot ist am Zug')

      // 6 more undos lead to the empty board, undo then disabled
      for (let i = 0; i < 6; i++) await undo()
      page = await read()
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.undo.disabled, true)
    })

    test('Step 5 – undo after a win by red (vertical): game unlocked again, different move possible', async () => {
      await reset()
      await playColumns([0, 1, 0, 1, 0, 1])
      const beforeWin = await read()
      await click(3, 0)
      let page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      assert.equal(page.boardFinished, true)
      assert.equal(page.undo.disabled, false, 'undo after a win must be enabled')

      // A click after game over doesn't extend the history
      await click(2, 4)
      await undo()
      page = await read()
      assert.deepEqual(page.values, beforeWin.values)
      assert.equal(page.status, 'Rot ist am Zug')
      assert.equal(page.boardFinished, false)
      assert.ok(page.fieldDisabled.every((d) => d === 'false'))
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))
      assert.equal(page.undo.disabled, false)

      // Different move in another column
      await click(1, 5)
      page = await read()
      assert.equal(at(page, 5, 5), 'r')
      assert.equal(page.pieces, beforeWin.pieces + 1)
      assert.equal(page.status, 'Blau ist am Zug')
    })

    test('Step 5 – undo after a win by blue (diagonal ↘): «Blau ist am Zug», playable afterwards', async () => {
      await reset()
      await playColumns(DIAG_DOWN_RIGHT_BLUE.slice(0, -1))
      const beforeWin = await read()
      await playColumns(DIAG_DOWN_RIGHT_BLUE.slice(-1))
      let page = await read()
      assert.equal(page.status, 'Blau gewinnt')
      assert.equal(page.undo.disabled, false)

      await undo()
      page = await read()
      assert.deepEqual(page.values, beforeWin.values)
      assert.equal(page.status, 'Blau ist am Zug')
      assert.equal(page.boardFinished, false)
      assert.ok(page.fieldDisabled.every((d) => d === 'false'))
      assert.equal(page.undo.disabled, false)

      const piecesBefore = page.pieces
      await click(4, 3)
      page = await read()
      assert.equal(page.pieces, piecesBefore + 1)
      assert.equal(page.status !== 'Blau gewinnt', true)
    })

    test('Step 5 – undo after a diagonal win ↗ by red, then the same move wins again', async () => {
      await reset()
      await playColumns(DIAG_UP_RIGHT_RED)
      let page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      await undo()
      page = await read()
      assert.equal(page.status, 'Rot ist am Zug')
      assert.equal(page.boardFinished, false)
      await click(5, 3)
      page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      assert.equal(page.undo.disabled, false)
    })

    test('Step 5 – multiple undo after a win down to the empty board', async () => {
      await reset()
      await playColumns(BLUE_VERTICAL)
      let page = await read()
      assert.equal(page.status, 'Blau gewinnt')
      for (let i = 0; i < BLUE_VERTICAL.length; i++) await undo()
      page = await read()
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.status, 'Rot ist am Zug')
      assert.equal(page.boardFinished, false)
      assert.equal(page.undo.disabled, true)
    })

    test('Step 5 – undo after a 42-move draw: 41 pieces, «Blau ist am Zug», board unlocked', async () => {
      await reset()
      for (let i = 0; i < DRAW_SEQUENCE.length; i++) await click((i * 5 + 2) % 6, DRAW_SEQUENCE[i])
      let page = await read()
      assert.equal(page.status, 'Unentschieden')
      assert.equal(page.pieces, 42)
      assert.equal(page.boardFinished, true)
      assert.equal(page.undo.disabled, false, 'undo after a draw must be enabled')

      // A click after a draw doesn't extend the history
      await click(0, 0)

      await undo()
      page = await read()
      assert.equal(page.pieces, 41)
      assert.equal(page.red, 21)
      assert.equal(page.blue, 20)
      assert.equal(page.status, 'Blau ist am Zug')
      assert.equal(page.boardFinished, false)
      assert.ok(page.fieldDisabled.every((d) => d === 'false'))
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))
      assert.equal(page.undo.disabled, false)
      const state = expectedGame(DRAW_SEQUENCE.slice(0, 41).map((col) => ({ col })))
      assertMatchesLogic(page, state, 'after undo from the draw')
      // Only the last column still has a free cell, at the top
      const lastColumn = DRAW_SEQUENCE[41]
      assert.equal(at(page, 0, lastColumn), '')

      // Then a move is possible again: the same move restores the draw
      await click(0, lastColumn)
      page = await read()
      assert.equal(page.pieces, 42)
      assert.equal(page.status, 'Unentschieden')
      assert.equal(page.boardFinished, true)

      // And back again
      await undo()
      page = await read()
      assert.equal(page.pieces, 41)
      assert.equal(page.status, 'Blau ist am Zug')
    })

    test('Step 5 – undo after «Neues Spiel» is disabled (history cleared)', async () => {
      for (const setup of [[2, 3, 2, 4], BLUE_VERTICAL, DRAW_SEQUENCE]) {
        await reset()
        await playColumns(setup)
        let page = await read()
        assert.equal(page.undo.disabled, false)
        await reset()
        page = await read()
        assert.deepEqual(page.values, Array(42).fill(''))
        assert.equal(page.status, 'Rot ist am Zug')
        assert.equal(page.undo.disabled, true, 'undo after «Neues Spiel» must be disabled')
        await undo()
        page = await read()
        assert.deepEqual(page.values, Array(42).fill(''))
        assert.equal(page.undo.disabled, true)

        // New game: undo only affects moves after «Neues Spiel»
        await click(2, 1)
        await click(3, 2)
        await undo()
        page = await read()
        assert.equal(page.pieces, 1)
        assert.equal(at(page, 5, 1), 'r')
        await undo()
        page = await read()
        assert.deepEqual(page.values, Array(42).fill(''))
        assert.equal(page.undo.disabled, true)
      }
    })

    test('Step 5 – branching: undo, new move, then undo restores the state before the new move', async () => {
      await reset()
      await playColumns([0, 1, 2])
      const afterThree = await read()
      await click(1, 3)
      await undo()
      let page = await read()
      assert.deepEqual(page.values, afterThree.values)
      await click(4, 6) // different move
      page = await read()
      assert.equal(at(page, 5, 6), 'b')
      assert.equal(at(page, 5, 3), '')
      await undo()
      page = await read()
      assert.deepEqual(page.values, afterThree.values)
      assert.equal(page.status, 'Blau ist am Zug')
      await undo()
      await undo()
      await undo()
      page = await read()
      assert.deepEqual(page.values, Array(42).fill(''))
      assert.equal(page.undo.disabled, true)
    })

    // ----- Step 5: keyboard controls -----

    test('Step 5 – tabindex: 0 on all cells at start, -1 after game over, 0 again after undo', async () => {
      await reset()
      let page = await read()
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))
      await playColumns(DRAW_SEQUENCE)
      page = await read()
      assert.equal(page.status, 'Unentschieden')
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('-1'))
      await undo()
      page = await read()
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))
    })

    test('Step 5 – Tab key focuses the cells one after another', async () => {
      await reset()
      await browser.evaluate('document.activeElement && document.activeElement.blur(); document.body.focus(); true')
      await browser.pressKey('Tab')
      let page = await read()
      assert.deepEqual(page.active, { kind: 'field', index: 0, focusVisible: true }, 'first Tab')
      await browser.pressKey('Tab')
      page = await read()
      assert.equal(page.active.kind, 'field')
      assert.equal(page.active.index, 1, 'second Tab')
    })

    test('Step 5 – focus + Enter and Space place a piece in the right column', async () => {
      await reset()
      // Enter on row 2 (index 1), column 4 → red at the bottom of column 4
      assert.equal(await browser.evaluate(focusField(1, 4)), true)
      await browser.pressKey('Enter')
      let page = await read()
      assert.equal(at(page, 5, 4), 'r')
      assert.equal(page.pieces, 1)
      assert.equal(page.status, 'Blau ist am Zug')
      assert.equal(page.undo.disabled, false)

      // Space on row 5 (index 4), column 4 → blue on top, page doesn't scroll
      assert.equal(await browser.evaluate(focusField(4, 4)), true)
      await browser.pressKey(' ')
      page = await read()
      assert.equal(at(page, 4, 4), 'b')
      assert.equal(page.pieces, 2)
      assert.equal(page.status, 'Rot ist am Zug')
      assert.equal(await browser.evaluate('window.scrollY'), 0)

      // Space on row 3, column 0 and Enter on row 6, column 6
      await browser.evaluate(focusField(2, 0))
      await browser.pressKey(' ')
      await browser.evaluate(focusField(5, 6))
      await browser.pressKey('Enter')
      page = await read()
      assert.equal(at(page, 5, 0), 'r')
      assert.equal(at(page, 5, 6), 'b')
      assert.equal(page.pieces, 4)

      // Undo takes back the piece placed via keyboard
      await undo()
      page = await read()
      assert.equal(at(page, 5, 6), '')
      assert.equal(page.pieces, 3)
    })

    test('Step 5 – after game over the keyboard is blocked just like clicks', async () => {
      await reset()
      await playColumns([0, 1, 0, 1, 0, 1, 0])
      let page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      const before = page.values

      // Cells can't be focused
      // tabindex=-1: not reachable via Tab (focus() from a script would still work)
      assert.deepEqual((await read()).fieldTabIndexes, Array(42).fill('-1'))
      // Enter/Space directly on cells (synthetic, in case a handler is still attached)
      await browser.evaluate(`(() => {
        for (const f of document.querySelectorAll('.board .field')) {
          f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
          f.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
        }
        return true
      })()`)
      await browser.pressKey('Enter')
      await browser.pressKey(' ')
      page = await read()
      assert.deepEqual(page.values, before)
      assert.equal(page.status, 'Rot gewinnt')

      // After undo the keyboard works again
      await undo()
      assert.equal(await browser.evaluate(focusField(0, 5)), true)
      await browser.pressKey('Enter')
      page = await read()
      assert.equal(at(page, 5, 5), 'r')
      assert.equal(page.status, 'Blau ist am Zug')
    })

    test('Step 5 – undo button can also be used via keyboard (focus + Enter)', async () => {
      await reset()
      await playColumns([3, 3])
      await browser.evaluate("document.querySelector('button.undo').focus(); true")
      let page = await read()
      assert.equal(page.active.kind, 'undo')
      await browser.pressKey('Enter')
      page = await read()
      assert.equal(page.pieces, 1)
      assert.equal(page.status, 'Blau ist am Zug')
    })

    // ----- Step 5: layout -----

    test('Step 5 – layout with undo button: visible, no overflow, clickable (enabled and disabled)', async () => {
      await reset()
      let page = await read()
      assert.equal(page.innerWidth, viewport.width)
      assert.ok(page.undo.visible, 'undo button not visible')
      assert.ok(page.undo.hit, 'undo button (disabled) not at its position')
      assert.ok(page.undo.rect.left >= 0 && page.undo.rect.right <= page.clientWidth + 0.5, 'undo button sticks out to the side')
      assert.ok(page.newGameRect.left >= page.undo.rect.right, 'undo is not left of «Neues Spiel» or overlaps it')
      const disabledColor = page.undo.color

      await playColumns([3, 4, 3])
      page = await read()
      assert.equal(page.undo.disabled, false)
      assert.ok(page.undo.visible, 'enabled undo button not visible')
      assert.ok(page.undo.hit, 'enabled undo button not clickable')
      assert.notEqual(page.undo.color, disabledColor, 'enabled and disabled undo button look the same')
      assert.ok(page.scrollWidth <= page.clientWidth, 'horizontal overflow: ' + page.scrollWidth + ' > ' + page.clientWidth)
      assert.ok(page.bodyScrollWidth <= page.clientWidth)
      assert.deepEqual(page.visible, { title: true, status: true, board: true, newGame: true })
      assert.equal(page.hitFields, 42)
      assert.equal(page.buttonHit, true)

      // Real mouse click by coordinates on the undo button
      const cx = (page.undo.rect.left + page.undo.rect.right) / 2
      const cy = (page.undo.rect.top + page.undo.rect.bottom) / 2
      await browser.evaluate(`(() => {
        const el = document.elementFromPoint(${cx}, ${cy})
        el.click()
        return true
      })()`)
      await sleep(40)
      page = await read()
      assert.equal(page.pieces, 2)
    })

    // =====================================================================
    // Step 6: persistence in LocalStorage
    // =====================================================================

    // Clears LocalStorage and reloads the page: clean initial state
    const freshStart = async () => {
      await browser.evaluate("localStorage.removeItem('c4game'); true")
      await reload()
      await sleep(100)
    }
    const reloadAndWait = async () => {
      await reload()
      await sleep(100)
    }
    const setStored = (raw) => browser.evaluate('localStorage.setItem(' + JSON.stringify('c4game') + ', ' + JSON.stringify(raw) + '); true')
    const assertLocked = (page, message) => {
      assert.equal(page.boardFinished, true, message + ': board finished')
      assert.ok(page.fieldDisabled.every((d) => d === 'true'), message + ': aria-disabled')
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('-1'), message + ': tabindex')
    }
    const assertUnlocked = (page, message) => {
      assert.equal(page.boardFinished, false, message + ': board not finished')
      assert.ok(page.fieldDisabled.every((d) => d === 'false'), message + ': aria-disabled false')
      assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'), message + ': tabindex 0')
    }
    const assertEmptyStart = (page, message) => {
      assert.deepEqual(page.values, Array(42).fill(''), message + ': board empty')
      assert.equal(page.status, 'Rot ist am Zug', message + ': Status')
      assert.equal(page.undo.disabled, true, message + ': Undo disabled')
      assertUnlocked(page, message)
    }

    test('Step 6 – reload in the middle of a game: board, status and undo history are kept', async () => {
      await freshStart()
      const moves = [3, 2, 3, 4, 0, 6, 6]
      const boards = [(await read()).values]
      for (let i = 0; i < moves.length; i++) {
        await click((i * 2 + 1) % 6, moves[i])
        boards.push((await read()).values)
      }
      const before = await read()
      const state = expectedGame(moves.map((col) => ({ col })))
      assertMatchesLogic(before, state, 'before reload')
      assert.equal(before.status, 'Blau ist am Zug')
      assert.equal(before.undo.disabled, false)
      assert.ok(before.stored && before.stored.stateSeq.length === moves.length, 'state not saved')
      assert.deepEqual(before.stored.state.board.flat(), before.values, 'saved board = displayed board')

      await reloadAndWait()
      const after = await read()
      assertMatchesLogic(after, state, 'after reload')
      assert.deepEqual(after.values, before.values)
      assert.equal(after.status, 'Blau ist am Zug')
      assert.equal(after.undo.disabled, false)
      assertUnlocked(after, 'after reload')
      assert.deepEqual(after.stored, before.stored, 'saved state unchanged after reload')

      // Second reload changes nothing
      await reloadAndWait()
      assert.deepEqual((await read()).values, before.values)

      // Can keep playing after reload
      await click(2, 5)
      let page = await read()
      assert.equal(page.pieces, moves.length + 1)
      assert.equal(at(page, 5, 5), 'b')
      assert.equal(page.status, 'Rot ist am Zug')
      await undo()

      // Multiple undo until empty, the previous board each time
      for (let i = moves.length; i > 0; i--) {
        await undo()
        page = await read()
        assert.deepEqual(page.values, boards[i - 1], 'undo after reload to ' + (i - 1) + ' pieces')
        assert.equal(page.status, (i - 1) % 2 === 0 ? 'Rot ist am Zug' : 'Blau ist am Zug')
      }
      page = await read()
      assertEmptyStart(page, 'after undo down to empty')

      // Reload again: board stays empty, undo stays disabled
      await reloadAndWait()
      page = await read()
      assertEmptyStart(page, 'reload after undo down to empty')
      await undo()
      assertEmptyStart(await read(), 'undo on empty history after reload')
    })

    test('Step 6 – status is kept after reload (odd and even number of moves)', async () => {
      await freshStart()
      await playColumns([1, 5, 1])
      await reloadAndWait()
      const page = await read()
      assert.equal(page.status, 'Blau ist am Zug')
      await click(3, 3)
      await reloadAndWait()
      const page2 = await read()
      assert.equal(page2.status, 'Rot ist am Zug')
      assertMatchesLogic(page2, expectedGame([1, 5, 1, 3].map((col) => ({ col }))), 'after 4 moves + reload')
    })

    for (const win of [
      { name: 'diagonal ↗ by red', moves: DIAG_UP_RIGHT_RED, status: 'Rot gewinnt', turn: 'Rot ist am Zug', alt: 5 },
      { name: 'horizontal by blue', moves: BLUE_HORIZONTAL, status: 'Blau gewinnt', turn: 'Blau ist am Zug', alt: 6 },
    ]) {
      test('Step 6 – reload after a win (' + win.name + '): locked, undo after reload unlocks the game', async () => {
        await freshStart()
        await playColumns(win.moves)
        const won = await read()
        assert.equal(won.status, win.status)

        await reloadAndWait()
        let page = await read()
        assertMatchesLogic(page, expectedGame(win.moves.map((col) => ({ col }))), 'win after reload')
        assert.equal(page.status, win.status)
        assertLocked(page, 'win after reload')
        assert.equal(page.undo.disabled, false, 'undo after reload of a win must be enabled')

        // Clicks locked
        for (const col of [0, 1, 2, 3, 4, 5, 6]) await click(col % 6, col)
        const locked = await read()
        assert.deepEqual(locked.values, won.values)
        assert.equal(locked.status, win.status)

        // Undo after reload
        await undo()
        page = await read()
        const beforeWin = expectedGame(win.moves.slice(0, -1).map((col) => ({ col })))
        assertMatchesLogic(page, beforeWin, 'undo after reload from the win')
        assert.equal(page.status, win.turn)
        assertUnlocked(page, 'after undo from the win')

        // Can keep playing: different move
        await click(1, win.alt)
        page = await read()
        assert.equal(page.pieces, beforeWin.board.flat().filter(Boolean).length + 1)
        const continued = page

        // Another reload keeps this state
        await reloadAndWait()
        page = await read()
        assert.deepEqual(page.values, continued.values)
        assert.equal(page.status, continued.status)
        assert.equal(page.undo.disabled, false)
        assertUnlocked(page, 'reload after playing on')
      })
    }

    test('Step 6 – reload after a 42-move draw: «Unentschieden», 42 pieces, locked; undo after reload', async () => {
      await freshStart()
      for (let i = 0; i < DRAW_SEQUENCE.length; i++) await click((i * 5 + 2) % 6, DRAW_SEQUENCE[i])
      const draw = await read()
      assert.equal(draw.status, 'Unentschieden')

      await reloadAndWait()
      let page = await read()
      assertMatchesLogic(page, expectedGame(DRAW_SEQUENCE.map((col) => ({ col }))), 'draw after reload')
      assert.equal(page.status, 'Unentschieden')
      assert.equal(page.pieces, 42)
      assert.deepEqual(page.values, draw.values)
      assertLocked(page, 'draw after reload')
      assert.equal(page.undo.disabled, false)
      for (let col = 0; col < 7; col++) await click(0, col)
      assert.deepEqual((await read()).values, draw.values, 'clicks locked after draw + reload')

      await undo()
      page = await read()
      assert.equal(page.pieces, 41)
      assert.equal(page.red, 21)
      assert.equal(page.blue, 20)
      assert.equal(page.status, 'Blau ist am Zug')
      assertUnlocked(page, 'after undo from the draw')
      assertMatchesLogic(page, expectedGame(DRAW_SEQUENCE.slice(0, 41).map((col) => ({ col }))), 'undo from the draw')

      // Can keep playing: the same move restores the draw
      await click(0, DRAW_SEQUENCE[41])
      page = await read()
      assert.equal(page.pieces, 42)
      assert.equal(page.status, 'Unentschieden')

      // Reload keeps the restored draw; undo afterwards also survives a reload
      await reloadAndWait()
      page = await read()
      assert.equal(page.status, 'Unentschieden')
      await undo()
      await reloadAndWait()
      page = await read()
      assert.equal(page.pieces, 41)
      assert.equal(page.status, 'Blau ist am Zug')
      assertUnlocked(page, 'reload after undo from the draw')
    })

    test('Step 6 – «Neues Spiel» + reload: board stays empty, «Rot ist am Zug», undo disabled', async () => {
      for (const setup of [[2, 3, 2, 4], DIAG_UP_RIGHT_RED, DRAW_SEQUENCE]) {
        await freshStart()
        await playColumns(setup)
        await reset()
        let page = await read()
        assertEmptyStart(page, 'after «Neues Spiel»')
        assert.deepEqual(page.stored.stateSeq, [], 'history saved empty after «Neues Spiel»')

        await reloadAndWait()
        page = await read()
        assertEmptyStart(page, 'reload after «Neues Spiel»')
        await undo()
        assertEmptyStart(await read(), 'undo after «Neues Spiel» + reload')

        // Then playable as usual, red starts, and this is saved again
        await click(2, 4)
        await reloadAndWait()
        page = await read()
        assert.equal(at(page, 5, 4), 'r')
        assert.equal(page.pieces, 1)
        assert.equal(page.undo.disabled, false)
      }
    })

    test('Step 6 – corrupted data under c4game + reload: fallback to empty board, playable right away', async () => {
      const errorsBefore = browser.consoleErrors.length
      const cases = []

      // (a) broken JSON and other unusable content
      for (const raw of ['{kaputt', '', 'null', '{}', '[]', '"text"', '42']) {
        cases.push({ name: 'broken/raw ' + JSON.stringify(raw), raw })
      }

      await freshStart()
      await playColumns([3, 2, 3])
      const good = JSON.parse(await browser.evaluate("localStorage.getItem('c4game')"))
      assert.equal(good.stateSeq.length, 3)

      // (b) manipulated board / inconsistent status
      const cellX = structuredClone(good)
      cellX.state.board[5][3] = 'x'
      cases.push({ name: 'manipulated board (cell x)', raw: JSON.stringify(cellX) })
      const cellUnderscore = structuredClone(good)
      cellUnderscore.state.board[0][0] = '_'
      cases.push({ name: 'manipulated board (cell _)', raw: JSON.stringify(cellUnderscore) })
      const dims = structuredClone(good)
      dims.state.board = dims.state.board.slice(0, 5)
      cases.push({ name: 'manipulated board (5 rows)', raw: JSON.stringify(dims) })
      const running = structuredClone(good)
      running.state.status = 'won'
      running.state.winner = 'r'
      cases.push({ name: 'status won, board without a win', raw: JSON.stringify(running) })
      const drawClaim = structuredClone(good)
      drawClaim.state.status = 'draw'
      cases.push({ name: 'status draw, board not full', raw: JSON.stringify(drawClaim) })
      const badNext = structuredClone(good)
      badNext.state.next = 'g'
      cases.push({ name: 'next g', raw: JSON.stringify(badNext) })

      // Win state with wrong winner
      await freshStart()
      await playColumns(DIAG_UP_RIGHT_RED)
      const wonGood = JSON.parse(await browser.evaluate("localStorage.getItem('c4game')"))
      assert.equal(wonGood.state.status, 'won')
      const wrongWinner = structuredClone(wonGood)
      wrongWinner.state.winner = 'b'
      cases.push({ name: 'win with wrong winner', raw: JSON.stringify(wrongWinner) })
      const wonPlaying = structuredClone(wonGood)
      wonPlaying.state.status = 'playing'
      wonPlaying.state.winner = null
      cases.push({ name: 'playing although there is a win on the board', raw: JSON.stringify(wonPlaying) })

      // (c) invalid stateSeq entry
      const seqMiddle = structuredClone(good)
      seqMiddle.stateSeq[1] = { ...seqMiddle.stateSeq[1], next: 'green' }
      cases.push({ name: 'invalid stateSeq entry (middle)', raw: JSON.stringify(seqMiddle) })
      const seqNull = structuredClone(good)
      seqNull.stateSeq[0] = null
      cases.push({ name: 'stateSeq entry null', raw: JSON.stringify(seqNull) })
      const seqBoard = structuredClone(good)
      seqBoard.stateSeq[2].board[5][3] = 'q'
      cases.push({ name: 'stateSeq entry with invalid cell', raw: JSON.stringify(seqBoard) })
      const seqNotArray = structuredClone(good)
      seqNotArray.stateSeq = 'abc'
      cases.push({ name: 'stateSeq not an array', raw: JSON.stringify(seqNotArray) })
      const noSeq = structuredClone(good)
      delete noSeq.stateSeq
      cases.push({ name: 'stateSeq missing', raw: JSON.stringify(noSeq) })

      for (const c of cases) {
        // A running game before, so a missing fallback would show up
        await freshStart()
        await playColumns([0, 1])
        await setStored(c.raw)
        await reloadAndWait()
        const page = await read()
        assert.equal(page.fields, 42, c.name + ': board rendered')
        assertEmptyStart(page, c.name)
        // Playable right away, red starts, and the new state is saved
        await click(3, 2)
        const played = await read()
        assert.equal(at(played, 5, 2), 'r', c.name + ': playable afterwards')
        assert.equal(played.status, 'Blau ist am Zug', c.name)
        assert.equal(played.undo.disabled, false, c.name)
        await reloadAndWait()
        const again = await read()
        assert.equal(at(again, 5, 2), 'r', c.name + ': new state saved')
        assert.equal(again.pieces, 1, c.name)
      }
      await sleep(200)
      assert.deepEqual(browser.consoleErrors.slice(errorsBefore), [], 'console errors with corrupted data')
    })

    test('Step 6 – the buttons «Undo», «Neues Spiel», «Speichern» and «Laden»', async () => {
      await freshStart()
      let page = await read()
      assert.deepEqual(page.buttons, ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden', ''])
      await playColumns([3, 3])
      await reloadAndWait()
      page = await read()
      assert.deepEqual(page.buttons, ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden', ''])
      const inputs = await browser.evaluate("document.querySelectorAll('input, select, textarea').length")
      assert.equal(inputs, 0)
    })

    test('Step 6 – layout after reload with pieces: no overflow, everything visible', async () => {
      await freshStart()
      await playColumns([3, 2, 3, 4, 0])
      await reloadAndWait()
      const page = await read()
      assert.equal(page.innerWidth, viewport.width)
      assert.ok(page.scrollWidth <= page.clientWidth, 'horizontal overflow')
      assert.ok(page.bodyScrollWidth <= page.clientWidth)
      assert.deepEqual(page.visible, { title: true, status: true, board: true, newGame: true })
      assert.equal(page.hitFields, 42)
      assert.equal(page.undo.visible, true)
      assert.equal(page.undo.hit, true)
    })

    // ----- Step 7: design (hover, status, focus, animation, layout) -----

    // Reads hover classes, status styles, focus ring, animation, layout and button styles
    const READ_DESIGN = `(() => {
  const fields = [...document.querySelectorAll('.board .field')]
  const board = document.querySelector('.board')
  const status = document.querySelector('.status')
  const undo = document.querySelector('button.undo')
  const newGame = document.querySelector('button.new-game')
  const before = status ? getComputedStyle(status, '::before') : null
  const hoverCols = [...new Set(fields.map((f, i) => (f.classList.contains('col-hover') ? i % 7 : -1)).filter((c) => c >= 0))]
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } }
  const style = (el) => {
    const s = getComputedStyle(el)
    return { color: s.color, background: s.backgroundColor, border: s.borderTopColor, borderWidth: s.borderTopWidth, cursor: s.cursor, opacity: s.opacity }
  }
  const active = document.activeElement
  const activeStyle = active && active !== document.body ? getComputedStyle(active) : null
  const pieces = [...document.querySelectorAll('.board .field .piece')].map((p) => {
    const s = getComputedStyle(p)
    return { animationName: s.animationName, animationDuration: s.animationDuration }
  })
  const de = document.documentElement
  return {
    hoverCount: fields.filter((f) => f.classList.contains('col-hover')).length,
    hoverCols,
    hoverIndexes: fields.map((f, i) => (f.classList.contains('col-hover') ? i : -1)).filter((i) => i >= 0),
    boardFinished: board ? board.classList.contains('finished') : null,
    boardRect: board ? rect(board) : null,
    fieldCenters: fields.map((f) => { const r = f.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }),
    status: status ? status.textContent.trim() : null,
    statusClass: status ? status.className : null,
    statusRect: status ? rect(status) : null,
    statusStyle: status ? { background: getComputedStyle(status).backgroundColor, border: getComputedStyle(status).borderTopColor, borderWidth: getComputedStyle(status).borderTopWidth, radius: getComputedStyle(status).borderTopLeftRadius } : null,
    dot: before ? { content: before.content, background: before.backgroundColor, shadow: before.boxShadow, width: before.width, height: before.height, radius: before.borderRadius } : null,
    redPiece: (() => { const p = document.querySelector('.piece.red'); return p ? getComputedStyle(p).backgroundColor : null })(),
    bluePiece: (() => { const p = document.querySelector('.piece.blue'); return p ? getComputedStyle(p).backgroundColor : null })(),
    active: {
      tag: active ? active.tagName : null,
      cls: active ? active.className : null,
      index: fields.indexOf(active),
      focusVisible: active ? active.matches(':focus-visible') : false,
      outlineStyle: activeStyle ? activeStyle.outlineStyle : null,
      outlineWidth: activeStyle ? activeStyle.outlineWidth : null,
      outlineColor: activeStyle ? activeStyle.outlineColor : null,
    },
    pieces,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    fieldTransition: fields[0] ? getComputedStyle(fields[0]).transitionDuration : null,
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    scrollHeight: de.scrollHeight,
    clientHeight: de.clientHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    rects: {
      title: rect(document.querySelector('h1')),
      status: status ? rect(status) : null,
      board: board ? rect(board) : null,
      undo: undo ? rect(undo) : null,
      newGame: newGame ? rect(newGame) : null,
    },
    undo: undo ? { disabled: undo.disabled, ...style(undo) } : null,
    newGame: newGame ? { disabled: newGame.disabled, ...style(newGame) } : null,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  }
})()`

    const design = () => browser.evaluate(READ_DESIGN)
    // Moves the real mouse to the center of the cell (row, column col)
    const hoverField = async (row, col) => {
      const d = await design()
      const c = d.fieldCenters[row * 7 + col]
      await browser.mouseMove(c.x, c.y)
    }
    // Moves the mouse out of the board (left of the board, inside the viewport)
    const leaveBoard = async () => {
      const d = await design()
      const x = Math.max(1, d.boardRect.left / 2)
      await browser.mouseMove(x, d.boardRect.top + 5)
      // If there's no room on the left: above the board
      if ((await design()).hoverCount > 0 && d.boardRect.left < 4) await browser.mouseMove(d.boardRect.left + 5, Math.max(1, d.boardRect.top / 2))
    }
    const moveMouseAway = () => browser.mouseMove(1, 1)
    const freshDesign = async () => {
      await moveMouseAway()
      await freshStart()
    }
    const assertHoverColumn = (d, col, message) => {
      assert.equal(d.hoverCount, 6, message + ': expected 6 highlighted cells, found ' + d.hoverCount)
      assert.deepEqual(d.hoverCols, [col], message + ': highlighted columns ' + JSON.stringify(d.hoverCols))
      assert.deepEqual(d.hoverIndexes, [0, 1, 2, 3, 4, 5].map((row) => row * 7 + col), message + ': highlighted cells')
    }
    const assertNoHover = (d, message) => {
      assert.equal(d.hoverCount, 0, message + ': ' + d.hoverCount + ' cells with .col-hover')
    }
    const parseRgb = (c) => (c.match(/[\d.]+/g) || []).map(Number)
    const luminance = (c) => {
      const [r, g, b] = parseRgb(c).slice(0, 3).map((v) => {
        v /= 255
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a, b) => {
      const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (l1 + 0.05) / (l2 + 0.05)
    }
    const isTransparent = (c) => {
      const p = parseRgb(c)
      return c === 'transparent' || (p.length === 4 && p[3] === 0)
    }
    const RED = 'rgb(210, 75, 70)' // --red: #d24b46
    const BLUE = 'rgb(53, 104, 173)' // --blue: #3568ad
    const assertInsideViewport = (d, message) => {
      for (const [name, r] of Object.entries(d.rects)) {
        assert.ok(r, message + ': ' + name + ' missing')
        assert.ok(r.left >= -0.5 && r.right <= d.innerWidth + 0.5, message + ': ' + name + ' cut off horizontally ' + JSON.stringify(r))
        assert.ok(r.top >= -0.5 && r.bottom <= d.innerHeight + 0.5, message + ': ' + name + ' cut off vertically ' + JSON.stringify(r))
      }
      assert.ok(d.scrollWidth <= d.clientWidth, message + ': horizontal overflow ' + d.scrollWidth + ' > ' + d.clientWidth)
      assert.ok(d.scrollHeight <= d.clientHeight, message + ': vertical overflow ' + d.scrollHeight + ' > ' + d.clientHeight)
    }

    test('Step 7 – column hover: mouse over a cell highlights exactly the 6 cells of this column', async () => {
      await freshDesign()
      assertNoHover(await design(), 'without mouse on the board')
      for (const [row, col] of [[0, 3], [5, 0], [2, 6], [4, 1]]) {
        await hoverField(row, col)
        assertHoverColumn(await design(), col, 'hover row ' + row + ', column ' + col)
      }
      // Hovering another row in the same column stays on the same column
      await hoverField(1, 1)
      assertHoverColumn(await design(), 1, 'hover other row, same column')
    })

    test('Step 7 – column hover: moving to another column moves the highlight', async () => {
      await freshDesign()
      await playColumns([3, 2])
      await hoverField(3, 2)
      assertHoverColumn(await design(), 2, 'start column 2')
      await hoverField(0, 5)
      assertHoverColumn(await design(), 5, 'switch to column 5')
      await hoverField(5, 4)
      assertHoverColumn(await design(), 4, 'switch to column 4')
      // The column is also highlighted over an occupied cell
      await hoverField(5, 3)
      assertHoverColumn(await design(), 3, 'hover over occupied cell column 3')
      const page = await read()
      assert.equal(page.pieces, 2, 'hover must not place a piece')
    })

    test('Step 7 – column hover: mouse leaves the board, no highlight anymore', async () => {
      await freshDesign()
      await hoverField(2, 4)
      assertHoverColumn(await design(), 4, 'before leaving')
      await leaveBoard()
      assertNoHover(await design(), 'after leaving the board')
      // Moving in again: hover works again
      await hoverField(1, 0)
      assertHoverColumn(await design(), 0, 'on the board again')
      await moveMouseAway()
      assertNoHover(await design(), 'mouse in the corner (1,1)')
    })

    test('Step 7 – column hover after a win: no highlight, even if the mouse was already on the board and is moved', async () => {
      await freshDesign()
      await playColumns([0, 1, 0, 1, 0, 1])
      // Mouse is on the board before the winning move
      await hoverField(2, 3)
      assertHoverColumn(await design(), 3, 'before the winning move')
      await click(0, 0)
      let page = await read()
      assert.equal(page.status, 'Rot gewinnt')
      let d = await design()
      assert.equal(d.boardFinished, true)
      assertNoHover(d, 'right after the win, mouse still on the board')
      for (const [row, col] of [[0, 3], [4, 5], [5, 0]]) {
        await hoverField(row, col)
        assertNoHover(await design(), 'after the win, mouse over row ' + row + ', column ' + col)
      }
    })

    test('Step 7 – column hover after a draw: no highlight, also when moving the mouse over the board', async () => {
      await freshDesign()
      await playColumns(DRAW_SEQUENCE.slice(0, -1))
      await hoverField(3, 6)
      assertHoverColumn(await design(), 6, 'before the last move')
      await click(0, DRAW_SEQUENCE[DRAW_SEQUENCE.length - 1])
      const page = await read()
      assert.equal(page.status, 'Unentschieden')
      assertNoHover(await design(), 'right after the draw, mouse still on the board')
      for (const [row, col] of [[0, 0], [2, 2], [5, 6]]) {
        await hoverField(row, col)
        assertNoHover(await design(), 'after the draw, mouse over row ' + row + ', column ' + col)
      }
    })

    test('Step 7 – column hover after undo from a win: highlight works again right away', async () => {
      await freshDesign()
      await playColumns([0, 1, 0, 1, 0, 1])
      await hoverField(2, 4)
      await click(0, 0)
      assert.equal((await read()).status, 'Rot gewinnt')
      assertNoHover(await design(), 'after the win')
      // Undo via button click, mouse stays on the board afterwards (column 4)
      await undo()
      let page = await read()
      assert.equal(page.status, 'Rot ist am Zug')
      await hoverField(1, 4)
      assertHoverColumn(await design(), 4, 'after undo from the win')
      await hoverField(4, 6)
      assertHoverColumn(await design(), 6, 'after undo from the win, other column')
      await leaveBoard()
      assertNoHover(await design(), 'after undo and leaving')
    })

    test('Step 7 – column hover after undo from a draw and after reload in the middle of a game', async () => {
      await freshDesign()
      await playColumns(DRAW_SEQUENCE)
      assert.equal((await read()).status, 'Unentschieden')
      await undo()
      assert.equal((await read()).status !== 'Unentschieden', true)
      await hoverField(0, 2)
      assertHoverColumn(await design(), 2, 'after undo from the draw')

      await freshDesign()
      await playColumns([3, 2, 3])
      await reloadAndWait()
      await moveMouseAway()
      assert.equal((await read()).pieces, 3)
      await hoverField(2, 5)
      assertHoverColumn(await design(), 5, 'after reload')
      await leaveBoard()
      assertNoHover(await design(), 'after reload and leaving')
    })

    test('Step 7 – status: at start class r with red dot, after 1 move class b with blue dot', async () => {
      await freshDesign()
      let d = await design()
      assert.equal(d.status, 'Rot ist am Zug')
      assert.ok(d.statusClass.split(' ').includes('playing') && d.statusClass.split(' ').includes('r'), 'classes: ' + d.statusClass)
      assert.notEqual(d.dot.content, 'none', '::before missing')
      assert.equal(d.dot.background, RED, 'colored dot at start')
      assert.equal(d.dot.radius, '50%')
      assert.ok(parseFloat(d.dot.width) > 0 && d.dot.width === d.dot.height, 'colored dot not round/visible')
      // No pill during the game
      assert.ok(isTransparent(d.statusStyle.background), 'status during the game has background: ' + d.statusStyle.background)

      await click(5, 3)
      d = await design()
      assert.equal(d.status, 'Blau ist am Zug')
      assert.ok(d.statusClass.split(' ').includes('b'), 'classes: ' + d.statusClass)
      assert.equal(d.dot.background, BLUE, 'colored dot after 1 move')

      await click(5, 4)
      d = await design()
      assert.equal(d.dot.background, RED, 'colored dot after 2 moves')
    })

    test('Step 7 – status on a win (red and blue): white pill, dot in the winner\'s color', async () => {
      await freshDesign()
      await playColumns([0, 1, 0, 1, 0, 1, 0])
      let d = await design()
      assert.equal(d.status, 'Rot gewinnt')
      let cls = d.statusClass.split(' ')
      assert.ok(cls.includes('won') && cls.includes('r'), 'classes: ' + d.statusClass)
      assert.equal(d.statusStyle.background, 'rgb(255, 255, 255)', 'pill on red win not white')
      assert.ok(!isTransparent(d.statusStyle.border), 'pill on red win without border')
      assert.equal(d.dot.background, RED, 'colored dot on red win')
      assert.equal(d.dot.background, d.redPiece, 'colored dot ≠ red piece')

      await freshDesign()
      await playColumns(BLUE_HORIZONTAL)
      d = await design()
      assert.equal(d.status, 'Blau gewinnt')
      cls = d.statusClass.split(' ')
      assert.ok(cls.includes('won') && cls.includes('b'), 'classes: ' + d.statusClass)
      assert.equal(d.statusStyle.background, 'rgb(255, 255, 255)', 'pill on blue win not white')
      assert.ok(!isTransparent(d.statusStyle.border), 'pill on blue win without border')
      assert.equal(d.dot.background, BLUE, 'colored dot on blue win')
      assert.equal(d.dot.background, d.bluePiece, 'colored dot ≠ blue piece')

      // Undo from a win: turn display again, no pill
      await undo()
      d = await design()
      assert.ok(d.statusClass.split(' ').includes('playing'), 'classes after undo: ' + d.statusClass)
      assert.ok(isTransparent(d.statusStyle.background), 'pill still there after undo')
    })

    test('Step 7 – status on a draw: white pill, no red or blue dot', async () => {
      await freshDesign()
      await playColumns(DRAW_SEQUENCE)
      const d = await design()
      assert.equal(d.status, 'Unentschieden')
      assert.ok(d.statusClass.split(' ').includes('draw'), 'classes: ' + d.statusClass)
      assert.equal(d.statusStyle.background, 'rgb(255, 255, 255)', 'pill on draw not white')
      assert.ok(!isTransparent(d.statusStyle.border), 'pill on draw without border')
      assert.notEqual(d.dot.background, RED, 'draw shows red dot')
      assert.notEqual(d.dot.background, BLUE, 'draw shows blue dot')
      assert.ok(isTransparent(d.dot.background), 'dot on draw not neutral: ' + d.dot.background)
    })

    test('Step 7 – :focus-visible ring via Tab on a cell, undo and «Neues Spiel»', async () => {
      await freshDesign()
      await playColumns([3])
      await browser.evaluate('document.activeElement && document.activeElement.blur(); document.body.focus(); true')
      const seen = {}
      for (let i = 0; i < 50 && Object.keys(seen).length < 3; i++) {
        await browser.pressKey('Tab')
        const d = await design()
        const a = d.active
        const key = a.index >= 0 ? 'field' : a.cls && a.cls.includes('undo') ? 'undo' : a.cls && a.cls.includes('new-game') ? 'new-game' : null
        if (key && !seen[key]) seen[key] = a
      }
      for (const key of ['field', 'undo', 'new-game']) {
        const a = seen[key]
        assert.ok(a, key + ' was not reached via Tab')
        assert.equal(a.focusVisible, true, key + ': :focus-visible not active')
        assert.notEqual(a.outlineStyle, 'none', key + ': outline-style none')
        assert.notEqual(a.outlineWidth, '0px', key + ': outline-width 0')
        assert.ok(parseFloat(a.outlineWidth) >= 2, key + ': ring thinner than 2px: ' + a.outlineWidth)
      }
      await browser.evaluate('document.activeElement && document.activeElement.blur(); true')
    })

    test('Step 7 – drop animation: newly placed piece drops for 200 ms, no animation with prefers-reduced-motion: reduce', async () => {
      await freshDesign()
      await browser.setMedia([])
      let d = await design()
      assert.equal(d.reducedMotion, false)
      await click(5, 3)
      d = await design()
      assert.equal(d.pieces.length, 1)
      assert.notEqual(d.pieces[0].animationName, 'none', 'no drop animation without reduced motion')
      assert.equal(d.pieces[0].animationDuration, '0.2s')

      try {
        await browser.setMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }])
        d = await design()
        assert.equal(d.reducedMotion, true, 'reduced motion not active')
        await click(5, 4)
        d = await design()
        assert.equal(d.pieces.length, 2)
        for (const p of d.pieces) {
          assert.ok(p.animationName === 'none' || p.animationDuration === '0s', 'animation despite reduced motion: ' + JSON.stringify(p))
        }
      } finally {
        await browser.setMedia([])
      }
      d = await design()
      assert.equal(d.reducedMotion, false, 'media emulation not reset')
      await click(5, 5)
      d = await design()
      assert.equal(d.pieces.length, 3)
      assert.notEqual(d.pieces[2].animationName, 'none', 'animation not back after reset')
      assert.equal(d.pieces[2].animationDuration, '0.2s')
    })

    test('Step 7 – layout: no horizontal or vertical overflow at start, during the game, on a win and on a draw', async () => {
      await freshDesign()
      let d = await design()
      assert.equal(d.innerWidth, viewport.width)
      assert.equal(d.innerHeight, viewport.height)
      assertInsideViewport(d, 'Start')

      await playColumns([3, 2, 3, 4, 0, 6])
      assertInsideViewport(await design(), 'middle of the game')

      await freshDesign()
      await playColumns(DIAG_DOWN_RIGHT_BLUE)
      assert.equal((await read()).status, 'Blau gewinnt')
      assertInsideViewport(await design(), 'win')

      await freshDesign()
      await playColumns(DRAW_SEQUENCE)
      assert.equal((await read()).status, 'Unentschieden')
      assertInsideViewport(await design(), 'draw')
    })

    test('Step 7 – undo button: enabled and disabled clearly distinguishable, text contrast sufficient', async () => {
      await freshDesign()
      let d = await design()
      assert.equal(d.undo.disabled, true)
      const disabled = d.undo
      await playColumns([3])
      d = await design()
      assert.equal(d.undo.disabled, false)
      const enabled = d.undo
      const differences = ['color', 'background', 'border', 'cursor'].filter((k) => enabled[k] !== disabled[k])
      assert.ok(differences.length >= 2, 'enabled/disabled hardly distinguishable: ' + JSON.stringify({ enabled, disabled }))
      const cEnabled = contrast(enabled.color, enabled.background)
      const cDisabled = contrast(disabled.color, disabled.background)
      console.log(viewport.label + ' contrast undo enabled ' + cEnabled.toFixed(2) + ':1, disabled ' + cDisabled.toFixed(2) + ':1, differences: ' + differences.join(', '))
      assert.ok(cEnabled >= 4.5, 'contrast undo enabled too low: ' + cEnabled.toFixed(2))
      assert.ok(cDisabled >= 3, 'contrast undo disabled too low: ' + cDisabled.toFixed(2))
      const cNew = contrast(d.newGame.color, d.newGame.background)
      assert.ok(cNew >= 4.5, 'contrast «Neues Spiel» too low: ' + cNew.toFixed(2))
    })

    // ----- Network and console -----

    test('no failed or faulty HTTP responses', () => {
      assert.deepEqual(browser.badResponses, [])
      assert.deepEqual(browser.failedLoads, [])
    })

    test('no console errors and no React warnings', async () => {
      await sleep(200)
      assert.deepEqual(browser.consoleErrors, [])
      const reactWarnings = browser.consoleWarnings.filter((w) => /react|warning:/i.test(w) && !/in-browser Babel transformer/.test(w))
      assert.deepEqual(reactWarnings, [])
    })
  })
}
// ---------------------------------------------------------------------------
// Step 8: docs, docs link on the game page, relative paths and subpath
// ---------------------------------------------------------------------------

// Static server that optionally serves the project folder under a subpath
// (e.g. /connect4/, like on GitHub Pages).
function startDocsServer(prefix = '') {
  const mime = { ...MIME_TYPES, '.png': 'image/png', '.md': 'text/markdown; charset=utf-8' }
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (prefix) {
      if (!pathname.startsWith(prefix)) return void res.writeHead(404).end()
      pathname = '/' + pathname.slice(prefix.length)
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.join(projectRoot, pathname)
    if (!file.startsWith(projectRoot)) return void res.writeHead(403).end()
    fs.readFile(file, (error, data) => {
      if (error) return void res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' })
      res.end(data)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const readProjectFile = (rel) => fs.readFileSync(path.join(projectRoot, rel), 'utf8')

// All local references (href/src in HTML, targets of Markdown links and images)
function localReferences(content) {
  const refs = []
  for (const m of content.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/g)) refs.push(m[1])
  for (const m of content.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) refs.push(m[1])
  return refs.filter((ref) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref) && !ref.startsWith('/'))
    .concat([])
}

function allReferences(content) {
  const refs = []
  for (const m of content.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/g)) refs.push(m[1])
  for (const m of content.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) refs.push(m[1])
  return refs.filter((ref) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref))
}

describe('Step 8 – relative paths, docs files and .gitignore', () => {
  const DOC_SCREENSHOTS = ['desktop-midgame.png', 'desktop-win.png', 'mobile-390.png']

  test('no absolute root paths in index.html, src/app.jsx, docs/index.html and docs/README.md', () => {
    for (const file of ['index.html', 'src/app.jsx', 'docs/index.html', 'docs/README.md']) {
      const absolute = allReferences(readProjectFile(file)).filter((ref) => ref.startsWith('/'))
      assert.deepEqual(absolute, [], file + ': absolute paths found')
    }
    // Stylesheet of the game page and docs link are relative
    assert.match(readProjectFile('index.html'), /href="styles\.css"/)
    assert.match(readProjectFile('src/app.jsx'), /href="docs\/index\.html"/)
  })

  test('all locally linked files in docs/README.md and docs/index.html exist', () => {
    for (const file of ['docs/README.md', 'docs/index.html']) {
      const refs = localReferences(readProjectFile(file))
      assert.ok(refs.length >= 3, file + ': too few references found: ' + JSON.stringify(refs))
      for (const ref of refs) {
        const target = path.resolve(projectRoot, path.dirname(file), ref.split(/[?#]/)[0])
        assert.ok(fs.existsSync(target), file + ': linked file missing: ' + ref)
      }
    }
    // HTML docs link back to the game and to the Markdown docs
    const html = readProjectFile('docs/index.html')
    assert.ok(localReferences(html).includes('../index.html'), 'back link ../index.html missing')
    assert.ok(localReferences(html).includes('README.md'), 'link to docs/README.md missing')
  })

  test('docs/screenshots contains exactly the 3 PNGs used in the docs', () => {
    const files = fs.readdirSync(path.join(projectRoot, 'docs/screenshots')).sort()
    assert.deepEqual(files, DOC_SCREENSHOTS)
    for (const file of ['docs/README.md', 'docs/index.html']) {
      const used = localReferences(readProjectFile(file)).filter((ref) => ref.startsWith('screenshots/')).map((ref) => ref.slice('screenshots/'.length)).sort()
      assert.deepEqual(used, DOC_SCREENSHOTS, file + ': screenshots used')
    }
    for (const name of DOC_SCREENSHOTS) {
      const data = fs.readFileSync(path.join(projectRoot, 'docs/screenshots', name))
      assert.equal(data.subarray(1, 4).toString('latin1'), 'PNG', name + ' is not a PNG')
    }
  })

  test('docs: author, clearly marked placeholders for deployment and repo URL, length about 1 page', () => {
    for (const file of ['docs/README.md', 'docs/index.html']) {
      const content = readProjectFile(file)
      assert.match(content, /Luca Fatzer/, file + ': author missing')
      assert.match(content, /\[Enter deployment URL after enabling Pages\]/, file + ': deployment URL placeholder missing')
      assert.match(content, /\[Enter URL of the ZHAW repo on github\.zhaw\.ch\]/, file + ': repo URL placeholder missing')
    }
    const words = readProjectFile('docs/README.md').split(/\s+/).filter(Boolean).length
    assert.ok(words <= 450, 'docs/README.md is longer than about 1 page: ' + words + ' words')
  })

  test('.gitignore covers testbericht-schritt*.md', () => {
    const lines = readProjectFile('.gitignore').split(/\r?\n/).map((l) => l.trim())
    assert.ok(lines.includes('testbericht-schritt*.md'), '.gitignore entry missing: ' + JSON.stringify(lines))
  })

  test('root README: HTTP start, npm test with Chrome/CHROME_PATH, Pages instructions and Moodle checklist', () => {
    const readme = readProjectFile('README.md')
    assert.match(readme, /npx serve|python3 -m http\.server/)
    assert.match(readme, /file:\/\//)
    assert.match(readme, /npm test/)
    assert.match(readme, /CHROME_PATH/)
    assert.match(readme, /Settings → Pages/)
    assert.match(readme, /Deploy from a branch/)
    assert.match(readme, /Moodle/)
    assert.match(readme, /19\.12\.2026/)
  })
})

const READ_FOOTER = `(() => {
  const footer = document.querySelector('footer.footer')
  const link = document.querySelector('a.doc-link')
  const de = document.documentElement
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } }
  const controls = document.querySelector('.controls')
  let hit = false
  if (link) {
    const r = link.getBoundingClientRect()
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    hit = !!el && (el === link || link.contains(el))
  }
  const status = document.querySelector('.status')
  const active = document.activeElement
  const as = active && active !== document.body ? getComputedStyle(active) : null
  return {
    footers: document.querySelectorAll('footer.footer').length,
    links: document.querySelectorAll('a.doc-link').length,
    linkInFooter: !!(footer && link && footer.contains(link)),
    link: link ? {
      tag: link.tagName,
      href: link.getAttribute('href'),
      resolvedPath: new URL(link.href).pathname,
      text: link.textContent.trim(),
      rect: rect(link),
      visible: (() => { const s = getComputedStyle(link); const r = link.getBoundingClientRect(); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' })(),
      hit,
      inControls: !!link.closest('.controls'),
    } : null,
    footerButtons: footer ? footer.querySelectorAll('button').length : null,
    footerBelowControls: !!(footer && controls && footer.getBoundingClientRect().top >= controls.getBoundingClientRect().bottom - 0.5),
    buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()),
    pieces: document.querySelectorAll('.board .field .piece').length,
    fields: document.querySelectorAll('.board .field').length,
    status: status ? status.textContent.trim() : null,
    statusClass: status ? status.className : null,
    active: { tag: active ? active.tagName : null, cls: active ? String(active.className) : '', focusVisible: active ? active.matches(':focus-visible') : false, outlineStyle: as ? as.outlineStyle : null, outlineWidth: as ? as.outlineWidth : null, outlineColor: as ? as.outlineColor : null },
    scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, scrollHeight: de.scrollHeight, clientHeight: de.clientHeight,
    innerWidth: window.innerWidth, innerHeight: window.innerHeight,
  }
})()`

for (const viewport of [
  { label: 'Desktop 1280×800', width: 1280, height: 800, mobile: false },
  { label: 'Mobile 390×844', width: 390, height: 844, mobile: true },
]) {
  describe('Step 8 edge cases game page with docs footer – ' + viewport.label, { skip: skipReason }, () => {
    let server
    let browser
    let base

    const info = () => browser.evaluate(READ_FOOTER)
    const waitFor = async (expression) => {
      for (let i = 0; i < 100; i++) {
        if (await browser.evaluate(expression)) return true
        await sleep(200)
      }
      return false
    }
    const openGame = async () => {
      await browser.open(base + 'index.html')
      assert.ok(await waitFor("document.querySelectorAll('.board .field').length === 42"), 'board not rendered')
    }
    const fresh = async () => {
      await openGame()
      await browser.evaluate(clickNewGame)
    }
    const playColumns = async (columns) => {
      for (let i = 0; i < columns.length; i++) await browser.evaluate(clickField(i % 6, columns[i]))
    }
    const assertNoOverflow = (d, message) => {
      assert.ok(d.scrollWidth <= d.clientWidth, message + ': horizontal overflow ' + d.scrollWidth + ' > ' + d.clientWidth)
      assert.ok(d.scrollHeight <= d.clientHeight, message + ': vertical overflow ' + d.scrollHeight + ' > ' + d.clientHeight)
    }

    before(async () => {
      server = await startDocsServer('')
      browser = await launchBrowser(browserPath)
      await browser.setViewport(viewport.width, viewport.height, viewport.mobile)
      base = 'http://127.0.0.1:' + server.address().port + '/'
      await openGame()
    })

    after(async () => {
      await browser?.close()
      server?.closeAllConnections?.()
      await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
    })

    test('footer: <footer class="footer"> with <a class="doc-link" href="docs/index.html">Doku</a> visible, in the viewport, below .controls', async () => {
      await fresh()
      const d = await info()
      assert.equal(d.innerWidth, viewport.width)
      assert.equal(d.innerHeight, viewport.height)
      assert.equal(d.footers, 1, 'number of footer.footer')
      assert.equal(d.links, 1, 'number of a.doc-link')
      assert.equal(d.linkInFooter, true, 'link is not in the footer')
      assert.equal(d.link.tag, 'A')
      assert.equal(d.link.href, 'docs/index.html')
      assert.equal(d.link.resolvedPath, '/docs/index.html')
      assert.equal(d.link.text, 'Doku')
      assert.equal(d.link.inControls, false, 'docs link is inside .controls')
      assert.equal(d.link.visible, true, 'docs link not visible')
      assert.equal(d.link.hit, true, 'docs link covered or not clickable')
      const r = d.link.rect
      assert.ok(r.left >= 0 && r.right <= d.clientWidth + 0.5 && r.top >= 0 && r.bottom <= d.clientHeight + 0.5, 'docs link not in the viewport: ' + JSON.stringify(r))
      assert.equal(d.footerBelowControls, true, 'footer is not below .controls')
      assert.equal(d.footerButtons, 0, 'footer contains a button')
    })

    test('still exactly 4 buttons («Undo», «Neues Spiel», «Speichern», «Laden»), also with footer', async () => {
      await fresh()
      const d = await info()
      assert.deepEqual(d.buttons, ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden', ''])
    })

    test('layout despite footer: no horizontal and no vertical overflow (start, game, win, draw)', async () => {
      await fresh()
      assertNoOverflow(await info(), 'Start')
      await playColumns([3, 2, 3, 4, 0, 6])
      assertNoOverflow(await info(), 'middle of the game')
      await fresh()
      await playColumns([0, 1, 0, 1, 0, 1, 0])
      let d = await info()
      assert.equal(d.status, 'Rot gewinnt')
      assertNoOverflow(d, 'win')
      await fresh()
      await playColumns(DRAW_SEQUENCE)
      d = await info()
      assert.equal(d.status, 'Unentschieden')
      assertNoOverflow(d, 'draw')
      assert.ok(d.link.rect.bottom <= d.clientHeight + 0.5, 'docs link below the viewport on a draw')
    })

    test('docs link can be reached with the real Tab key and shows a :focus-visible ring', async () => {
      await fresh()
      await browser.evaluate('document.activeElement && document.activeElement.blur(); document.body.focus(); true')
      let found = null
      const order = []
      for (let i = 0; i < 60; i++) {
        await browser.pressKey('Tab')
        const d = await info()
        order.push(d.active.cls || d.active.tag)
        if (d.active.tag === 'A' && d.active.cls.split(' ').includes('doc-link')) { found = d.active; break }
      }
      assert.ok(found, 'docs link not reached via Tab: ' + JSON.stringify(order))
      assert.equal(found.focusVisible, true, 'docs link: :focus-visible not active')
      assert.notEqual(found.outlineStyle, 'none', 'docs link: outline-style none')
      assert.ok(parseFloat(found.outlineWidth) >= 2, 'docs link: ring thinner than 2px: ' + found.outlineWidth)
      // The docs link comes after «Neues Spiel» in the Tab order
      assert.ok(order.some((c) => c.includes('new-game')), '«Neues Spiel» not focused before the docs link')
      await browser.evaluate('document.activeElement && document.activeElement.blur(); true')
    })

    test('status on a draw (Anna\'s S7 nit): class draw without player class r or b', async () => {
      await fresh()
      await playColumns(DRAW_SEQUENCE)
      const d = await info()
      assert.equal(d.status, 'Unentschieden')
      const cls = d.statusClass.split(/\s+/).filter(Boolean)
      assert.ok(cls.includes('draw'), 'classes: ' + d.statusClass)
      assert.ok(!cls.includes('r') && !cls.includes('b'), 'draw has player class: ' + d.statusClass)
      assert.deepEqual([...cls].sort(), ['draw', 'status'])
      // Undo from a draw: turn display with player class again
      await browser.evaluate(clickUndo)
      const after = await info()
      const afterCls = after.statusClass.split(/\s+/)
      assert.ok(afterCls.includes('playing') && (afterCls.includes('r') || afterCls.includes('b')), 'after undo: ' + after.statusClass)
    })

    test('click on «Doku» opens docs/index.html, back link leads back, game state is kept (LocalStorage)', async () => {
      await fresh()
      await playColumns([3, 2, 3])
      const before = await info()
      await browser.evaluate("document.querySelector('a.doc-link').click()")
      assert.ok(await waitFor("document.querySelector('h1') !== null && document.querySelectorAll('img').length > 0"), 'docs not loaded')
      assert.equal(await browser.evaluate('location.pathname'), '/docs/index.html')
      await browser.evaluate("[...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '../index.html').click()")
      assert.ok(await waitFor("document.querySelectorAll('.board .field').length === 42"), 'back link doesn\'t lead to the game')
      assert.equal(await browser.evaluate('location.pathname'), '/index.html')
      const after = await info()
      assert.equal(before.pieces, 3)
      assert.equal(after.pieces, before.pieces, 'game state changed after returning from the docs')
      assert.equal(after.status, before.status)
    })

    test('no faulty or failed HTTP responses, no console errors', async () => {
      await sleep(200)
      assert.deepEqual(browser.badResponses, [])
      assert.deepEqual(browser.failedLoads, [])
      assert.deepEqual(browser.consoleErrors, [])
    })
  })
}

const READ_DOC8 = `(() => {
  const de = document.documentElement
  const links = [...document.querySelectorAll('a')]
  return {
    pathname: location.pathname,
    h1: document.querySelector('h1') ? document.querySelector('h1').textContent.trim() : null,
    text: document.body.innerText,
    images: [...document.images].map((img) => { const r = img.getBoundingClientRect(); return { src: img.getAttribute('src'), resolved: new URL(img.src).pathname, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, alt: img.getAttribute('alt'), right: r.right } }),
    back: (() => { const a = links.find((a) => a.getAttribute('href') === '../index.html'); return a ? { text: a.textContent.trim(), path: new URL(a.href).pathname } : null })(),
    readme: (() => { const a = links.find((a) => a.getAttribute('href') === 'README.md'); return a ? { path: new URL(a.href).pathname, href: a.href } : null })(),
    absolute: [...document.querySelectorAll('[href], [src]')].map((el) => el.getAttribute('href') ?? el.getAttribute('src')).filter((v) => v.startsWith('/')),
    scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth, innerHeight: window.innerHeight,
  }
})()`

for (const prefix of ['/', '/connect4/']) {
  for (const viewport of [
    { label: 'Desktop 1280×800', width: 1280, height: 800, mobile: false },
    { label: 'Mobile 390×844', width: 390, height: 844, mobile: true },
  ]) {
    describe('Step 8 edge cases docs and navigation under ' + prefix + ' – ' + viewport.label, { skip: skipReason }, () => {
      let server
      let browser
      let base

      const waitFor = async (expression) => {
        for (let i = 0; i < 100; i++) {
          if (await browser.evaluate(expression)) return true
          await sleep(200)
        }
        return false
      }
      const openGame = async () => {
        await browser.open(base + 'index.html')
        assert.ok(await waitFor("document.querySelectorAll('.board .field').length === 42"), 'board not rendered')
      }
      const openDocsByClick = async () => {
        await openGame()
        await browser.evaluate(clickNewGame)
        const link = await browser.evaluate("(() => { const a = document.querySelector('a.doc-link'); return a ? new URL(a.href).pathname : null })()")
        assert.equal(link, prefix + 'docs/index.html', 'docs link doesn\'t point to ' + prefix + 'docs/index.html')
        await browser.evaluate("document.querySelector('a.doc-link').click()")
        assert.ok(await waitFor("document.querySelector('h1') !== null && document.querySelectorAll('img').length >= 3"), 'docs page not loaded after click')
        await waitFor('[...document.images].every((img) => img.complete)')
        assert.equal(await browser.evaluate('location.pathname'), prefix + 'docs/index.html')
      }

      before(async () => {
        server = await startDocsServer(prefix === '/' ? '' : prefix)
        browser = await launchBrowser(browserPath)
        await browser.setViewport(viewport.width, viewport.height, viewport.mobile)
        base = 'http://127.0.0.1:' + server.address().port + prefix
      })

      after(async () => {
        await browser?.close()
        server?.closeAllConnections?.()
        await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
      })

      test('click on «Doku» opens ' + prefix + 'docs/index.html with title and content', async () => {
        await openDocsByClick()
        const d = await browser.evaluate(READ_DOC8)
        assert.match(d.h1, /Connect Four/)
        assert.match(d.text, /Luca Fatzer/)
        assert.match(d.text, /Features/)
        assert.match(d.text, /Tech & architecture/)
        assert.match(d.text, /\[Enter deployment URL after enabling Pages\]/)
        assert.deepEqual(d.absolute, [], 'absolute paths in the docs page')
      })

      test('all 3 screenshots fully loaded (complete, naturalWidth > 0) with HTTP 200', async () => {
        await openDocsByClick()
        const d = await browser.evaluate(READ_DOC8)
        assert.deepEqual(d.images.map((i) => i.src), ['screenshots/desktop-midgame.png', 'screenshots/desktop-win.png', 'screenshots/mobile-390.png'])
        for (const img of d.images) {
          assert.equal(img.complete, true, img.src + ': not complete')
          assert.ok(img.naturalWidth > 0 && img.naturalHeight > 0, img.src + ': naturalWidth ' + img.naturalWidth)
          assert.equal(img.resolved, prefix + 'docs/' + img.src)
          assert.ok(img.alt && img.alt.length > 0, img.src + ': alt missing')
          assert.ok(img.right <= d.clientWidth + 0.5, img.src + ': sticks out to the right of the viewport')
          const response = await fetch(base + 'docs/' + img.src)
          assert.equal(response.status, 200, img.src)
          assert.match(response.headers.get('content-type') ?? '', /image\/png/)
        }
      })

      test('link to README.md (docs as Markdown) points to ' + prefix + 'docs/README.md and returns HTTP 200', async () => {
        await openDocsByClick()
        const d = await browser.evaluate(READ_DOC8)
        assert.ok(d.readme, 'link to README.md missing')
        assert.equal(d.readme.path, prefix + 'docs/README.md')
        const response = await fetch(d.readme.href)
        assert.equal(response.status, 200)
        assert.match(await response.text(), /Connect Four/)
      })

      test('docs page without horizontal overflow', async () => {
        await openDocsByClick()
        const d = await browser.evaluate(READ_DOC8)
        assert.equal(d.innerWidth, viewport.width)
        assert.ok(d.scrollWidth <= d.clientWidth, 'horizontal overflow: ' + d.scrollWidth + ' > ' + d.clientWidth)
        assert.ok(d.bodyScrollWidth <= d.clientWidth, 'body horizontal overflow: ' + d.bodyScrollWidth + ' > ' + d.clientWidth)
      })

      test('back link ../index.html leads back to ' + prefix + 'index.html: 42 cells, click places a piece', async () => {
        await openDocsByClick()
        const d = await browser.evaluate(READ_DOC8)
        assert.ok(d.back, 'back link ../index.html missing')
        assert.equal(d.back.path, prefix + 'index.html')
        await browser.evaluate("[...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '../index.html').click()")
        assert.ok(await waitFor("document.querySelectorAll('.board .field').length === 42"), 'back link doesn\'t lead to the game')
        assert.equal(await browser.evaluate('location.pathname'), prefix + 'index.html')
        await browser.evaluate(clickNewGame)
        let page = await browser.evaluate(READ_PAGE)
        assert.equal(page.fields, 42)
        assert.equal(page.pieces, 0)
        await browser.evaluate(clickField(2, 4))
        page = await browser.evaluate(READ_PAGE)
        assert.equal(page.pieces, 1, 'click doesn\'t place a piece')
        assert.equal(page.values[5 * 7 + 4], 'r', 'piece not in the lowest cell of column 5')
        assert.equal(page.status, 'Blau ist am Zug')
        const footer = await browser.evaluate(READ_FOOTER)
        assert.equal(footer.link.resolvedPath, prefix + 'docs/index.html')
        assert.ok(footer.scrollWidth <= footer.clientWidth && footer.scrollHeight <= footer.clientHeight, 'game page has overflow after returning')
      })

      test('opening the game page via ' + prefix + ' (without index.html) and direct requests return HTTP 200', async () => {
        for (const p of ['', 'index.html', 'docs/', 'docs/index.html', 'docs/README.md', 'styles.css', 'src/app.jsx']) {
          assert.equal((await fetch(base + p)).status, 200, prefix + p)
        }
        await browser.open(base)
        assert.ok(await waitFor("document.querySelectorAll('.board .field').length === 42"), 'game under ' + prefix + ' not rendered')
        const footer = await browser.evaluate(READ_FOOTER)
        assert.equal(footer.link.resolvedPath, prefix + 'docs/index.html')
      })

      test('no faulty or failed HTTP responses, no console errors', async () => {
        await sleep(200)
        assert.deepEqual(browser.badResponses, [])
        assert.deepEqual(browser.failedLoads, [])
        assert.deepEqual(browser.consoleErrors, [])
      })
    })
  }
}
