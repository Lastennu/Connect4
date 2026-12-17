// Smoke test for steps 4 to 6: playable Connect Four with undo and LocalStorage in the browser.
//
// Runs with "npm test" (node --test tests/*.test.js).
// - Loads index.html via a local HTTP server in headless Chrome
//   (controlled via the Chrome DevTools Protocol, Node's built-in WebSocket and
//   child_process – no extra npm packages needed). Checked:
//   initial state (42 empty cells, «Rot ist am Zug», aria-labels), clicks
//   (pieces fall alternately, full column), keyboard (Enter/Space),
//   win and clicks after game over, «Neues Spiel», undo (multiple times down to the
//   empty board, after a win, history after «Neues Spiel»), saving in
//   LocalStorage across a reload (board, status, undo history, «Neues
//   Spiel», invalid data), no console errors at the end.
//   If no Chrome/Chromium is available, the browser part is skipped with a
//   message. A different browser can be set via the
//   CHROME_PATH environment variable.
//
// Cleanup: debugging port 0 (free port from the system, read from
// DevToolsActivePort), Chrome is stopped together with its child processes and the
// temporary user-data-dir (/tmp/c4-smoke-*) is deleted afterwards.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------------------
// Headless browser via the Chrome DevTools Protocol
// ---------------------------------------------------------------------------

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
  ].filter(Boolean)
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { stdio: 'ignore' })
    if (!result.error && result.status === 0) return candidate
  }
  return null
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

// Simple static server for the project folder
function startServer() {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.join(projectRoot, pathname)
    if (!file.startsWith(projectRoot)) {
      res.writeHead(403).end()
      return
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] ?? 'application/octet-stream' })
      res.end(data)
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

// Stops Chrome together with its child processes (own process group), so the profile
// isn't recreated by a child process after deletion.
function killTree(chrome, signal = 'SIGTERM') {
  try {
    process.kill(-chrome.pid, signal)
  } catch {
    try {
      chrome.kill(signal)
    } catch {}
  }
}

// Waits for Chrome to exit, otherwise SIGKILL after timeout.
async function waitForExit(chrome, exited, timeout) {
  const done = await Promise.race([exited.then(() => true), sleep(timeout).then(() => false)])
  if (!done) {
    killTree(chrome, 'SIGKILL')
    await Promise.race([exited, sleep(2000)])
  }
}

// Starts Chrome and connects to the first tab
async function launchBrowser(browserPath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c4-smoke-'))
  const chrome = spawn(
    browserPath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--remote-debugging-port=0',
      '--user-data-dir=' + userDataDir,
      'about:blank',
    ],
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
    await waitForExit(chrome, exited, 5000)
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
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args.map((a) => a.value ?? a.description).join(' '))
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails
      consoleErrors.push(details.exception?.description ?? details.text)
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      consoleErrors.push(message.params.entry.text + ' ' + (message.params.entry.url ?? ''))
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

  return {
    consoleErrors,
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
    async close() {
      ws.close()
      await cleanup()
      // Don't hang if the process is still running
      if (!hasExited) killTree(chrome, 'SIGKILL')
      chrome.unref()
    },
  }
}

