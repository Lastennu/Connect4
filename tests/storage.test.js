// Tests for step 6 (persistence in LocalStorage).
//
// Checked:
// - STORAGE_KEY
// - isValidGameState: not objects, missing fields, wrong board size,
//   invalid cell values, invalid next, invalid status/winner combinations,
//   inconsistency between board and status/winner (getStatus)
// - isValidAppState: missing state/stateSeq, stateSeq not an array, invalid
//   entry in the middle of the history, valid AppStates
// - save/load/loadOrCreateAppState: round trips (empty, running with history,
//   won, 42-move draw), undo on the loaded state, no
//   storage, throwing storage mocks, corrupted entries, no mutation

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  isValidGameState,
  isValidAppState,
  save,
  load,
  loadOrCreateAppState,
} from '../src/storage.js';
import { createAppState, playMove, undoMove, canUndo } from '../src/history.js';

/** Simple in-memory LocalStorage replacement. */
function createStorageMock(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
  };
}

/** Error with the given name, like the ones a real LocalStorage throws. */
function createError(name) {
  const error = new Error(name);
  error.name = name;
  return error;
}

const clone = (value) => structuredClone(value);

/** Plays a sequence of columns on the app state. */
function playAll(columns, appState = createAppState()) {
  return columns.reduce((current, column) => playMove(current, column), appState);
}

const winRedHorizontal = [0, 0, 1, 1, 2, 2, 3];
const winBlueHorizontal = [6, 0, 6, 1, 5, 2, 4, 3];
// Diagonal ↗, red (from tests/game.test.js)
const winRedDiag = [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3];
// Found by random search: 42 moves without a win, then the board is full.
const drawSequence = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];

const empty = () => clone(createAppState().state);
const running = () => clone(playAll([0, 1, 2, 3, 3]).state);
const wonRed = () => clone(playAll(winRedHorizontal).state);
const wonBlue = () => clone(playAll(winBlueHorizontal).state);
const draw = () => clone(playAll(drawSequence).state);

function storageWithRaw(raw) {
  return createStorageMock({ [STORAGE_KEY]: raw });
}
function storageWithApp(app) {
  return storageWithRaw(JSON.stringify(app));
}

/** Checks that load returns null and loadOrCreateAppState falls back to the start. */
function assertRejected(storage, message) {
  assert.equal(load(storage), null, message);
  assert.deepEqual(loadOrCreateAppState(storage), createAppState(), message);
}

describe('STORAGE_KEY', () => {
  test("is 'c4game'", () => {
    assert.equal(STORAGE_KEY, 'c4game');
    // Saved exactly under this key
    const storage = createStorageMock();
    save(createAppState(), storage);
    assert.deepEqual([...storage.data.keys()], ['c4game']);
  });
});

