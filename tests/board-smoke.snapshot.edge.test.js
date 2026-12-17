// Additional edge-case browser tests for the snapshot (buttons "Speichern"/"Laden",
// key c4game-snapshot). Added by Tim (tester). Test file only.
//
// Checked for desktop 1280x800 and mobile 390x844 each:
// - four buttons, "Laden" disabled at start without a snapshot, clicking it changes nothing
// - save, later moves, reload: automatic state (after the later moves), not the snapshot
// - load restores the snapshot exactly: every cell, status, player to move, undo history
//   (then multiple undo back through the snapshot history)
// - finished snapshot (win and 42-move draw): after later changes and load it comes back
//   locked, undo unlocks the game
// - snapshot taken after undo: after load, undo goes back to the states before saving
// - later moves, undo, "Neues Spiel" and reload leave c4game-snapshot byte-wise unchanged
// - saving again replaces the snapshot with the current state
// - corrupted snapshot data + reload: no crash, 0 console errors, "Laden" disabled,
//   automatic state kept; if "Laden" were enabled, a click must not break anything
// - snapshot survives reload
// - layout: no horizontal overflow, all buttons reachable; wrap of the buttons on mobile
// - subpath /connect4/ (like GitHub Pages): snapshot works, docs link works
// - 0 console errors, 0 HTTP errors
//
// Move sequences come from the existing tests (no search for new sequences).
// Cleanup: own headless Chrome with --remote-debugging-port=0, port read from
// DevToolsActivePort, own user-data-dir /tmp/tim-c4-edge-*, Chrome and child processes
// stopped and the directory deleted afterwards.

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

function findBrowser() {
  const candidates = [process.env.CHROME_PATH, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean)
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
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
}

// Static server; with a prefix (e.g. /connect4/) the project is served under that subpath.
function startServer(prefix = '') {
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
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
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
  const badResponses = []
  const failedLoads = []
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
    badResponses,
    failedLoads,
    userDataDir,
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
    async close() {
      ws.close()
      await cleanup()
      if (!hasExited) killTree(chrome, 'SIGKILL')
      chrome.unref()
    },
  }
}

// Board (row by row, top to bottom), status, buttons incl. position and hit test, layout
const READ_PAGE = String.raw`(() => {
  const fields = [...document.querySelectorAll('.board .field')]
  const values = fields.map((f) => {
    const p = f.firstElementChild
    if (!p) return ''
    if (p.classList.contains('red')) return 'r'
    if (p.classList.contains('blue')) return 'b'
    return '?'
  })
  const status = document.querySelector('.status')
  const hit = (el) => {
    const r = el.getBoundingClientRect()
    const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!e && (e === el || el.contains(e))
  }
  const buttons = [...document.querySelectorAll('.controls button')].map((b) => {
    const r = b.getBoundingClientRect()
    return {
      text: b.textContent.trim(),
      className: b.className,
      disabled: b.disabled,
      left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      hit: hit(b),
    }
  })
  const doc = document.querySelector('.doc-link')
  return {
    fields: fields.length,
    values,
    pieces: values.filter((v) => v === 'r' || v === 'b').length,
    status: status ? status.textContent.trim() : null,
    locked: fields.length > 0 && fields.every((f) => f.getAttribute('aria-disabled') === 'true'),
    buttons,
    docHref: doc ? doc.getAttribute('href') : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    lang: document.documentElement.lang,
  }
})()`

const clickColumn = (col, row = 0) =>
  String.raw`(async () => {
  document.querySelectorAll('.board .field')[ROW * 7 + COL].click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return true
})()`.replace('COL', col).replace('ROW', row)

// Clicks a button even if it is disabled (to check that a disabled "Laden" does nothing).
// Native disabled buttons ignore click(), so the handler is only reached if enabled.
const clickButton = (selector, force = false) =>
  String.raw`(async () => {
  const button = document.querySelector(SELECTOR)
  if (!button) return 'missing'
  if (button.disabled && !FORCE) return 'disabled'
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 30))
  return 'clicked'
})()`.replace('SELECTOR', JSON.stringify(selector)).replace('FORCE', String(force))

