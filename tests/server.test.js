import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from '../server.js'
import { createAppState, playMove } from '../src/history.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function close(server) {
  server.closeAllConnections?.()
  return new Promise((resolve) => server.close(resolve))
}

/** @param {string} html */
function injectedGame(html) {
  const match = html.match(
    /window\.__C4_SERVER__ = true; window\.__C4_SERVER_GAME__ = ([\s\S]*?);<\/script>/,
  )
  assert.ok(match, 'page is missing the server variable')
  return JSON.parse(match[1])
}

/**
 * @param {string} base
 * @param {Object} appState
 * @param {string} [pathName]
 */
async function postGame(base, appState, pathName = '/') {
  const response = await fetch(base + pathName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ game: JSON.stringify(appState) }),
    redirect: 'manual',
  })
  return response
}

describe('local server variable', () => {
  /** @type {import('node:http').Server} */
  let server
  let base

  before(async () => {
    server = createServer()
    base = 'http://127.0.0.1:' + (await listen(server))
  })

  after(async () => {
    await close(server)
  })

  test('the page starts with an empty server variable and the file on disk has none', async () => {
    const disk = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8')
    assert.equal(disk.includes('__C4_SERVER__'), false)
    const html = await (await fetch(base + '/')).text()
    assert.equal(injectedGame(html), null)
    assert.match(html, /src="src\/app\.jsx"/)
  })

  test('a form post stores the game in the process variable, including undo history', async () => {
    const played = playMove(playMove(createAppState(), 3), 1)
    const posted = await postGame(base, played)
    assert.equal(posted.status, 303)
    assert.equal(posted.headers.get('location'), '/')
    const html = await (await fetch(base + '/index.html')).text()
    assert.deepEqual(injectedGame(html), { state: played.state, stateSeq: played.stateSeq })
    assert.equal(fs.existsSync(path.join(projectRoot, 'data', 'game.json')), false)
  })

  test('saving again replaces the variable', async () => {
    const next = playMove(createAppState(), 6)
    assert.equal((await postGame(base, next, '/index.html')).headers.get('location'), '/index.html')
    const html = await (await fetch(base + '/')).text()
    assert.deepEqual(injectedGame(html).state.next, next.state.next)
    assert.equal(injectedGame(html).state.board[5][6], 'r')
    assert.equal(injectedGame(html).stateSeq.length, 1)
  })

  test('an invalid post leaves the stored variable unchanged', async () => {
    const before = injectedGame(await (await fetch(base + '/')).text())
    const response = await fetch(base + '/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ game: '{"state":{},"stateSeq":[]}' }),
      redirect: 'manual',
    })
    assert.equal(response.status, 303)
    assert.deepEqual(injectedGame(await (await fetch(base + '/')).text()), before)
  })

  test('there is no game API; another path does not change the variable', async () => {
    const before = injectedGame(await (await fetch(base + '/')).text())
    const missing = await fetch(base + '/api/state')
    assert.equal(missing.status, 404)
    const ignored = await fetch(base + '/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createAppState()),
    })
    assert.equal(ignored.status, 405)
    assert.deepEqual(injectedGame(await (await fetch(base + '/')).text()), before)
  })

  test('a second process has its own variable', async () => {
    const other = createServer()
    const otherBase = 'http://127.0.0.1:' + (await listen(other))
    try {
      assert.equal(injectedGame(await (await fetch(otherBase + '/')).text()), null)
      assert.notEqual(injectedGame(await (await fetch(base + '/')).text()), null)
    } finally {
      await close(other)
    }
  })

  test('docs stay a normal file, without the server variable', async () => {
    const html = await (await fetch(base + '/docs/index.html')).text()
    assert.equal(html.includes('__C4_SERVER__'), false)
    assert.match(html, /Connect Four/)
  })
})

describe('local server variable rejects a body that is too large', () => {
  test('413 and the previous variable stays empty', async () => {
    const server = createServer({ bodyLimit: 32 })
    const base = 'http://127.0.0.1:' + (await listen(server))
    try {
      const response = await fetch(base + '/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'game=' + 'x'.repeat(80),
      })
      assert.equal(response.status, 413)
      assert.equal(injectedGame(await (await fetch(base + '/')).text()), null)
    } finally {
      await close(server)
    }
  })
})

describe('local server variable stays inside the project directory', () => {
  test('an encoded parent path is refused', async () => {
    const secretPath = path.join(os.tmpdir(), 'c4-server-secret.txt')
    fs.writeFileSync(secretPath, 'c4-secret-marker')
    const server = createServer()
    const base = 'http://127.0.0.1:' + (await listen(server))
    try {
      const response = await fetch(base + '/%2e%2e%2f' + path.basename(secretPath))
      const body = await response.text()
      assert.notEqual(response.status, 200)
      assert.equal(body.includes('c4-secret-marker'), false)
    } finally {
      await close(server)
      fs.rmSync(secretPath, { force: true })
    }
  })
})
