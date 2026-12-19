// Unit tests for the snapshot (buttons "Speichern"/"Laden", key c4game-snapshot):
// - separate keys, byte-wise independence of snapshot and automatic save
// - round trip including undo history (after undo, won, draw, empty history)
// - missing snapshot, empty string, JSON primitives
// - invalid snapshot data: wrong dimensions, invalid cells, inconsistent status,
//   invalid stateSeq entry (wrong dimensions, invalid cell, inconsistent status)
// - hasSnapshot
// - missing or throwing storage (QuotaExceededError / SecurityError)
// - no mutation of inputs and independence of the returned objects

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  SNAPSHOT_KEY,
  save,
  load,
  saveSnapshot,
  loadSnapshot,
  hasSnapshot,
} from '../src/storage.js';
import { createAppState, playMove, undoMove, resetGame } from '../src/history.js';

/** Simple in-memory LocalStorage replacement that records every write. */
function createStorageMock(initial = {}) {
  const data = new Map(Object.entries(initial));
  const writes = [];
  return {
    data,
    writes,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      writes.push(key);
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function namedError(name) {
  const error = new Error(name);
  error.name = name;
  return error;
}

/** Storage whose setItem and/or getItem throw the given error. */
function createPartlyThrowingStorage(name, { failSet = false, failGet = false }, initial = {}) {
  const base = createStorageMock(initial);
  return {
    data: base.data,
    getItem(key) {
      if (failGet) throw namedError(name);
      return base.getItem(key);
    },
    setItem(key, value) {
      if (failSet) throw namedError(name);
      base.setItem(key, value);
    },
  };
}

const clone = (value) => structuredClone(value);

function playAll(columns, appState = createAppState()) {
  return columns.reduce((current, column) => playMove(current, column), appState);
}

const RED_HORIZONTAL = [0, 0, 1, 1, 2, 2, 3];
const BLUE_HORIZONTAL = [6, 0, 6, 1, 5, 2, 4, 3];
// 42 moves, no four in a row
const DRAW_SEQUENCE = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];

const storageWithSnapshotRaw = (raw) => createStorageMock({ [SNAPSHOT_KEY]: raw });
const storageWithSnapshot = (app) => storageWithSnapshotRaw(JSON.stringify(app));
const plain = (app) => ({ state: app.state, stateSeq: app.stateSeq });

describe('keys and independence', () => {
  test('SNAPSHOT_KEY is c4game-snapshot, STORAGE_KEY is c4game', () => {
    assert.equal(SNAPSHOT_KEY, 'c4game-snapshot');
    assert.equal(STORAGE_KEY, 'c4game');
  });

  test('saveSnapshot writes only SNAPSHOT_KEY, save writes only STORAGE_KEY', () => {
    const storage = createStorageMock();
    saveSnapshot(playAll([3, 3]), storage);
    assert.deepEqual(storage.writes, [SNAPSHOT_KEY]);
    save(playAll([1]), storage);
    assert.deepEqual(storage.writes, [SNAPSHOT_KEY, STORAGE_KEY]);
    assert.deepEqual([...storage.data.keys()].sort(), ['c4game', 'c4game-snapshot']);
  });

  test('save, undo and reset of the automatic state leave the snapshot byte-wise unchanged', () => {
    const storage = createStorageMock();
    let app = playAll([3, 2, 3, 4]);
    saveSnapshot(app, storage);
    const snapshotRaw = storage.data.get(SNAPSHOT_KEY);
    app = playAll([0, 1], app);
    save(app, storage);
    app = undoMove(app);
    save(app, storage);
    app = resetGame();
    save(app, storage);
    assert.equal(storage.data.get(SNAPSHOT_KEY), snapshotRaw);
  });

  test('saveSnapshot does not change a corrupted c4game entry', () => {
    const storage = createStorageMock({ [STORAGE_KEY]: '{broken' });
    assert.equal(saveSnapshot(playAll([2]), storage), true);
    assert.equal(storage.data.get(STORAGE_KEY), '{broken');
  });

  test('a corrupted snapshot does not affect the automatic state', () => {
    const storage = createStorageMock({ [SNAPSHOT_KEY]: '{broken' });
    const auto = playAll([0, 1]);
    save(auto, storage);
    assert.equal(loadSnapshot(storage), null);
    assert.deepEqual(load(storage), plain(auto));
  });

  test('saving again replaces the snapshot byte-wise with the current state', () => {
    const storage = createStorageMock();
    const first = playAll([3]);
    saveSnapshot(first, storage);
    const second = playAll([3, 4, 4]);
    assert.equal(saveSnapshot(second, storage), true);
    assert.equal(storage.data.get(SNAPSHOT_KEY), JSON.stringify(plain(second)));
    assert.deepEqual(loadSnapshot(storage), plain(second));
  });

  test('stores only state and stateSeq', () => {
    const storage = createStorageMock();
    saveSnapshot({ ...playAll([0, 1]), extra: 1 }, storage);
    assert.deepEqual(Object.keys(JSON.parse(storage.data.get(SNAPSHOT_KEY))).sort(), ['state', 'stateSeq']);
  });
});

describe('saveSnapshot: invalid app state', () => {
  test('returns false and does not overwrite an existing snapshot', () => {
    const storage = createStorageMock();
    const good = playAll([0, 1]);
    assert.equal(saveSnapshot(good, storage), true);
    const stored = storage.data.get(SNAPSHOT_KEY);

    const invalid = clone(good);
    invalid.state.board[0][0] = 'x';
    const badNext = clone(playAll([3]));
    badNext.state.next = 'x';
    for (const app of [invalid, badNext, null, undefined, {}, { state: good.state }]) {
      assert.equal(saveSnapshot(app, storage), false);
      assert.equal(storage.data.get(SNAPSHOT_KEY), stored);
    }
  });
});

describe('round trip including undo history', () => {
  test('snapshot taken after undo keeps the shortened history', () => {
    const storage = createStorageMock();
    const app = undoMove(undoMove(playAll([0, 1, 2, 3, 4])));
    assert.equal(app.stateSeq.length, 3);
    saveSnapshot(app, storage);
    const loaded = loadSnapshot(storage);
    assert.deepEqual(loaded, plain(app));
    assert.equal(loaded.stateSeq.length, 3);
  });

  test('undoing the whole loaded history gives back every earlier state exactly', () => {
    const storage = createStorageMock();
    const moves = [3, 2, 3, 4, 0, 6];
    const states = [];
    let app = createAppState();
    for (const col of moves) {
      states.push(app.state);
      app = playMove(app, col);
    }
    saveSnapshot(app, storage);
    let loaded = loadSnapshot(storage);
    for (let i = moves.length - 1; i >= 0; i--) {
      loaded = undoMove(loaded);
      assert.deepEqual(loaded.state, states[i], 'state after undo step ' + (moves.length - i));
    }
    assert.deepEqual(loaded.stateSeq, []);
  });

  test('won (red and blue) and draw snapshots keep status, winner and full history', () => {
    const red = playAll(RED_HORIZONTAL);
    assert.equal(red.state.winner, 'r');
    const blue = playAll(BLUE_HORIZONTAL);
    assert.equal(blue.state.winner, 'b');
    const draw = playAll(DRAW_SEQUENCE);
    assert.equal(draw.state.status, 'draw');
    for (const app of [red, blue, draw]) {
      const storage = createStorageMock();
      saveSnapshot(app, storage);
      const loaded = loadSnapshot(storage);
      assert.deepEqual(loaded, plain(app));
      assert.equal(loaded.stateSeq.length, app.stateSeq.length);
    }
    assert.equal(draw.stateSeq.length, 42);
  });

  test('undo on a loaded won snapshot makes the game playable again', () => {
    const storage = createStorageMock();
    saveSnapshot(playAll(RED_HORIZONTAL), storage);
    const undone = undoMove(loadSnapshot(storage));
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    const moved = playMove(undone, 5);
    assert.notEqual(moved, undone);
    assert.equal(moved.state.board[5][5], 'r');
  });

  test('initial state (empty board, empty history) is a valid snapshot', () => {
    const storage = createStorageMock();
    assert.equal(saveSnapshot(createAppState(), storage), true);
    assert.deepEqual(loadSnapshot(storage), plain(createAppState()));
    assert.equal(hasSnapshot(storage), true);
  });

  test('snapshot survives "closing": a new storage object with the same data loads it', () => {
    const storage = createStorageMock();
    const app = playAll([5, 5, 2]);
    saveSnapshot(app, storage);
    const reopened = createStorageMock(Object.fromEntries(storage.data));
    assert.deepEqual(loadSnapshot(reopened), plain(app));
    assert.equal(hasSnapshot(reopened), true);
  });
});

describe('missing or invalid snapshot data gives null', () => {
  const invalidRaw = {
    'missing key': undefined,
    'empty string': '',
    'only whitespace': '   ',
    'broken JSON': '{"state":',
    'JSON null': 'null',
    'JSON number': '7',
    'JSON boolean': 'true',
    'JSON string': '"c4game"',
    'empty array': '[]',
    'array with valid app state': null,
    'empty object': '{}',
    'state only': null,
    'undefined literal': 'undefined',
  };

  test('missing key, empty string and JSON primitives', () => {
    const valid = plain(playAll([1, 2]));
    invalidRaw['array with valid app state'] = JSON.stringify([valid]);
    invalidRaw['state only'] = JSON.stringify(valid.state);
    for (const [name, raw] of Object.entries(invalidRaw)) {
      const storage = raw === undefined ? createStorageMock() : storageWithSnapshotRaw(raw);
      assert.equal(loadSnapshot(storage), null, name);
      assert.equal(hasSnapshot(storage), false, name);
    }
  });

  test('wrong dimensions of the current board', () => {
    const variants = [];
    const a = clone(playAll([0]));
    a.state.board = [];
    variants.push(a);
    const b = clone(playAll([0]));
    b.state.board[5] = b.state.board[5].slice(0, 6);
    variants.push(b);
    const c = clone(playAll([0]));
    c.state.board = {};
    variants.push(c);
    const d = clone(playAll([0]));
    delete d.state.board;
    variants.push(d);
    for (const app of variants) {
      assert.equal(loadSnapshot(storageWithSnapshot(app)), null);
      assert.equal(hasSnapshot(storageWithSnapshot(app)), false);
    }
  });

  test('invalid cell values in the current board (uppercase, space, undefined via JSON)', () => {
    for (const cell of ['R', 'B', ' ', '_', 'x', 0]) {
      const app = clone(playAll([2, 3]));
      app.state.board[4][2] = cell;
      assert.equal(loadSnapshot(storageWithSnapshot(app)), null, JSON.stringify(cell));
    }
    const app = clone(playAll([2, 3]));
    app.state.board[4][2] = null;
    const raw = JSON.stringify(app).replace('null', 'true');
    assert.equal(loadSnapshot(storageWithSnapshotRaw(raw)), null);
  });

  test('inconsistent status, winner or next', () => {
    const fakeDraw = clone(playAll([0, 1]));
    fakeDraw.state.status = 'draw';
    const unknown = clone(playAll([0, 1]));
    unknown.state.status = 'finished';
    const noWinner = clone(playAll(RED_HORIZONTAL));
    delete noWinner.state.winner;
    const wonWithNull = clone(playAll(RED_HORIZONTAL));
    wonWithNull.state.winner = null;
    const emptyWon = clone(createAppState());
    emptyWon.state.status = 'won';
    emptyWon.state.winner = 'r';
    const wonPlaying = clone(playAll(RED_HORIZONTAL));
    wonPlaying.state.status = 'playing';
    wonPlaying.state.winner = null;
    const wrongWinner = clone(playAll(RED_HORIZONTAL));
    wrongWinner.state.winner = 'b';
    const badNext = clone(playAll([0]));
    badNext.state.next = 'x';
    for (const app of [fakeDraw, unknown, noWinner, wonWithNull, emptyWon, wonPlaying, wrongWinner, badNext]) {
      assert.equal(loadSnapshot(storageWithSnapshot(app)), null);
      assert.equal(hasSnapshot(storageWithSnapshot(app)), false);
    }
  });

  test('invalid stateSeq: wrong dimensions, invalid cell, inconsistent status, not an array, missing', () => {
    const dims = clone(playAll([0, 1, 2]));
    dims.stateSeq[0].board = dims.stateSeq[0].board.slice(1);
    const cell = clone(playAll([0, 1, 2]));
    cell.stateSeq[2].board[5][2] = 'q';
    const status = clone(playAll([0, 1, 2]));
    status.stateSeq[1].status = 'won';
    status.stateSeq[1].winner = 'r';
    const notObject = clone(playAll([0, 1]));
    notObject.stateSeq[0] = 'state';
    const notArray = clone(playAll([0, 1]));
    notArray.stateSeq = 'abc';
    const missing = clone(playAll([0, 1]));
    delete missing.stateSeq;
    for (const app of [dims, cell, status, notObject, notArray, missing]) {
      assert.equal(loadSnapshot(storageWithSnapshot(app)), null);
      assert.equal(hasSnapshot(storageWithSnapshot(app)), false);
    }
  });

  test('invalid snapshot data is left untouched (not deleted or rewritten) by reading', () => {
    for (const raw of ['{broken', '', 'null', '{"state":{}}']) {
      const storage = storageWithSnapshotRaw(raw);
      loadSnapshot(storage);
      hasSnapshot(storage);
      assert.equal(storage.data.get(SNAPSHOT_KEY), raw);
      assert.deepEqual(storage.writes, []);
    }
  });
});

describe('missing or throwing storage', () => {
  for (const name of ['QuotaExceededError', 'SecurityError']) {
    test(name + ' on writing: saveSnapshot false, old snapshot kept, no throw', () => {
      const good = createStorageMock();
      saveSnapshot(playAll([1]), good);
      const storage = createPartlyThrowingStorage(name, { failSet: true }, Object.fromEntries(good.data));
      const raw = storage.data.get(SNAPSHOT_KEY);
      assert.doesNotThrow(() => saveSnapshot(playAll([2, 2]), storage));
      assert.equal(saveSnapshot(playAll([2, 2]), storage), false);
      assert.equal(storage.data.get(SNAPSHOT_KEY), raw);
      // Reading still works, so an older valid snapshot keeps "Laden" enabled
      assert.equal(hasSnapshot(storage), true);
    });

    test(name + ' on reading: loadSnapshot null, hasSnapshot false, no throw', () => {
      const good = createStorageMock();
      saveSnapshot(playAll([1]), good);
      const storage = createPartlyThrowingStorage(name, { failGet: true }, Object.fromEntries(good.data));
      assert.doesNotThrow(() => loadSnapshot(storage));
      assert.equal(loadSnapshot(storage), null);
      assert.equal(hasSnapshot(storage), false);
    });
  }

  test('storage = null or without matching methods', () => {
    for (const storage of [null, undefined, {}, { getItem: 1, setItem: 1 }]) {
      assert.equal(saveSnapshot(createAppState(), storage), false);
      assert.equal(loadSnapshot(storage), null);
      assert.equal(hasSnapshot(storage), false);
    }
  });

  test('without LocalStorage (Node) the default storage falls back safely', () => {
    assert.equal(loadSnapshot(), null);
    assert.equal(hasSnapshot(), false);
    assert.equal(typeof saveSnapshot(createAppState()), 'boolean');
  });

  test('globalThis.localStorage getter throwing SecurityError is handled', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw namedError('SecurityError');
      },
    });
    try {
      assert.equal(saveSnapshot(createAppState()), false);
      assert.equal(loadSnapshot(), null);
      assert.equal(hasSnapshot(), false);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else delete globalThis.localStorage;
    }
  });
});

describe('no mutation', () => {
  test('saveSnapshot does not mutate the app state (including nested board and history)', () => {
    const storage = createStorageMock();
    const app = playAll([3, 2, 3]);
    const before = clone(app);
    app.state.board.forEach((row) => Object.freeze(row));
    Object.freeze(app.state.board);
    Object.freeze(app.stateSeq);
    Object.freeze(app.state);
    Object.freeze(app);
    saveSnapshot(app, storage);
    assert.deepEqual(app, before);
  });

  test('mutating a loaded snapshot does not change the stored one', () => {
    const storage = createStorageMock();
    const app = playAll([3, 2]);
    saveSnapshot(app, storage);
    const loaded = loadSnapshot(storage);
    loaded.state.board[5][3] = 'b';
    loaded.stateSeq.length = 0;
    assert.deepEqual(loadSnapshot(storage), plain(app));
  });

  test('two loads return equal but separate objects', () => {
    const storage = createStorageMock();
    saveSnapshot(playAll([3, 2]), storage);
    const a = loadSnapshot(storage);
    const b = loadSnapshot(storage);
    assert.deepEqual(a, b);
    assert.notEqual(a, b);
    assert.notEqual(a.state.board, b.state.board);
  });
});