describe('isValidGameState', () => {
  test('valid states: empty, running, red win, blue win, draw', () => {
    for (const state of [empty(), running(), wonRed(), wonBlue(), clone(playAll(winRedDiag).state), draw()]) {
      assert.equal(isValidGameState(state), true, JSON.stringify(state));
    }
  });

  test('null, undefined, primitives and arrays are invalid', () => {
    for (const value of [null, undefined, 0, 1, 'r', '', true, false, [], [[]], NaN, 42n, Symbol('s'), () => {}]) {
      assert.equal(isValidGameState(value), false, String(typeof value) + ' ' + String(value));
    }
  });

  test('missing fields (board, next, status, winner) are invalid', () => {
    for (const key of ['board', 'next', 'status', 'winner']) {
      const state = running();
      delete state[key];
      assert.equal(isValidGameState(state), false, 'missing: ' + key);
    }
    // Won without a winner field
    const wonNoWinner = wonRed();
    delete wonNoWinner.winner;
    assert.equal(isValidGameState(wonNoWinner), false);
    // Empty object
    assert.equal(isValidGameState({}), false);
  });

  test('wrong number of rows or columns is invalid', () => {
    const variants = {
      '5 rows': (b) => b.slice(0, 5),
      '7 rows': (b) => [...b, Array(7).fill('')],
      '0 rows': () => [],
      '6 columns': (b) => b.map((row, i) => (i === 0 ? row.slice(0, 6) : row)),
      '8 columns': (b) => b.map((row, i) => (i === 5 ? [...row, ''] : row)),
      'rows of different lengths': (b) => b.map((row, i) => (i === 2 ? row.slice(0, 3) : row)),
      'row not an array (string)': (b) => b.map((row, i) => (i === 1 ? 'rrrrrrr' : row)),
      'row not an array (object)': (b) => b.map((row, i) => (i === 4 ? { 0: '', length: 7 } : row)),
      'row null': (b) => b.map((row, i) => (i === 3 ? null : row)),
      'board not an array': () => 'rb',
      'board null': () => null,
      'board flat': (b) => b.flat(),
    };
    for (const [name, change] of Object.entries(variants)) {
      const state = running();
      state.board = change(state.board);
      assert.equal(isValidGameState(state), false, name);
    }
  });

  test("invalid cell values ('x', '_', ' ', null, 0, true, undefined, 'R') are invalid", () => {
    for (const cell of ['x', '_', ' ', null, 0, true, undefined, 'R', 'B', false, []]) {
      for (const [row, col] of [[0, 0], [5, 6], [2, 3]]) {
        const state = empty();
        state.board[row][col] = cell;
        assert.equal(isValidGameState(state), false, 'cell ' + JSON.stringify(cell) + ' at ' + row + ',' + col);
      }
    }
    // Hole in the array (sparse): see note in the test report. Array.prototype.every
    // skips holes, so such a board in memory counts as valid.
    // Via JSON (LocalStorage) a hole can never occur, there it becomes null
    // and is rejected on load. Only documented, no test that pins down this behavior.
    const sparse = empty();
    delete sparse.board[1][1];
    const sparseValid = isValidGameState(sparse);
    assert.equal(typeof sparseValid, 'boolean');
    const storage = createStorageMock();
    if (save({ state: sparse, stateSeq: [] }, storage)) {
      // Whatever was saved must be either valid on load or cleanly rejected
      const loaded = load(storage);
      assert.ok(loaded === null || isValidGameState(loaded.state));
    }
  });

  test("invalid next ('g', '', null, undefined, 'R', 0) is invalid", () => {
    for (const next of ['g', '', null, undefined, 'R', 0, true, 'red']) {
      const state = running();
      state.next = next;
      assert.equal(isValidGameState(state), false, 'next ' + JSON.stringify(next));
    }
  });

  test('invalid status/winner combinations are invalid', () => {
    const cases = [
      ['running playing with winner r', running, { status: 'playing', winner: 'r' }],
      ['running playing with winner b', running, { status: 'playing', winner: 'b' }],
      ['won with winner null', wonRed, { status: 'won', winner: null }],
      ['won with winner g', wonRed, { status: 'won', winner: 'g' }],
      ['won with winner undefined', wonRed, { status: 'won', winner: undefined }],
      ['draw with winner b', draw, { status: 'draw', winner: 'b' }],
      ['draw with winner r', draw, { status: 'draw', winner: 'r' }],
      ['unknown status', running, { status: 'finished' }],
      ['status null', running, { status: null }],
      ['status empty', running, { status: '' }],
      ['winner without status change to empty', empty, { winner: 'r' }],
    ];
    for (const [name, make, change] of cases) {
      const state = Object.assign(make(), change);
      assert.equal(isValidGameState(state), false, name);
    }
  });

  test('inconsistency between board and status/winner according to getStatus(board)', () => {
    const cases = [];
    // status playing although 4 in a row
    cases.push(['playing although red won', { ...wonRed(), status: 'playing', winner: null }]);
    cases.push(['playing although blue won', { ...wonBlue(), status: 'playing', winner: null }]);
    cases.push(['playing although draw', { ...draw(), status: 'playing', winner: null }]);
    // status won with empty board
    cases.push(['won with empty board (r)', { ...empty(), status: 'won', winner: 'r' }]);
    cases.push(['won with empty board (b)', { ...empty(), status: 'won', winner: 'b' }]);
    cases.push(['won with running board', { ...running(), status: 'won', winner: 'r' }]);
    // status won with wrong winner
    cases.push(['won, red has won, winner b', { ...wonRed(), winner: 'b' }]);
    cases.push(['won, blue has won, winner r', { ...wonBlue(), winner: 'r' }]);
    // status draw although there are still free cells
    cases.push(['draw with free cells', { ...running(), status: 'draw', winner: null }]);
    cases.push(['draw with empty board', { ...empty(), status: 'draw', winner: null }]);
    // status draw although there is a win
    cases.push(['draw although win', { ...wonRed(), status: 'draw', winner: null }]);
    // status won although draw
    cases.push(['won although draw', { ...draw(), status: 'won', winner: 'r' }]);

    for (const [name, state] of cases) {
      assert.equal(isValidGameState(state), false, name);
    }
  });

  test('extra properties in the state don\'t affect validity', () => {
    assert.equal(isValidGameState({ ...running(), extra: 1 }), true);
  });
});

