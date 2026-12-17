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
import { createAppState, playMove, undoMove } from '../src/history.js';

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

/** Storage that throws an error on every access. */
function createThrowingStorage(name) {
  const fail = () => {
    const error = new Error(name);
    error.name = name;
    throw error;
  };
  return { getItem: fail, setItem: fail };
}

const clone = (value) => structuredClone(value);

/** Plays a sequence of columns on the app state. */
function playAll(columns, appState = createAppState()) {
  return columns.reduce((current, column) => playMove(current, column), appState);
}

const winRedHorizontal = [0, 0, 1, 1, 2, 2, 3];
// Found by random search: 42 moves without a win, then the board is full.
const drawSequence = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];

/** Storage holding raw text under SNAPSHOT_KEY. */
function storageWithSnapshotRaw(raw) {
  return createStorageMock({ [SNAPSHOT_KEY]: raw });
}

/** Storage holding an app state as JSON under SNAPSHOT_KEY. */
function storageWithSnapshot(app) {
  return storageWithSnapshotRaw(JSON.stringify(app));
}

describe('SNAPSHOT_KEY', () => {
  test("is 'c4game-snapshot' and differs from STORAGE_KEY", () => {
    assert.equal(SNAPSHOT_KEY, 'c4game-snapshot');
    assert.equal(STORAGE_KEY, 'c4game');
    assert.notEqual(SNAPSHOT_KEY, STORAGE_KEY);
  });
});

describe('snapshot round trip', () => {
  test('mid-game snapshot including stateSeq', () => {
    const storage = createStorageMock();
    const app = playAll([0, 1, 2, 3, 3]);
    assert.equal(saveSnapshot(app, storage), true);
    assert.equal(storage.data.has('c4game-snapshot'), true);
    const loaded = loadSnapshot(storage);
    assert.deepEqual(loaded, { state: app.state, stateSeq: app.stateSeq });
    assert.equal(loaded.stateSeq.length, 5);
    assert.equal(hasSnapshot(storage), true);
  });

  test('won snapshot keeps status and winner', () => {
    const storage = createStorageMock();
    const won = playAll(winRedHorizontal);
    assert.equal(won.state.status, 'won');
    assert.equal(saveSnapshot(won, storage), true);
    const loaded = loadSnapshot(storage);
    assert.deepEqual(loaded, { state: won.state, stateSeq: won.stateSeq });
    assert.equal(loaded.state.status, 'won');
    assert.equal(loaded.state.winner, 'r');
  });

  test('draw snapshot keeps status and winner', () => {
    const storage = createStorageMock();
    const draw = playAll(drawSequence);
    assert.equal(draw.state.status, 'draw');
    assert.equal(saveSnapshot(draw, storage), true);
    const loaded = loadSnapshot(storage);
    assert.deepEqual(loaded, { state: draw.state, stateSeq: draw.stateSeq });
    assert.equal(loaded.state.status, 'draw');
    assert.equal(loaded.state.winner, null);
  });

  test('stores only state and stateSeq and does not change the app state', () => {
    const storage = createStorageMock();
    const app = playAll([0, 1]);
    const before = clone(app);
    saveSnapshot({ ...app, extra: 1 }, storage);
    assert.deepEqual(Object.keys(JSON.parse(storage.data.get(SNAPSHOT_KEY))).sort(), ['state', 'stateSeq']);
    assert.deepEqual(app, before);
  });
});