// Reads the board (row by row, top to bottom) and status/buttons from the DOM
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
  const status = document.querySelector('.status')
  const newGame = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Neues Spiel')
  return {
    fields: fields.length,
    values,
    red: values.filter((v) => v === 'r').length,
    blue: values.filter((v) => v === 'b').length,
    pieces: values.filter((v) => v === 'r' || v === 'b').length,
    status: status ? status.textContent.trim() : null,
    fieldLabels: fields.map((f) => f.getAttribute('aria-label')),
    fieldTabIndexes: fields.map((f) => f.getAttribute('tabindex')),
    newGame: newGame ? { ariaLabel: newGame.getAttribute('aria-label') } : null,
    undo: (() => {
      const undo = document.querySelector('button.undo')
      return undo ? { text: undo.textContent.trim(), disabled: undo.disabled, ariaLabel: undo.getAttribute('aria-label') } : null
    })(),
  }
})()`

// Clicks the top cell of column col (0-based) and waits briefly for the render
const clickColumn = (col) => `(async () => {
  document.querySelectorAll('.board .field')[${col}].click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

const clickUndo = `(async () => {
  document.querySelector('button.undo').click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

// Presses a key on the cell with the given index (synthetic keyboard event)
const pressKey = (index, key) => `(async () => {
  const field = document.querySelectorAll('.board .field')[${index}]
  field.focus()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

const clickNewGame = `(async () => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Neues Spiel')
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`

// Value at row (0 = top), column col in the flat board
const at = (page, row, col) => page.values[row * 7 + col]

const browserPath = findBrowser()
const skipReason = browserPath
  ? false
  : 'No Chrome/Chromium found – browser smoke test skipped (set CHROME_PATH).'

describe('Steps 4 to 6: playable board with undo and LocalStorage in headless browser', { skip: skipReason }, () => {
  let server
  let browser
  const read = () => browser.evaluate(READ_PAGE)
  const play = async (columns) => {
    for (const col of columns) await browser.evaluate(clickColumn(col))
  }
  const reset = () => browser.evaluate(clickNewGame)
  // Reloads the page and waits until the board is rendered again
  const reload = async () => {
    await browser.open(pageUrl)
    for (let i = 0; i < 50; i++) {
      const count = await browser.evaluate("document.querySelectorAll('.board .field').length")
      if (count > 0) break
      await sleep(200)
    }
    // Wait briefly so the save effect has run after the first render
    await sleep(100)
  }
  const clearStorage = () => browser.evaluate("localStorage.clear()")
  const storedGame = () => browser.evaluate("localStorage.getItem('c4game')")
  const undo = () => browser.evaluate(clickUndo)

  let pageUrl

  before(async () => {
    server = await startServer()
    browser = await launchBrowser(browserPath)
    pageUrl = 'http://127.0.0.1:' + server.address().port + '/index.html'
    await browser.open(pageUrl)
    // Wait for the rendered board (Babel compiles in the browser)
    for (let i = 0; i < 50; i++) {
      const count = await browser.evaluate("document.querySelectorAll('.board .field').length")
      if (count > 0) break
      await sleep(200)
    }
  })

  after(async () => {
    // Remove the saved game state so nothing leaks into other runs
    try {
      await browser?.evaluate('localStorage.clear()')
    } catch {}
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
  })

  test('initial state: 42 empty cells and «Rot ist am Zug»', async () => {
    const page = await read()
    assert.equal(page.fields, 42)
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')
  })

  test('aria-labels on cells («Spalte n») and on the «Neues Spiel» button', async () => {
    const page = await read()
    assert.equal(page.fieldLabels.length, 42)
    page.fieldLabels.forEach((label, index) => {
      assert.ok(label && label.includes('Spalte ' + ((index % 7) + 1)), 'cell ' + index + ': ' + label)
    })
    assert.ok(page.newGame, '«Neues Spiel» button missing')
    assert.ok(page.newGame.ariaLabel, 'aria-label on «Neues Spiel» button missing')
  })

  test('click drops a piece into the column, red and blue alternate', async () => {
    await reset()
    await play([3])
    let page = await read()
    assert.equal(at(page, 5, 3), 'r')
    assert.equal(page.pieces, 1)
    assert.equal(page.status, 'Blau ist am Zug')

    // Click on a cell in row 3 (index 2) of the same column: the piece falls to the lowest free spot
    await browser.evaluate(`(async () => {
      document.querySelectorAll('.board .field')[2 * 7 + 3].click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })()`)
    page = await read()
    assert.equal(at(page, 4, 3), 'b')
    assert.equal(page.status, 'Rot ist am Zug')

    await play([0])
    page = await read()
    assert.equal(at(page, 5, 0), 'r')
    assert.equal(page.red, 2)
    assert.equal(page.blue, 1)
  })

  test('full column: the 7th piece isn\'t placed, the player stays to move', async () => {
    await reset()
    // Column 2 six times: r b r b r b (no vertical win because alternating)
    await play([2, 2, 2, 2, 2, 2])
    let page = await read()
    assert.equal(page.pieces, 6)
    assert.equal(page.status, 'Rot ist am Zug')

    await play([2])
    page = await read()
    assert.equal(page.pieces, 6)
    assert.equal(page.status, 'Rot ist am Zug')
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => at(page, row, 2)), ['b', 'r', 'b', 'r', 'b', 'r'])

    // Another column still works
    await play([4])
    page = await read()
    assert.equal(at(page, 5, 4), 'r')
  })

  test('win: four red pieces vertical, «Rot gewinnt»', async () => {
    await reset()
    await play([0, 1, 0, 1, 0, 1])
    let page = await read()
    assert.equal(page.status, 'Rot ist am Zug')

    await play([0])
    page = await read()
    assert.equal(page.status, 'Rot gewinnt')
    assert.deepEqual([2, 3, 4, 5].map((row) => at(page, row, 0)), ['r', 'r', 'r', 'r'])
    assert.equal(page.pieces, 7)
  })

  test('after game over, further clicks change nothing', async () => {
    // Own winning sequence, independent of the previous test
    await reset()
    await play([0, 1, 0, 1, 0, 1, 0])
    const before = await read()
    assert.equal(before.status, 'Rot gewinnt')
    await play([0, 1, 2, 3, 4, 5, 6, 3])
    const afterClicks = await read()
    assert.deepEqual(afterClicks.values, before.values)
    assert.equal(afterClicks.status, 'Rot gewinnt')
  })

  test('«Neues Spiel» clears the board and red is to move again', async () => {
    await reset()
    const page = await read()
    assert.equal(page.fields, 42)
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')

    // Then it can be played again, red starts
    await play([6])
    const next = await read()
    assert.equal(at(next, 5, 6), 'r')
    assert.equal(next.status, 'Blau ist am Zug')
  })

  test('horizontal win for blue', async () => {
    await reset()
    // Red: 0,1,0,1 – Blue: 2,3,4,5
    await play([0, 2, 1, 3, 0, 4, 1, 5])
    const page = await read()
    assert.equal(page.status, 'Blau gewinnt')
    assert.deepEqual([2, 3, 4, 5].map((col) => at(page, 5, col)), ['b', 'b', 'b', 'b'])
  })

  test('cells can be reached via keyboard, Enter and Space place a piece', async () => {
    await reset()
    let page = await read()
    assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))

    await browser.evaluate(pressKey(2, 'Enter'))
    page = await read()
    assert.equal(at(page, 5, 2), 'r')

    await browser.evaluate(pressKey(4 * 7 + 2, ' '))
    page = await read()
    assert.equal(at(page, 4, 2), 'b')

    // Another key changes nothing
    await browser.evaluate(pressKey(2, 'a'))
    page = await read()
    assert.equal(page.pieces, 2)

    // After game over the cells can't be focused anymore
    await reset()
    await play([0, 1, 0, 1, 0, 1, 0])
    page = await read()
    assert.equal(page.status, 'Rot gewinnt')
    assert.deepEqual(page.fieldTabIndexes, Array(42).fill('-1'))
  })

  test('undo starts disabled and is enabled after a move', async () => {
    await reset()
    let page = await read()
    assert.ok(page.undo, 'button .undo missing')
    assert.equal(page.undo.text, 'Undo')
    assert.equal(page.undo.disabled, true)
    assert.ok(page.undo.ariaLabel, 'aria-label on button .undo missing')

    await play([3])
    page = await read()
    assert.equal(page.undo.disabled, false)
  })

  test('multiple undo goes back to the empty board, then undo is disabled again', async () => {
    await reset()
    await play([3, 2, 3, 4])
    let page = await read()
    assert.equal(page.pieces, 4)

    await undo()
    page = await read()
    assert.equal(page.pieces, 3)
    assert.equal(at(page, 5, 4), '')
    assert.equal(page.status, 'Blau ist am Zug')

    await undo()
    page = await read()
    assert.equal(page.pieces, 2)
    assert.equal(at(page, 4, 3), '')
    assert.equal(page.status, 'Rot ist am Zug')

    await undo()
    await undo()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')
    assert.equal(page.undo.disabled, true)

    // Another undo on an empty history changes nothing
    await undo()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.undo.disabled, true)
  })

  test('undo after a win restores the state before the win and the game continues', async () => {
    await reset()
    await play([0, 1, 0, 1, 0, 1])
    const beforeWin = await read()
    await play([0])
    let page = await read()
    assert.equal(page.status, 'Rot gewinnt')
    assert.equal(page.undo.disabled, false)

    await undo()
    page = await read()
    assert.deepEqual(page.values, beforeWin.values)
    assert.equal(page.status, 'Rot ist am Zug')
    assert.deepEqual(page.fieldTabIndexes, Array(42).fill('0'))

    // Board is playable again: red plays column 5 instead of column 0
    await play([5])
    page = await read()
    assert.equal(page.pieces, beforeWin.pieces + 1)
    assert.equal(at(page, 5, 5), 'r')
    assert.equal(page.status, 'Blau ist am Zug')
  })

  test('«Neues Spiel» clears board and history (undo disabled again)', async () => {
    await reset()
    await play([2, 3, 2])
    let page = await read()
    assert.equal(page.undo.disabled, false)

    await reset()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')
    assert.equal(page.undo.disabled, true)

    await undo()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
  })

  // ----- Step 6: persistence in LocalStorage -----

  test('moves are saved: after reload board, status and enabled undo button are still there', async () => {
    await clearStorage()
    await reload()
    await play([3, 2, 3, 4])
    const before = await read()
    assert.equal(before.pieces, 4)
    assert.equal(before.status, 'Rot ist am Zug')
    const stored = await storedGame()
    assert.ok(stored, 'nothing saved under c4game')
    assert.equal(JSON.parse(stored).stateSeq.length, 4)

    await reload()
    const after = await read()
    assert.deepEqual(after.values, before.values)
    assert.equal(after.status, 'Rot ist am Zug')
    assert.equal(after.undo.disabled, false)
  })

  test('undo history survives the reload: undo after reload restores the previous state', async () => {
    // Own starting point, independent of the previous test
    await clearStorage()
    await reload()
    await play([3, 2, 3, 4])
    await reload()
    const loaded = await read()
    assert.equal(loaded.pieces, 4)
    assert.equal(loaded.undo.disabled, false)

    await undo()
    let page = await read()
    assert.equal(page.pieces, 3)
    assert.equal(at(page, 5, 4), '')
    assert.equal(page.status, 'Blau ist am Zug')

    // The state after undo is saved too
    await reload()
    page = await read()
    assert.equal(page.pieces, 3)
    assert.equal(page.status, 'Blau ist am Zug')

    await undo()
    await undo()
    await undo()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.undo.disabled, true)
  })

  test('«Neues Spiel» is saved: after reload the board stays empty and undo disabled', async () => {
    await reset()
    await play([2, 3, 2])
    await reset()
    await reload()
    const page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')
    assert.equal(page.undo.disabled, true)

    await undo()
    const afterUndo = await read()
    assert.deepEqual(afterUndo.values, Array(42).fill(''))
  })

  test('invalid JSON under c4game: after reload empty board, undo disabled, no console errors', async () => {
    await reset()
    await play([1, 2])
    const errorsBefore = browser.consoleErrors.length
    await browser.evaluate("localStorage.setItem('c4game', '{kaputt')")
    await reload()
    let page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.status, 'Rot ist am Zug')
    assert.equal(page.undo.disabled, true)

    // Formally valid JSON with invalid content also falls back to the start
    await browser.evaluate("localStorage.setItem('c4game', JSON.stringify({ state: { board: 'x' }, stateSeq: [] }))")
    await reload()
    page = await read()
    assert.deepEqual(page.values, Array(42).fill(''))
    assert.equal(page.undo.disabled, true)

    // Then it can be played normally and saved again
    await play([0])
    await reload()
    page = await read()
    assert.equal(at(page, 5, 0), 'r')
    await sleep(200)
    assert.deepEqual(browser.consoleErrors.slice(errorsBefore), [])
  })

  test('no console errors after all interactions', async () => {
    // Wait briefly so late console messages still arrive
    await sleep(200)
    assert.deepEqual(browser.consoleErrors, [])
  })
})