describe('isValidAppState', () => {
  test('valid AppStates: empty and filled history, win, draw', () => {
    for (const app of [createAppState(), playAll([3]), playAll([0, 1, 2, 3, 3]), playAll(winRedHorizontal), playAll(drawSequence)]) {
      assert.equal(isValidAppState(clone(app)), true);
    }
  });

  test('null, undefined, primitives and arrays are invalid', () => {
    for (const value of [null, undefined, 1, 'x', [], true]) {
      assert.equal(isValidAppState(value), false);
    }
  });

  test('missing state or stateSeq is invalid', () => {
    const app = clone(playAll([0, 1, 2]));
    assert.equal(isValidAppState({ stateSeq: app.stateSeq }), false);
    assert.equal(isValidAppState({ state: app.state }), false);
    assert.equal(isValidAppState({}), false);
    assert.equal(isValidAppState({ state: undefined, stateSeq: [] }), false);
    assert.equal(isValidAppState({ state: app.state, stateSeq: undefined }), false);
  });

  test('stateSeq not an array is invalid', () => {
    for (const seq of ['abc', {}, null, 3, true, { length: 0 }]) {
      const app = clone(playAll([0, 1, 2]));
      app.stateSeq = seq;
      assert.equal(isValidAppState(app), false, 'stateSeq ' + JSON.stringify(seq));
    }
  });

  test('invalid state is invalid, even if stateSeq is valid', () => {
    const app = clone(playAll([0, 1, 2]));
    app.state.board[0][0] = 'x';
    assert.equal(isValidAppState(app), false);
    const app2 = clone(playAll(winRedHorizontal));
    app2.state.status = 'playing';
    app2.state.winner = null;
    assert.equal(isValidAppState(app2), false);
  });

  test('an invalid entry in the middle of stateSeq is invalid (state valid)', () => {
    const corruptions = [
      ['cell value x', (s) => ({ ...s, board: s.board.map((r, i) => (i === 0 ? ['x', ...r.slice(1)] : r)) })],
      ['next g', (s) => ({ ...s, next: 'g' })],
      ['playing with winner', (s) => ({ ...s, winner: 'r' })],
      ['won with empty history entry board', (s) => ({ ...s, status: 'won', winner: 'r' })],
      ['5 rows', (s) => ({ ...s, board: s.board.slice(0, 5) })],
      ['null', () => null],
      ['Array', () => []],
      ['String', () => 'state'],
    ];
    for (const [name, corrupt] of corruptions) {
      const app = clone(playAll([0, 1, 2, 3, 3, 4]));
      assert.equal(app.stateSeq.length, 6);
      app.stateSeq[3] = corrupt(app.stateSeq[3]);
      assert.equal(isValidGameState(app.state), true);
      assert.equal(isValidAppState(app), false, name);
    }
    // Also at the start and at the end of the history
    for (const index of [0, 5]) {
      const app = clone(playAll([0, 1, 2, 3, 3, 4]));
      app.stateSeq[index] = null;
      assert.equal(isValidAppState(app), false, 'Index ' + index);
    }
  });
});