describe('snapshot and automatic save are independent', () => {
  test('saveSnapshot does not change c4game', () => {
    const storage = createStorageMock();
    const auto = playAll([0, 1]);
    save(auto, storage);
    const stored = storage.data.get(STORAGE_KEY);
    saveSnapshot(playAll([5, 5, 5]), storage);
    assert.equal(storage.data.get(STORAGE_KEY), stored);
    assert.deepEqual(load(storage), { state: auto.state, stateSeq: auto.stateSeq });
  });

  test('saveSnapshot does not create c4game when there is none', () => {
    const storage = createStorageMock();
    saveSnapshot(playAll([2]), storage);
    assert.equal(storage.data.has(STORAGE_KEY), false);
  });

  test('save() does not change the snapshot', () => {
    const storage = createStorageMock();
    const snapshot = playAll([3, 3]);
    saveSnapshot(snapshot, storage);
    const stored = storage.data.get(SNAPSHOT_KEY);
    save(playAll([0, 1, 2]), storage);
    assert.equal(storage.data.get(SNAPSHOT_KEY), stored);
  });

  test('a later automatic save after more moves leaves the snapshot unchanged', () => {
    const storage = createStorageMock();
    let app = playAll([3, 3]);
    save(app, storage);
    saveSnapshot(app, storage);
    const stored = storage.data.get(SNAPSHOT_KEY);

    app = playAll([4, 2, 4], app);
    save(app, storage);
    assert.equal(storage.data.get(SNAPSHOT_KEY), stored);
    assert.deepEqual(loadSnapshot(storage), { state: playAll([3, 3]).state, stateSeq: playAll([3, 3]).stateSeq });
    assert.deepEqual(load(storage), { state: app.state, stateSeq: app.stateSeq });
  });

  test('loadSnapshot does not read or change STORAGE_KEY', () => {
    const storage = createStorageMock({ [STORAGE_KEY]: '{broken' });
    saveSnapshot(playAll([1]), storage);
    assert.ok(loadSnapshot(storage));
    assert.equal(storage.data.get(STORAGE_KEY), '{broken');
  });
});

describe('loadSnapshot: invalid stored data gives null', () => {
  test('missing key', () => {
    const storage = createStorageMock();
    assert.equal(loadSnapshot(storage), null);
    assert.equal(hasSnapshot(storage), false);
  });

  test('broken JSON', () => {
    const storage = storageWithSnapshotRaw('{broken');
    assert.equal(loadSnapshot(storage), null);
    assert.equal(hasSnapshot(storage), false);
  });

  test('JSON is null, a primitive, an array or an empty object', () => {
    for (const raw of ['null', '42', '"text"', '[]', '{}']) {
      assert.equal(loadSnapshot(storageWithSnapshotRaw(raw)), null);
    }
  });

  test('wrong board dimensions', () => {
    const base = () => clone(playAll([0, 1, 2]));
    const fiveRows = base();
    fiveRows.state.board = fiveRows.state.board.slice(0, 5);
    const sevenRows = base();
    sevenRows.state.board.push(Array(7).fill(''));
    const sixCols = base();
    sixCols.state.board[0] = Array(6).fill('');
    const eightCols = base();
    eightCols.state.board[0] = Array(8).fill('');
    const nonArrayRow = base();
    nonArrayRow.state.board[2] = 'rrrrrrr';

    for (const app of [fiveRows, sevenRows, sixCols, eightCols, nonArrayRow]) {
      const storage = storageWithSnapshot(app);
      assert.equal(loadSnapshot(storage), null);
      assert.equal(hasSnapshot(storage), false);
    }
  });

  test('invalid cell values', () => {
    for (const cell of ['x', '_', 0, null]) {
      const app = clone(playAll([0, 1]));
      app.state.board[0][0] = cell;
      assert.equal(loadSnapshot(storageWithSnapshot(app)), null);
    }
  });

  test('inconsistent status/winner', () => {
    const emptyWon = clone(createAppState());
    emptyWon.state.status = 'won';
    emptyWon.state.winner = 'r';

    const wonPlaying = clone(playAll(winRedHorizontal));
    wonPlaying.state.status = 'playing';
    wonPlaying.state.winner = null;

    const wrongWinner = clone(playAll(winRedHorizontal));
    wrongWinner.state.winner = 'b';

    const badNext = clone(playAll([0]));
    badNext.state.next = 'x';

    for (const app of [emptyWon, wonPlaying, wrongWinner, badNext]) {
      const storage = storageWithSnapshot(app);
      assert.equal(loadSnapshot(storage), null);
      assert.equal(hasSnapshot(storage), false);
    }
  });

  test('corrupted stateSeq entry or stateSeq not an array', () => {
    const corrupted = clone(playAll([0, 1, 2]));
    corrupted.stateSeq[1] = { ...corrupted.stateSeq[1], next: 'green' };
    const nullEntry = clone(playAll([0, 1]));
    nullEntry.stateSeq.push(null);
    const notArray = clone(playAll([0, 1]));
    notArray.stateSeq = 'abc';

    for (const app of [corrupted, nullEntry, notArray]) {
      const storage = storageWithSnapshot(app);
      assert.equal(loadSnapshot(storage), null);
      assert.equal(hasSnapshot(storage), false);
    }
  });

  test('a corrupted snapshot does not affect the automatic state', () => {
    const storage = createStorageMock({ [SNAPSHOT_KEY]: '{broken' });
    const auto = playAll([0, 1]);
    save(auto, storage);
    assert.equal(loadSnapshot(storage), null);
    assert.deepEqual(load(storage), { state: auto.state, stateSeq: auto.stateSeq });
  });
});