// ---------------------------------------------------------------------------
// Step 8: docs link on the game page and docs page
// ---------------------------------------------------------------------------

// Static server that optionally serves the project folder under a subpath
// (e.g. /connect4/, like on GitHub Pages).
function startServerWithPrefix(prefix = '') {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (prefix) {
      if (!pathname.startsWith(prefix)) {
        res.writeHead(404).end()
        return
      }
      pathname = '/' + pathname.slice(prefix.length)
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.join(projectRoot, pathname)
    if (!file.startsWith(projectRoot)) {
      res.writeHead(403).end()
      return
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] ?? 'application/octet-stream' })
      res.end(data)
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

const DOC_READY = "document.querySelector('h1') !== null && document.querySelectorAll('img').length > 0"
const GAME_READY = "document.querySelectorAll('.board .field').length === 42"

const READ_DOC = [
  "(() => ({",
  "  h1: document.querySelector('h1').textContent.trim(),",
  "  images: [...document.images].map((img) => ({ src: img.getAttribute('src'), ok: img.complete && img.naturalWidth > 0 })),",
  "  back: (() => { const a = [...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '../index.html'); return a ? a.textContent.trim() : null })(),",
  "  readme: !!document.querySelector('a[href=\"README.md\"]'),",
  "  absoluteLinks: [...document.querySelectorAll('[href], [src]')].map((el) => el.getAttribute('href') ?? el.getAttribute('src')).filter((v) => v.startsWith('/')),",
  "}))()",
].join('\n')