// Move sequences from existing tests
const RED_VERTICAL = [3, 0, 3, 1, 3, 2, 3]
const BLUE_HORIZONTAL = [6, 0, 6, 1, 5, 2, 4, 3]
const DRAW_42 = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6]

const browserPath = findBrowser()
const skipReason = browserPath ? false : 'No Chrome/Chromium found – browser tests skipped (set CHROME_PATH).'

const VIEWPORTS = [
  { label: 'Desktop 1280x800', width: 1280, height: 800, mobile: false },
  { label: 'Mobile 390x844', width: 390, height: 844, mobile: true },
]

for (const vp of VIEWPORTS) {
  describe('Snapshot edge cases – ' + vp.label, { skip: skipReason }, () => {
    let server
    let browser
    let origin
    let pageUrl

    const read = () => browser.evaluate(READ_PAGE)
    const play = async (columns, row = 0) => {
      for (const col of columns) await browser.evaluate(clickColumn(col, row))
    }
    const clickSave = () => browser.evaluate(clickButton('.controls button.save'))
    const clickLoad = () => browser.evaluate(clickButton('.controls button.load'))
    const clickUndo = () => browser.evaluate(clickButton('.controls button.undo'))
    const clickNewGame = () => browser.evaluate(clickButton('.controls button.new-game'))
    const button = async (cls) => (await read()).buttons.find((b) => b.className === cls)
    const loadDisabled = async () => (await button('load'))?.disabled
    const undoDisabled = async () => (await button('undo'))?.disabled
    const snapshot = () => browser.evaluate("localStorage.getItem('c4game-snapshot')")
    const storedGame = () => browser.evaluate("localStorage.getItem('c4game')")
    const setRaw = (key, raw) => browser.evaluate('localStorage.setItem(' + JSON.stringify(key) + ', ' + JSON.stringify(raw) + '); true')
    const clearStorage = () => browser.evaluate("localStorage.removeItem('c4game'); localStorage.removeItem('c4game-snapshot'); true")
    const waitForBoard = async () => {
      for (let i = 0; i < 50; i++) {
        const count = await browser.evaluate("document.querySelectorAll('.board .field').length")
        if (count === 42) break
        await sleep(100)
      }
      await sleep(120)
    }
    const reload = async () => {
      await browser.open(pageUrl)
      await waitForBoard()
    }
    const fresh = async () => {
      await clearStorage()
      await reload()
    }
    // Records the page after every move, so later states can be compared with the history
    const playAndRecord = async (columns, row = 0) => {
      const pages = [await read()]
      for (const col of columns) {
        await browser.evaluate(clickColumn(col, row))
        pages.push(await read())
      }
      return pages
    }
    const settle = () => sleep(60)

    before(async () => {
      server = await startServer()
      browser = await launchBrowser(browserPath)
      origin = 'http://127.0.0.1:' + server.address().port
      pageUrl = origin + '/index.html'
      await browser.setViewport(vp.width, vp.height, vp.mobile)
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

    test('four buttons «Undo», «Neues Spiel», «Speichern», «Laden»; «Laden» disabled at start; forced click changes nothing', async () => {
      await fresh()
      const page = await read()
      assert.equal(page.fields, 42)
      assert.deepEqual(page.buttons.map((b) => b.text), ['Undo', 'Neues Spiel', 'Speichern', 'Laden', 'Server speichern', 'Server laden'])
      assert.equal(await loadDisabled(), true)
      const before = { values: page.values, status: page.status, game: await storedGame() }
      assert.equal(await browser.evaluate(clickButton('.controls button.load', true)), 'clicked')
      await settle()
      const afterPage = await read()
      assert.deepEqual(afterPage.values, before.values)
      assert.equal(afterPage.status, before.status)
      assert.equal(await storedGame(), before.game)
      assert.equal(await snapshot(), null)
      assert.equal(await loadDisabled(), true)
      // After a move without a snapshot "Laden" stays disabled
      await play([3])
      assert.equal(await loadDisabled(), true)
    })

    test('save, later moves, reload: automatic state after the later moves is restored, not the snapshot', async () => {
      await fresh()
      await play([3, 2, 3])
      await clickSave()
      const savedPage = await read()
      const savedSnapshot = await snapshot()
      await play([4, 4, 5], 5)
      const later = await read()
      assert.notDeepEqual(later.values, savedPage.values)
      await reload()
      const reloaded = await read()
      assert.deepEqual(reloaded.values, later.values, 'automatic state restored')
      assert.equal(reloaded.status, later.status)
      assert.notDeepEqual(reloaded.values, savedPage.values, 'snapshot not restored by reload')
      assert.equal(await snapshot(), savedSnapshot)
      assert.equal(await loadDisabled(), false)
    })

    test('load restores the snapshot exactly: every cell, status, player to move and undo history', async () => {
      await fresh()
      const history = await playAndRecord([3, 2, 3, 4, 2, 5], 4)
      const savedPage = history[history.length - 1]
      assert.equal(savedPage.status, 'Rot ist am Zug')
      await clickSave()
      await settle()
      const savedSnapshot = await snapshot()
      const savedApp = JSON.parse(savedSnapshot)
      assert.equal(savedApp.stateSeq.length, 6)
      assert.equal(savedApp.state.next, 'r')
      // Later changes: moves, undo, new moves
      await play([0, 1, 6])
      await clickUndo()
      await play([6])
      assert.equal(await clickLoad(), 'clicked')
      await settle()
      const loaded = await read()
      assert.deepEqual(loaded.values, savedPage.values, 'every cell restored')
      assert.equal(loaded.status, savedPage.status, 'status and player to move restored')
      assert.equal(loaded.locked, false)
      assert.deepEqual(JSON.parse(await storedGame()), savedApp, 'loaded state written to c4game')
      assert.equal(await snapshot(), savedSnapshot)
      // Undo back through the whole snapshot history: each step equals the recorded page
      for (let i = 5; i >= 0; i--) {
        assert.equal(await undoDisabled(), false, 'undo possible at step ' + i)
        await clickUndo()
        const p = await read()
        assert.deepEqual(p.values, history[i].values, 'history step ' + i)
        assert.equal(p.status, history[i].status, 'status at history step ' + i)
      }
      assert.equal((await read()).pieces, 0)
      assert.equal(await undoDisabled(), true)
      assert.equal(await snapshot(), savedSnapshot, 'undo after load leaves the snapshot unchanged')
    })

    test('finished snapshot (win for blue): after later changes and load it comes back locked, undo unlocks', async () => {
      await fresh()
      const history = await playAndRecord(BLUE_HORIZONTAL)
      const won = history[history.length - 1]
      assert.equal(won.status, 'Blau gewinnt')
      await clickSave()
      const savedSnapshot = await snapshot()
      await clickNewGame()
      await play([2, 3, 2])
      await clickLoad()
      await settle()
      const loaded = await read()
      assert.deepEqual(loaded.values, won.values)
      assert.equal(loaded.status, 'Blau gewinnt')
      assert.equal(loaded.locked, true)
      await play([0, 4, 6], 3)
      assert.deepEqual((await read()).values, won.values, 'clicks on locked board change nothing')
      await reload()
      const afterReload = await read()
      assert.deepEqual(afterReload.values, won.values, 'loaded win survives reload')
      assert.equal(afterReload.locked, true)
      await clickUndo()
      const unlocked = await read()
      assert.equal(unlocked.locked, false)
      assert.deepEqual(unlocked.values, history[history.length - 2].values)
      assert.equal(unlocked.status, history[history.length - 2].status)
      await play([4])
      assert.equal((await read()).pieces, unlocked.pieces + 1, 'game continues after undo')
      assert.equal(await snapshot(), savedSnapshot)
    })

    test('finished snapshot (red win, vertical): locked after load, undo unlocks', async () => {
      await fresh()
      await play(RED_VERTICAL)
      const won = await read()
      assert.equal(won.status, 'Rot gewinnt')
      await clickSave()
      await play([5])
      await clickUndo()
      await clickNewGame()
      await clickLoad()
      const loaded = await read()
      assert.deepEqual(loaded.values, won.values)
      assert.equal(loaded.status, 'Rot gewinnt')
      assert.equal(loaded.locked, true)
      await clickUndo()
      assert.equal((await read()).locked, false)
    })

    test('finished snapshot (42-move draw): after later changes and load it comes back locked, undo unlocks', async () => {
      await fresh()
      const history = await playAndRecord(DRAW_42)
      const drawn = history[history.length - 1]
      assert.equal(drawn.status, 'Unentschieden')
      assert.equal(drawn.pieces, 42)
      await clickSave()
      const savedSnapshot = await snapshot()
      assert.equal(JSON.parse(savedSnapshot).stateSeq.length, 42)
      await clickNewGame()
      await play([3, 3])
      await clickUndo()
      await clickLoad()
      await settle()
      const loaded = await read()
      assert.deepEqual(loaded.values, drawn.values)
      assert.equal(loaded.status, 'Unentschieden')
      assert.equal(loaded.locked, true)
      await clickUndo()
      const unlocked = await read()
      assert.equal(unlocked.locked, false)
      assert.deepEqual(unlocked.values, history[history.length - 2].values)
      assert.equal(unlocked.pieces, 41)
      // Undo all the way back through the restored 42-entry history
      for (let i = 0; i < 41; i++) await clickUndo()
      assert.equal((await read()).pieces, 0)
      assert.equal(await undoDisabled(), true)
      assert.equal(await snapshot(), savedSnapshot)
    })

    test('snapshot taken after undo: after load, undo goes back to the states before saving', async () => {
      await fresh()
      const history = await playAndRecord([0, 1, 2, 3, 4, 5])
      await clickUndo()
      await clickUndo()
      const savedPage = await read()
      assert.deepEqual(savedPage.values, history[4].values)
      await clickSave()
      const savedSnapshot = await snapshot()
      assert.equal(JSON.parse(savedSnapshot).stateSeq.length, 4)
      await clickNewGame()
      await play([6, 6])
      await clickLoad()
      await settle()
      assert.deepEqual((await read()).values, savedPage.values)
      for (const i of [3, 2, 1, 0]) {
        await clickUndo()
        assert.deepEqual((await read()).values, history[i].values, 'undo back to state ' + i)
      }
      assert.equal(await undoDisabled(), true, 'history ends where it did before saving')
      assert.equal(await snapshot(), savedSnapshot)
    })

    test('later moves, undo, «Neues Spiel» and reload leave c4game-snapshot byte-wise unchanged', async () => {
      await fresh()
      await play([3, 3, 4, 2])
      await clickSave()
      const savedSnapshot = await snapshot()
      assert.ok(savedSnapshot)
      await play([0, 1, 2, 6], 2)
      assert.equal(await snapshot(), savedSnapshot, 'after later moves')
      await clickUndo()
      await clickUndo()
      assert.equal(await snapshot(), savedSnapshot, 'after undo')
      await clickNewGame()
      assert.equal(await snapshot(), savedSnapshot, 'after «Neues Spiel»')
      assert.equal(await loadDisabled(), false)
      await reload()
      assert.equal(await snapshot(), savedSnapshot, 'after reload')
      assert.equal((await read()).pieces, 0, 'reload shows the automatic state (new game)')
      assert.equal(await loadDisabled(), false, '«Laden» enabled after reload')
      await clickLoad()
      assert.equal((await read()).pieces, 4)
      assert.equal(await snapshot(), savedSnapshot, 'after load')
    })

    test('snapshot survives reload (persistence) and stays loadable', async () => {
      await fresh()
      await play([5, 1, 5])
      await clickSave()
      const savedSnapshot = await snapshot()
      const savedPage = await read()
      await reload()
      await reload()
      assert.equal(await snapshot(), savedSnapshot)
      assert.equal(await loadDisabled(), false)
      await clickLoad()
      assert.deepEqual((await read()).values, savedPage.values)
    })

    test('saving again replaces the snapshot with the current state incl. history', async () => {
      await fresh()
      await play([3])
      await clickSave()
      const first = await snapshot()
      await clickUndo()
      await play([4, 4, 5])
      const current = await read()
      await clickSave()
      await settle()
      const second = await snapshot()
      assert.notEqual(second, first)
      assert.equal(second, await storedGame(), 'snapshot equals current automatic state')
      assert.equal(JSON.parse(second).stateSeq.length, 3)
      await clickNewGame()
      await clickLoad()
      await settle()
      assert.deepEqual((await read()).values, current.values)
      for (let i = 0; i < 3; i++) await clickUndo()
      assert.equal((await read()).pieces, 0)
    })

    test('corrupted snapshot data + reload: no crash, «Laden» disabled, automatic state kept', async () => {
      const errorsBefore = browser.consoleErrors.length
      await fresh()
      await play([3, 2, 3, 4])
      await settle()
      const autoPage = await read()
      const autoGame = await storedGame()
      const valid = JSON.parse(autoGame)
      const badDims = structuredClone(valid)
      badDims.state.board[0] = Array(6).fill('')
      const badCell = structuredClone(valid)
      badCell.state.board[5][3] = 'x'
      const badStatus = structuredClone(valid)
      badStatus.state.status = 'won'
      badStatus.state.winner = 'r'
      const badSeq = structuredClone(valid)
      badSeq.stateSeq[1] = { ...badSeq.stateSeq[1], next: 'green' }
      const variants = ['{kaputt', '', 'null', '[]', '{}', '"text"', '   ', JSON.stringify(badDims), JSON.stringify(badCell), JSON.stringify(badStatus), JSON.stringify(badSeq)]
      for (const bad of variants) {
        await setRaw('c4game-snapshot', bad)
        await reload()
        const page = await read()
        const label = JSON.stringify(bad).slice(0, 60)
        assert.equal(page.fields, 42, 'board rendered with corrupt snapshot ' + label)
        assert.deepEqual(page.values, autoPage.values, 'automatic state kept with corrupt snapshot ' + label)
        assert.equal(page.status, autoPage.status)
        if (await loadDisabled()) {
          await browser.evaluate(clickButton('.controls button.load', true))
        } else {
          // Not expected, but if "Laden" is enabled a click must not break anything
          await clickLoad()
        }
        await settle()
        assert.deepEqual((await read()).values, autoPage.values, 'click on «Laden» changes nothing ' + label)
        assert.equal(await snapshot(), bad, 'corrupt snapshot left untouched ' + label)
        await play([6])
        assert.equal((await read()).pieces, autoPage.pieces + 1, 'playing still works ' + label)
        await clickUndo()
      }
      await sleep(100)
      assert.deepEqual(browser.consoleErrors.slice(errorsBefore), [])
    })

    test('layout: no horizontal overflow, all four buttons reachable and inside the viewport', async () => {
      await fresh()
      await play([3, 2, 3])
      await clickSave()
      for (const phase of ['mid-game', 'win']) {
        if (phase === 'win') {
          await clickNewGame()
          await play(RED_VERTICAL)
        }
        const page = await read()
        assert.ok(page.scrollWidth <= page.clientWidth, phase + ': horizontal overflow ' + page.scrollWidth + ' > ' + page.clientWidth)
        assert.equal(page.buttons.length, 6)
        for (const b of page.buttons) {
          assert.ok(b.left >= 0 && b.right <= page.clientWidth + 0.5, phase + ': button ' + b.text + ' outside viewport')
          assert.equal(b.hit, true, phase + ': button ' + b.text + ' not reachable at its center')
        }
        const rows = []
        for (const b of page.buttons) {
          const row = rows.find((r) => Math.abs(r.top - b.top) < 2)
          if (row) row.texts.push(b.text)
          else rows.push({ top: b.top, texts: [b.text] })
        }
        console.log('[layout ' + vp.label + ' ' + phase + '] button rows: ' + rows.map((r) => r.texts.join(' | ')).join('  //  '))
        if (!vp.mobile) assert.equal(rows.length, 1, 'desktop: all buttons in one row')
      }
    })

    test('no console errors and no HTTP errors', async () => {
      assert.deepEqual(browser.consoleErrors, [])
      assert.deepEqual(browser.badResponses, [])
      assert.deepEqual(browser.failedLoads, [])
    })
  })
}

describe('Snapshot edge cases – subpath /connect4/ (like GitHub Pages)', { skip: skipReason }, () => {
  let server
  let browser
  let base

  before(async () => {
    server = await startServer('/connect4/')
    browser = await launchBrowser(browserPath)
    base = 'http://127.0.0.1:' + server.address().port + '/connect4/'
    await browser.setViewport(1280, 800, false)
    await browser.open(base)
    for (let i = 0; i < 50; i++) {
      if ((await browser.evaluate("document.querySelectorAll('.board .field').length")) === 42) break
      await sleep(100)
    }
    await sleep(120)
  })

  after(async () => {
    try {
      await browser?.evaluate("localStorage.removeItem('c4game'); localStorage.removeItem('c4game-snapshot')")
    } catch {}
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise((resolve) => (server ? server.close(resolve) : resolve()))
  })

  test('save, reload and load work under /connect4/; docs link works', async () => {
    await browser.evaluate("localStorage.removeItem('c4game'); localStorage.removeItem('c4game-snapshot')")
    await browser.open(base)
    await sleep(400)
    for (const col of [3, 2, 3]) await browser.evaluate(clickColumn(col))
    const saved = await browser.evaluate(READ_PAGE)
    assert.equal(saved.buttons.length, 6)
    assert.equal(await browser.evaluate(clickButton('.controls button.save')), 'clicked')
    const snap = await browser.evaluate("localStorage.getItem('c4game-snapshot')")
    assert.ok(snap)
    await browser.evaluate(clickColumn(0))
    await browser.open(base)
    await sleep(400)
    assert.equal((await browser.evaluate(READ_PAGE)).pieces, 4, 'automatic state after reload')
    assert.equal(await browser.evaluate("localStorage.getItem('c4game-snapshot')"), snap)
    await browser.evaluate(clickButton('.controls button.load'))
    assert.deepEqual((await browser.evaluate(READ_PAGE)).values, saved.values)
    assert.equal(saved.docHref, 'docs/index.html')
    await browser.open(base + 'docs/index.html')
    await sleep(300)
    const docs = await browser.evaluate("({ title: document.title, imgs: [...document.images].map((i) => i.complete && i.naturalWidth > 0), back: document.querySelector('nav a')?.getAttribute('href') })")
    assert.equal(docs.title, 'Docs – Connect Four')
    assert.deepEqual(docs.imgs, [true, true, true])
    assert.equal(docs.back, '../index.html')
    assert.deepEqual(browser.consoleErrors, [])
    assert.deepEqual(browser.badResponses, [])
    assert.deepEqual(browser.failedLoads, [])
  })
})