describe('round trip save/load', () => {
  const cases = {
    'empty game': [],
    'running game with multiple history': [3, 2, 3, 4, 0, 6, 6],
    'won game (red horizontal)': winRedHorizontal,
    'won game (blue horizontal)': winBlueHorizontal,
    'won game (red diagonal ↗)': winRedDiag,
    '42-move draw': drawSequence,
  };

  for (const [name, columns] of Object.entries(cases)) {
    test(name, () => {
      const app = playAll(columns);
      const storage = createStorageMock();
      assert.equal(save(app, storage), true);
      const loaded = load(storage);
      assert.deepEqual(loaded, { state: app.state, stateSeq: app.stateSeq });
      assert.equal(loaded.stateSeq.length, columns.length);
      assert.deepEqual(loadOrCreateAppState(storage), loaded);
      // Loaded state is its own copy (JSON), not the same reference
      assert.notEqual(loaded.state, app.state);
    });

    test(name + ': undo on the loaded state works step by step', () => {
      const app = playAll(columns);
      const storage = createStorageMock();
      save(app, storage);
      let loaded = load(storage);
      let original = app;
      for (let i = columns.length; i > 0; i--) {
        assert.equal(canUndo(loaded.stateSeq), true, 'canUndo before undo ' + i);
        loaded = undoMove(loaded);
        original = undoMove(original);
        assert.deepEqual(loaded, { state: original.state, stateSeq: original.stateSeq }, 'after undo to ' + (i - 1));
        assert.equal(loaded.state.status, 'playing');
        // The state after undo can be saved and loaded again
        assert.equal(save(loaded, storage), true);
        assert.deepEqual(load(storage), loaded);
      }
      assert.equal(canUndo(loaded.stateSeq), false);
      assert.deepEqual(loaded, createAppState());
      // Another undo is a no-op
      assert.equal(undoMove(loaded), loaded);
      // After undo a move is possible again
      const moved = playMove(load(storage), 3);
      assert.equal(moved.stateSeq.length, 1);
    });
  }

  test('doesn\'t change the given app state on save (incl. frozen state)', () => {
    for (const columns of [[], [0, 1, 2], winRedHorizontal, drawSequence]) {
      const app = clone(playAll(columns));
      const before = clone(app);
      const refs = { app, state: app.state, board: app.state.board, seq: app.stateSeq };
      save(app, createStorageMock());
      assert.deepEqual(app, before);
      assert.equal(app.state, refs.state);
      assert.equal(app.state.board, refs.board);
      assert.equal(app.stateSeq, refs.seq);
    }
    const frozen = playAll([0, 1]);
    frozen.state.board.forEach(Object.freeze);
    Object.freeze(frozen.state.board);
    Object.freeze(frozen.state);
    frozen.stateSeq.forEach((s) => {
      s.board.forEach(Object.freeze);
      Object.freeze(s.board);
      Object.freeze(s);
    });
    Object.freeze(frozen.stateSeq);
    Object.freeze(frozen);
    assert.equal(save(frozen, createStorageMock()), true);
  });

  test('saves only state and stateSeq, no extra properties', () => {
    const storage = createStorageMock();
    save({ ...createAppState(), extra: 1 }, storage);
    assert.deepEqual(Object.keys(JSON.parse(storage.data.get('c4game'))).sort(), ['state', 'stateSeq']);
  });

  test('invalid app state: save returns false and doesn\'t overwrite the storage', () => {
    const storage = createStorageMock();
    const good = playAll([0, 1]);
    assert.equal(save(good, storage), true);
    const stored = storage.data.get('c4game');

    const invalid = clone(good);
    invalid.state.board[0][0] = 'x';
    for (const app of [invalid, null, undefined, {}, { state: good.state }]) {
      assert.equal(save(app, storage), false);
      assert.equal(storage.data.get('c4game'), stored);
    }
  });
});

describe('no storage', () => {
  test('storage = null: save false, load null, loadOrCreateAppState fresh', () => {
    assert.equal(save(createAppState(), null), false);
    assert.equal(load(null), null);
    assert.deepEqual(loadOrCreateAppState(null), createAppState());
  });

  test('storage = undefined: default storage (not available in Node), clean fallback', () => {
    // undefined triggers the default parameter getDefaultStorage()
    assert.equal(typeof globalThis.localStorage, 'undefined');
    assert.equal(save(createAppState(), undefined), false);
    assert.equal(load(undefined), null);
    assert.deepEqual(loadOrCreateAppState(undefined), createAppState());
    assert.equal(save(createAppState()), false);
    assert.equal(load(), null);
    assert.deepEqual(loadOrCreateAppState(), createAppState());
  });

  test('globalThis.localStorage throws on access (SecurityError): no crash', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw createError('SecurityError');
      },
    });
    try {
      assert.equal(save(createAppState()), false);
      assert.equal(load(), null);
      assert.deepEqual(loadOrCreateAppState(), createAppState());
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else delete globalThis.localStorage;
    }
    assert.equal(Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), descriptor);
  });

  test('globalThis.localStorage is a real mock: default storage is used', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const mock = createStorageMock();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: mock });
    try {
      const app = playAll([0, 1, 2]);
      assert.equal(save(app), true);
      assert.ok(mock.data.has('c4game'));
      assert.deepEqual(load(), { state: app.state, stateSeq: app.stateSeq });
      assert.deepEqual(loadOrCreateAppState(), load());
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else delete globalThis.localStorage;
    }
  });
});

