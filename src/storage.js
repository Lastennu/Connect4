/**
 * Persistence of the app state in LocalStorage with validation.
 *
 * A JSON object { state, stateSeq } (AppState from history.js) is stored
 * under the key STORAGE_KEY. When loading, the data is checked strictly;
 * invalid, foreign or corrupted data gives null so the app can fall back
 * to the initial state.
 *
 * All functions have no side effects apart from writing to the given
 * storage, and they don't throw errors to the outside.
 */

import { ROWS, COLS, getStatus } from './game.js';
import { createAppState } from './history.js';

/** Key in LocalStorage. */
export const STORAGE_KEY = 'c4game';

/** Allowed cell values of the board. */
const VALID_CELLS = new Set(['', 'r', 'b']);

/** Allowed players. */
const VALID_PLAYERS = new Set(['r', 'b']);

/** Allowed status values. */
const VALID_STATUSES = new Set(['playing', 'won', 'draw']);

/**
 * Checks whether value is an object that is not an array and not null.
 * @param {*} value
 * @returns {boolean}
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks whether board is a ROWS×COLS array containing only '', 'r' or 'b'.
 * @param {*} board
 * @returns {boolean}
 */
function isValidBoard(board) {
  if (!Array.isArray(board) || board.length !== ROWS) return false;
  return board.every(
    (row) => Array.isArray(row) && row.length === COLS && row.every((cell) => VALID_CELLS.has(cell)),
  );
}

/**
 * Checks a game state (GameState) strictly for structure and consistency.
 * status and winner must match the actual board (getStatus).
 *
 * @param {*} state
 * @returns {boolean}
 */
export function isValidGameState(state) {
  if (!isObject(state)) return false;
  if (!isValidBoard(state.board)) return false;
  if (!VALID_PLAYERS.has(state.next)) return false;
  if (!VALID_STATUSES.has(state.status)) return false;

  if (state.status === 'won') {
    if (!VALID_PLAYERS.has(state.winner)) return false;
  } else if (state.winner !== null) {
    return false;
  }

  const expected = getStatus(state.board);
  return expected.status === state.status && expected.winner === state.winner;
}

/**
 * Checks an app state { state, stateSeq } strictly.
 * @param {*} appState
 * @returns {boolean}
 */
export function isValidAppState(appState) {
  if (!isObject(appState)) return false;
  if (!isValidGameState(appState.state)) return false;
  return Array.isArray(appState.stateSeq) && appState.stateSeq.every(isValidGameState);
}

/**
 * Returns the browser's LocalStorage or null if it isn't available
 * (e.g. in Node or on a SecurityError).
 * @returns {Storage|null}
 */
function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Saves the app state to the storage.
 *
 * @param {{state: Object, stateSeq: Object[]}} appState
 * @param {Storage|null} storage storage with setItem (default: LocalStorage)
 * @returns {boolean} true on success, false for an invalid state, missing storage or an error
 */
export function save(appState, storage = getDefaultStorage()) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  if (!isValidAppState(appState)) return false;
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: appState.state, stateSeq: appState.stateSeq }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the app state from the storage.
 *
 * @param {Storage|null} storage storage with getItem (default: LocalStorage)
 * @returns {{state: Object, stateSeq: Object[]}|null} valid app state or null
 */
export function load(storage = getDefaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw);
    if (!isValidAppState(parsed)) return null;
    return { state: parsed.state, stateSeq: parsed.stateSeq };
  } catch {
    return null;
  }
}

/**
 * Loads the saved app state or creates a new initial state.
 * @param {Storage|null} storage storage with getItem (default: LocalStorage)
 * @returns {{state: Object, stateSeq: Object[]}}
 */
export function loadOrCreateAppState(storage = getDefaultStorage()) {
  return load(storage) ?? createAppState();
}

/** Key of the manually saved snapshot (buttons "Speichern"/"Laden"). */
export const SNAPSHOT_KEY = 'c4game-snapshot';

/**
 * Saves the app state as a snapshot under SNAPSHOT_KEY.
 * The automatic save under STORAGE_KEY is not touched. Uses the same
 * validation and try/catch behaviour as save().
 *
 * @param {{state: Object, stateSeq: Object[]}} appState
 * @param {Storage|null} storage storage with setItem (default: LocalStorage)
 * @returns {boolean} true on success, false for an invalid state, missing storage or an error
 */
export function saveSnapshot(appState, storage = getDefaultStorage()) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  if (!isValidAppState(appState)) return false;
  try {
    storage.setItem(
      SNAPSHOT_KEY,
      JSON.stringify({ state: appState.state, stateSeq: appState.stateSeq }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the snapshot from SNAPSHOT_KEY.
 * A won or draw snapshot is returned exactly as saved (status and winner
 * unchanged). STORAGE_KEY is neither read nor changed.
 *
 * @param {Storage|null} storage storage with getItem (default: LocalStorage)
 * @returns {{state: Object, stateSeq: Object[]}|null} valid snapshot or null
 */
export function loadSnapshot(storage = getDefaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(SNAPSHOT_KEY);
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw);
    if (!isValidAppState(parsed)) return null;
    return { state: parsed.state, stateSeq: parsed.stateSeq };
  } catch {
    return null;
  }
}

/**
 * Checks whether a valid snapshot is stored (e.g. to enable the "Laden" button).
 * @param {Storage|null} storage storage with getItem (default: LocalStorage)
 * @returns {boolean} true only if loadSnapshot returns a valid snapshot
 */
export function hasSnapshot(storage = getDefaultStorage()) {
  return loadSnapshot(storage) !== null;
}
