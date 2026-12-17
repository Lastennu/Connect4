// Smoke test for the buttons «Speichern» and «Laden» (snapshot under c4game-snapshot) in the browser.
//
// Runs with "npm test" (node --test tests/*.test.js).
// - Loads index.html via a local HTTP server in headless Chrome
//   (controlled via the Chrome DevTools Protocol, Node's built-in WebSocket and
//   child_process – no extra npm packages needed). Checked:
//   four buttons in the order «Undo», «Neues Spiel», «Speichern», «Laden» and
//   «Laden» disabled without a snapshot, «Speichern» stores the snapshot under
//   c4game-snapshot and enables «Laden», «Laden» restores board, status and undo
//   history, later moves, undo and «Neues Spiel» leave the snapshot unchanged,
//   reload restores the automatic state from c4game while the snapshot remains,
//   a won or drawn snapshot comes back locked and «Undo» unlocks it, a corrupt
//   snapshot keeps «Laden» disabled, saving again replaces the snapshot.
//   Both LocalStorage keys are cleared between tests, no console errors at the end.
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

// Reads the board (row by row, top to bottom), the status and the control buttons
const READ_PAGE = `(() => {
  const fields = [...document.querySelectorAll('.board .field')]
  const values = fields.map((f) => {
    const p = f.firstElementChild
    if (!p) return ''
    if (p.classList.contains('red')) return 'r'
    if (p.classList.contains('blue')) return 'b'
    return '?'
  })
  const status = document.querySelector('.status')
  const buttons = [...document.querySelectorAll('.controls button')].map((b) => ({
    text: b.textContent.trim(),
    className: b.className,
    disabled: b.disabled,
  }))
  return {
    fields: fields.length,
    values,
    pieces: values.filter((v) => v === 'r' || v === 'b').length,
    status: status ? status.textContent.trim() : null,
    locked: fields.every((f) => f.getAttribute('aria-disabled') === 'true'),
    buttons,
  }
})()`

const clickColumn = (col) => `(async () => {
  document.querySelectorAll('.board .field')[COL].click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`.replace('COL', col)

const clickButton = (selector) => `(async () => {
  const button = document.querySelector(SELECTOR)
  if (!button || button.disabled) return false
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`.replace('SELECTOR', JSON.stringify(selector))

const browserPath = findBrowser()
const skipReason = browserPath
  ? false
  : 'No Chrome/Chromium found – browser smoke test skipped (set CHROME_PATH).'