describe('throwing storage mocks', () => {
  test('setItem throws QuotaExceededError or SecurityError: save returns false, no crash', () => {
    for (const name of ['QuotaExceededError', 'SecurityError']) {
      const storage = {
        getItem: () => null,
        setItem: () => {
          throw createError(name);
        },
      };
      assert.doesNotThrow(() => save(playAll([0, 1]), storage));
      assert.equal(save(playAll([0, 1]), storage), false);
    }
  });

  test('getItem throws SecurityError: load null, loadOrCreateAppState fresh, no crash', () => {
    const data = new Map();
    const storage = {
      getItem: () => {
        throw createError('SecurityError');
      },
      setItem: (k, v) => data.set(k, v),
    };
    assert.doesNotThrow(() => load(storage));
    assert.equal(load(storage), null);
    assert.doesNotThrow(() => loadOrCreateAppState(storage));
    assert.deepEqual(loadOrCreateAppState(storage), createAppState());
    // Saving still works
    assert.equal(save(createAppState(), storage), true);
  });

  test('setItem only throws on the second call: old entry stays, then fallback on load', () => {
    let calls = 0;
    const data = new Map();
    const storage = {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => {
        if (++calls > 1) throw createError('QuotaExceededError');
        data.set(k, v);
      },
    };
    const app = playAll([0, 1]);
    assert.equal(save(app, storage), true);
    assert.equal(save(playAll([0, 1, 2]), storage), false);
    assert.deepEqual(load(storage), { state: app.state, stateSeq: app.stateSeq });
  });

  test('storage without setItem or getItem', () => {
    assert.equal(save(createAppState(), { getItem: () => null }), false);
    assert.equal(load({ setItem: () => {} }), null);
    assert.deepEqual(loadOrCreateAppState({ setItem: () => {} }), createAppState());
  });
});

describe('corrupted entries', () => {
  test('broken JSON, "", "null", "{}", "[]", primitives', () => {
    for (const raw of ['{kaputt', '{', 'undefined', '', ' ', 'null', '{}', '[]', '42', '"text"', 'true', '{"state":', '[1,2,3]']) {
      assertRejected(storageWithRaw(raw), 'raw ' + JSON.stringify(raw));
    }
  });

  test('missing key', () => {
    assertRejected(createStorageMock());
  });

  test('valid JSON with invalid structure', () => {
    const base = () => clone(playAll([0, 1, 2]));
    const variants = [];
    variants.push({ state: base().state });
    variants.push({ stateSeq: [] });
    variants.push([base()]);
    const manipulated = base();
    manipulated.state.board[3][3] = '_';
    variants.push(manipulated);
    const inconsistent = base();
    inconsistent.state.status = 'draw';
    variants.push(inconsistent);
    const seqBad = base();
    seqBad.stateSeq[1] = { ...seqBad.stateSeq[1], next: '' };
    variants.push(seqBad);
    const seqNull = base();
    seqNull.stateSeq = [null];
    variants.push(seqNull);
    const wonBad = clone(playAll(winRedHorizontal));
    wonBad.state.winner = 'b';
    variants.push(wonBad);
    for (const app of variants) assertRejected(storageWithApp(app));
  });

  test('after a corrupted entry, saving and loading works again', () => {
    const storage = storageWithRaw('{kaputt');
    assert.equal(load(storage), null);
    const app = playAll([2, 3]);
    assert.equal(save(app, storage), true);
    assert.deepEqual(load(storage), { state: app.state, stateSeq: app.stateSeq });
  });
});
