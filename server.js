/**
 * Local game process for "Server speichern" / "Server laden".
 *
 * The saved game lives in the variable savedGame of this process.
 * Nothing is written to disk and there is no API.
 *
 * "Server speichern" submits the page (a normal form post). This process
 * assigns savedGame and sends the page again. The page carries the variable
 * in a small inline script. "Server laden" reads that variable in the
 * browser and does not contact this process.
 *
 * GitHub Pages and a static file server never run this file, so they never
 * set the variable and both buttons stay off.
 *
 *   npm start
 *   http://127.0.0.1:3000
 */

import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isValidAppState } from './src/storage.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

const GAME_MARKER = '<div id="root"></div>'
const DEFAULT_BODY_LIMIT = 1_000_000

/**
 * @param {{ rootDir?: string, bodyLimit?: number }} [options]
 * @returns {http.Server}
 */
export function createServer(options = {}) {
  const rootDir = options.rootDir ?? projectRoot
  const bodyLimit = options.bodyLimit ?? DEFAULT_BODY_LIMIT
  /** @type {{state: Object, stateSeq: Object[]}|null} */
  let savedGame = null

  return http.createServer((req, res) => {
    handle(req, res, {
      rootDir,
      bodyLimit,
      readGame: () => savedGame,
      writeGame: (game) => {
        savedGame = game
      },
    }).catch((error) => {
      if (res.headersSent || res.writableEnded) return
      const status = Number.isInteger(error?.status) ? error.status : 500
      if (status === 500) console.error(error)
      const message = status === 500 ? 'Internal error' : error.message
      sendText(res, status, message, 'text/plain; charset=utf-8')
    })
  })
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{rootDir: string, bodyLimit: number, readGame: Function, writeGame: Function}} ctx
 */
async function handle(req, res, ctx) {
  const pathname = requestPath(req)

  if (req.method === 'POST' && isGamePath(pathname)) {
    await rememberGame(req, res, ctx, pathname)
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method not allowed', 'text/plain; charset=utf-8')
    return
  }

  let lookup = pathname
  if (lookup.endsWith('/')) lookup += 'index.html'
  const file = resolveStatic(ctx.rootDir, lookup)
  if (!file) {
    sendText(res, 403, 'Forbidden', 'text/plain; charset=utf-8')
    return
  }

  let data
  try {
    data = await fs.readFile(file)
  } catch {
    sendText(res, 404, 'Not found', 'text/plain; charset=utf-8')
    return
  }

  if (isGamePage(ctx.rootDir, file)) {
    const page = data
      .toString('utf8')
      .replace(GAME_MARKER, serverScript(ctx.readGame()) + '\n  ' + GAME_MARKER)
    sendText(res, 200, page, 'text/html; charset=utf-8')
    return
  }

  sendBuffer(res, 200, data, MIME[path.extname(file)] ?? 'application/octet-stream')
}

/**
 * Assigns savedGame from the form field "game", then shows the page again.
 * An invalid body leaves the previous variable as it is.
 *
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{bodyLimit: number, writeGame: Function}} ctx
 * @param {string} pathname
 */
async function rememberGame(req, res, ctx, pathname) {
  const raw = await readBody(req, ctx.bodyLimit)
  const encoded = new URLSearchParams(raw).get('game')
  if (encoded != null) {
    try {
      const parsed = JSON.parse(encoded)
      if (isValidAppState(parsed)) ctx.writeGame({ state: parsed.state, stateSeq: parsed.stateSeq })
    } catch {
      // Keep the variable that is already stored.
    }
  }
  res.writeHead(303, {
    Location: pathname === '/index.html' ? '/index.html' : '/',
    'Cache-Control': 'no-store',
  })
  res.end()
}

/**
 * Inline script that copies the process variable into the page.
 * "Server laden" reads window.__C4_SERVER_GAME__ and does not call back here.
 *
 * @param {{state: Object, stateSeq: Object[]}|null} savedGame
 * @returns {string}
 */
function serverScript(savedGame) {
  const literal =
    savedGame == null
      ? 'null'
      : JSON.stringify(savedGame)
          .replace(/</g, '\\u003c')
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029')
  return `<script>window.__C4_SERVER__ = true; window.__C4_SERVER_GAME__ = ${literal};</script>`
}

/**
 * @param {http.IncomingMessage} req
 * @returns {string}
 */
function requestPath(req) {
  return new URL(req.url ?? '/', 'http://127.0.0.1').pathname
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
function isGamePath(pathname) {
  return pathname === '/' || pathname === '/index.html'
}

/**
 * @param {string} rootDir
 * @param {string} file
 * @returns {boolean}
 */
function isGamePage(rootDir, file) {
  const expected = path.resolve(rootDir, 'index.html')
  if (process.platform === 'win32') return file.toLowerCase() === expected.toLowerCase()
  return file === expected
}

/**
 * @param {string} rootDir
 * @param {string} pathname
 * @returns {string|null}
 */
function resolveStatic(rootDir, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null
  const parts = decoded.split('/')
  if (parts.some((part) => part === '..')) return null
  const safeParts = parts.filter((part) => part.length > 0 && part !== '.')
  if (safeParts.length === 0) return null
  const file = path.resolve(rootDir, ...safeParts)
  const relative = path.relative(rootDir, file)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return file
}

/**
 * @param {http.IncomingMessage} req
 * @param {number} limit
 * @returns {Promise<string>}
 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const ok = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        const error = new Error('Payload too large')
        error.status = 413
        fail(error)
        req.pause()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')))
    req.on('error', fail)
  })
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} body
 * @param {string} contentType
 */
function sendText(res, status, body, contentType) {
  sendBuffer(res, status, Buffer.from(body), contentType)
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {Buffer} body
 * @param {string} contentType
 */
function sendBuffer(res, status, body, contentType) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
  })
  res.end(body)
}

/**
 * @returns {boolean}
 */
function startedDirectly() {
  const entry = process.argv[1]
  if (!entry) return false
  const self = path.resolve(fileURLToPath(import.meta.url))
  const invoked = path.resolve(entry)
  if (process.platform === 'win32') return self.toLowerCase() === invoked.toLowerCase()
  return self === invoked
}

if (startedDirectly()) {
  const port = Number(process.env.PORT) || 3000
  const host = process.env.HOST || '127.0.0.1'
  const server = createServer()
  server.listen(port, host, () => {
    const address = server.address()
    const shownHost = address && typeof address === 'object' ? address.address : host
    const shownPort = address && typeof address === 'object' ? address.port : port
    console.log(`Connect Four: http://${shownHost}:${shownPort}`)
  })
}