for (const prefix of ['/', '/connect4/']) {
  describe('Step 8: docs link and docs page (served under ' + prefix + ')', { skip: skipReason }, () => {
    let server
    let browser
    let base

    before(async () => {
      server = await startServerWithPrefix(prefix === '/' ? '' : prefix)
      browser = await launchBrowser(browserPath)
      base = 'http://127.0.0.1:' + server.address().port + prefix
    })

    after(async () => {
      await browser?.close()
      server?.closeAllConnections?.()
      await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
    })

    const waitFor = async (expression) => {
      for (let i = 0; i < 60; i++) {
        if (await browser.evaluate(expression)) return true
        await sleep(200)
      }
      return false
    }

    test('game page: «Doku» link with relative href="docs/index.html", outside .controls, not a button', async () => {
      await browser.open(base + 'index.html')
      assert.ok(await waitFor(GAME_READY), 'board was not rendered')
      const link = await browser.evaluate("(() => { const a = document.querySelector('a.doc-link'); return a ? { href: a.getAttribute('href'), text: a.textContent.trim(), tag: a.tagName, inControls: !!a.closest('.controls') } : null })()")
      assert.ok(link, 'link .doc-link missing')
      assert.equal(link.href, 'docs/index.html')
      assert.equal(link.text, 'Doku')
      assert.equal(link.tag, 'A')
      assert.equal(link.inControls, false)
      // Four buttons: «Undo», «Neues Spiel», «Speichern», «Laden»
      assert.deepEqual(
        await browser.evaluate("[...document.querySelectorAll('.controls button')].map((b) => b.textContent.trim())"),
        ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden']
      )
    })

    test('click on «Doku» opens the docs page: title, loaded screenshots, back link, no errors', async () => {
      const errorsBefore = browser.consoleErrors.length
      await browser.open(base + 'index.html')
      assert.ok(await waitFor(GAME_READY))
      await browser.evaluate("document.querySelector('a.doc-link').click()")
      assert.ok(await waitFor(DOC_READY), 'docs page was not loaded after click')
      await waitFor('[...document.images].every((img) => img.complete)')

      assert.equal(await browser.evaluate('location.pathname'), prefix + 'docs/index.html')
      const info = await browser.evaluate(READ_DOC)
      assert.match(info.h1, /Connect Four/)
      assert.ok(info.images.length >= 3, 'too few images')
      for (const img of info.images) {
        assert.ok(!img.src.startsWith('/'), 'image path is not relative: ' + img.src)
        assert.equal(img.ok, true, 'image not loaded: ' + img.src)
      }
      assert.ok(info.back, 'back link ../index.html missing')
      assert.equal(info.readme, true)
      assert.deepEqual(info.absoluteLinks, [])

      // Back link leads back to the game
      await browser.evaluate("[...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '../index.html').click()")
      assert.ok(await waitFor(GAME_READY), 'back link doesn\'t lead to the game')
      assert.equal(await browser.evaluate('location.pathname'), prefix + 'index.html')
      await sleep(200)
      assert.deepEqual(browser.consoleErrors.slice(errorsBefore), [])
    })

    test('docs page directly via HTTP: status 200, Markdown docs and screenshots reachable', async () => {
      const response = await fetch(base + 'docs/index.html')
      assert.equal(response.status, 200)
      assert.equal((await fetch(base + 'docs/README.md')).status, 200)
      for (const name of ['desktop-midgame.png', 'desktop-win.png', 'mobile-390.png']) {
        assert.equal((await fetch(base + 'docs/screenshots/' + name)).status, 200, name)
      }
    })

  })
}