describe('Buttons «Speichern» and «Laden» (snapshot) in headless browser', { skip: skipReason }, () => {
  let server
  let browser
  let pageUrl

  const read = () => browser.evaluate(READ_PAGE)
  const play = async (columns) => {
    for (const col of columns) await browser.evaluate(clickColumn(col))
  }
  const clickSave = () => browser.evaluate(clickButton('.controls button.save'))
  const clickLoad = () => browser.evaluate(clickButton('.controls button.load'))
  const clickUndo = () => browser.evaluate(clickButton('.controls button.undo'))
  const clickNewGame = () => browser.evaluate(clickButton('.controls button.new-game'))
  const loadDisabled = async () => (await read()).buttons.find((b) => b.className === 'load')?.disabled
  const undoDisabled = async () => (await read()).buttons.find((b) => b.className === 'undo')?.disabled
  const snapshot = () => browser.evaluate("localStorage.getItem('c4game-snapshot')")
  const storedGame = () => browser.evaluate("localStorage.getItem('c4game')")
  // Removes both keys (automatic state and snapshot) so tests don't influence each other
  const clearStorage = () =>
    browser.evaluate("localStorage.removeItem('c4game'); localStorage.removeItem('c4game-snapshot'); true")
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
  // Fresh page: both keys removed, then reload
  const fresh = async () => {
    await clearStorage()
    await reload()
  }

  before(async () => {
    server = await startServer()
    browser = await launchBrowser(browserPath)
    pageUrl = 'http://127.0.0.1:' + server.address().port + '/index.html'
    await reload()
  })

  after(async () => {
    try {
      await browser?.evaluate("localStorage.removeItem('c4game'); localStorage.removeItem('c4game-snapshot')")
    } catch {}
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
  })

  test('four buttons in the order «Undo», «Neues Spiel», «Speichern», «Laden»; «Laden» disabled without snapshot', async () => {
    await fresh()
    const page = await read()
    assert.deepEqual(page.buttons.map((b) => b.text), ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden'])
    assert.deepEqual(page.buttons.map((b) => b.className), ['undo', 'new-game', 'save', 'load', 'save-server', 'load-server'])
    assert.equal(await loadDisabled(), true)
  })

  test('«Speichern» stores the snapshot under c4game-snapshot and enables «Laden»', async () => {
    await fresh()
    await play([3, 2, 3])
    const before = await storedGame()
    assert.equal(await snapshot(), null)
    assert.equal(await clickSave(), true)
    const saved = JSON.parse(await snapshot())
    const current = JSON.parse(await storedGame())
    assert.deepEqual(saved, current, 'snapshot equals the current app state including history')
    assert.equal(saved.stateSeq.length, 3, 'undo history is part of the snapshot')
    assert.equal(await storedGame(), before, 'saving the snapshot leaves c4game unchanged')
    assert.equal(await loadDisabled(), false)
    // The board itself doesn't change when saving
    assert.equal((await read()).pieces, 3)
  })

  test('«Laden» restores board, status and undo history', async () => {
    await fresh()
    await play([3, 2, 3, 4])
    await clickSave()
    const savedPage = await read()
    const savedSnapshot = await snapshot()
    // Change the game afterwards
    await play([0, 1])
    await clickUndo()
    const changed = await read()
    assert.notDeepEqual(changed.values, savedPage.values)
    assert.equal(await clickLoad(), true)
    const loaded = await read()
    assert.deepEqual(loaded.values, savedPage.values, 'board restored')
    assert.equal(loaded.status, savedPage.status, 'status restored')
    // The loaded state is written to the automatic key by the save effect
    await sleep(50)
    assert.deepEqual(JSON.parse(await storedGame()), JSON.parse(savedSnapshot))
    // Undo history restored: four undos lead back to the empty board
    for (let i = 0; i < 4; i++) {
      assert.equal(await undoDisabled(), false, 'undo ' + (i + 1) + ' possible')
      await clickUndo()
    }
    assert.equal((await read()).pieces, 0, 'history restored completely')
    assert.equal(await undoDisabled(), true)
  })

  test('later moves, undo and «Neues Spiel» do not overwrite or delete the snapshot', async () => {
    await fresh()
    await play([3, 3, 4])
    await clickSave()
    const savedSnapshot = await snapshot()
    await play([0, 1, 2])
    assert.equal(await snapshot(), savedSnapshot, 'after later moves')
    await clickUndo()
    assert.equal(await snapshot(), savedSnapshot, 'after undo')
    await clickNewGame()
    assert.equal((await read()).pieces, 0)
    assert.equal(await snapshot(), savedSnapshot, 'after «Neues Spiel»')
    assert.equal(await loadDisabled(), false, '«Laden» stays enabled')
    await clickLoad()
    assert.equal((await read()).pieces, 3, 'snapshot still loadable after «Neues Spiel»')
  })

  test('reload restores the automatic state from c4game, the snapshot remains and «Laden» is enabled', async () => {
    await fresh()
    await play([3, 2])
    await clickSave()
    const savedSnapshot = await snapshot()
    await play([5, 6, 5])
    const beforeReload = await read()
    await reload()
    const afterReload = await read()
    assert.deepEqual(afterReload.values, beforeReload.values, 'automatic state restored')
    assert.equal(afterReload.pieces, 5)
    assert.equal(await snapshot(), savedSnapshot, 'snapshot unchanged by reload')
    assert.equal(await loadDisabled(), false, '«Laden» enabled after reload')
    await clickLoad()
    assert.equal((await read()).pieces, 2, 'snapshot loaded after reload')
  })

  test('a finished snapshot (win) comes back locked, «Undo» unlocks it', async () => {
    await fresh()
    // Red wins vertically in column 3
    await play([3, 0, 3, 1, 3, 2, 3])
    const won = await read()
    assert.equal(won.status, 'Rot gewinnt')
    assert.equal(won.locked, true)
    await clickSave()
    await clickNewGame()
    await play([5])
    await clickLoad()
    const loaded = await read()
    assert.deepEqual(loaded.values, won.values)
    assert.equal(loaded.status, 'Rot gewinnt')
    assert.equal(loaded.locked, true, 'moves locked after loading a won snapshot')
    await play([6])
    assert.equal((await read()).pieces, won.pieces, 'click after loading changes nothing')
    await clickUndo()
    const unlocked = await read()
    assert.equal(unlocked.locked, false, 'undo unlocks the game')
    assert.equal(unlocked.pieces, won.pieces - 1)
  })

  test('a drawn snapshot comes back as a draw and locked', async () => {
    await fresh()
    // Draw sequence (no four in a row)
    const drawMoves = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6]
    await play(drawMoves)
    const drawn = await read()
    assert.equal(drawn.status, 'Unentschieden')
    await clickSave()
    await clickNewGame()
    await clickLoad()
    const loaded = await read()
    assert.deepEqual(loaded.values, drawn.values)
    assert.equal(loaded.status, 'Unentschieden')
    assert.equal(loaded.locked, true)
  })

  test('a corrupt snapshot disables «Laden», without console errors', async () => {
    const errorsBefore = browser.consoleErrors.length
    for (const bad of ['{kaputt', 'null', '{"state":{}}', '"text"', '{"state":{"board":[]},"stateSeq":[]}']) {
      await fresh()
      await browser.evaluate('localStorage.setItem("c4game-snapshot", ' + JSON.stringify(bad) + ')')
      await reload()
      const page = await read()
      assert.equal(page.fields, 42, 'board rendered with corrupt snapshot: ' + bad)
      assert.equal(await loadDisabled(), true, '«Laden» disabled with corrupt snapshot: ' + bad)
      // Playing still works
      await play([3])
      assert.equal((await read()).pieces, 1)
    }
    await sleep(100)
    assert.deepEqual(browser.consoleErrors.slice(errorsBefore), [])
  })

  test('saving again replaces the snapshot with the current state', async () => {
    await fresh()
    await play([3])
    await clickSave()
    await play([4, 4])
    await clickSave()
    assert.equal(JSON.parse(await snapshot()).stateSeq.length, 3)
    await clickNewGame()
    await clickLoad()
    assert.equal((await read()).pieces, 3)
  })

  test('no console errors during the snapshot tests', () => {
    assert.deepEqual(browser.consoleErrors, [])
  })
})