describe('hasSnapshot', () => {
  test('false when missing or corrupted, true when valid', () => {
    assert.equal(hasSnapshot(createStorageMock()), false);
    assert.equal(hasSnapshot(storageWithSnapshotRaw('{broken')), false);
    const storage = createStorageMock();
    saveSnapshot(createAppState(), storage);
    assert.equal(hasSnapshot(storage), true);
  });
});

describe('error resilience', () => {
  test('throwing storage: saveSnapshot false, loadSnapshot null, hasSnapshot false, no throw', () => {
    for (const name of ['QuotaExceededError', 'SecurityError']) {
      const storage = createThrowingStorage(name);
      assert.doesNotThrow(() => saveSnapshot(createAppState(), storage));
      assert.equal(saveSnapshot(createAppState(), storage), false);
      assert.doesNotThrow(() => loadSnapshot(storage));
      assert.equal(loadSnapshot(storage), null);
      assert.doesNotThrow(() => hasSnapshot(storage));
      assert.equal(hasSnapshot(storage), false);
    }
  });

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
});

describe('saveSnapshot: invalid app state', () => {
  test('returns false and does not overwrite an existing snapshot', () => {
    const storage = createStorageMock();
    const good = playAll([0, 1]);
    assert.equal(saveSnapshot(good, storage), true);
    const stored = storage.data.get(SNAPSHOT_KEY);

    const invalid = clone(good);
    invalid.state.board[0][0] = 'x';
    for (const app of [invalid, null, undefined, {}, { state: good.state }]) {
      assert.equal(saveSnapshot(app, storage), false);
      assert.equal(storage.data.get(SNAPSHOT_KEY), stored);
    }
  });
});

describe('a loaded snapshot can be used with undoMove', () => {
  test('undoMove on a loaded mid-game snapshot restores the previous state', () => {
    const storage = createStorageMock();
    const app = playAll([0, 1, 2]);
    saveSnapshot(app, storage);
    const loaded = loadSnapshot(storage);
    assert.deepEqual(undoMove(loaded), { state: app.stateSeq[2], stateSeq: app.stateSeq.slice(0, 2) });
  });

  test('undoMove on a loaded won snapshot makes the game playable again', () => {
    const storage = createStorageMock();
    saveSnapshot(playAll(winRedHorizontal), storage);
    const loaded = loadSnapshot(storage);
    const undone = undoMove(loaded);
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    const moved = playMove(undone, 5);
    assert.notEqual(moved, undone);
    assert.equal(moved.state.board[5][5], 'r');
  });
});
