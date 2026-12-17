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

/** Stores a raw string under STORAGE_KEY. */
function storageWithRaw(raw) {
  return createStorageMock({ [STORAGE_KEY]: raw });
}

/** Stores an app state object as JSON under STORAGE_KEY. */
function storageWithApp(app) {
  return storageWithRaw(JSON.stringify(app));
}

describe('STORAGE_KEY', () => {
  test("is 'c4game'", () => {
    assert.equal(STORAGE_KEY, 'c4game');
  });
});

describe('Round-trip save + load', () => {
  const cases = {
    'initial state': createAppState(),
    'running game with multi-step history': playAll([0, 1, 2, 3, 3]),
    'win with history': playAll(winRedHorizontal),
    'draw': playAll(drawSequence),
  };

  for (const [name, app] of Object.entries(cases)) {
    test(name, () => {
      const storage = createStorageMock();
      assert.equal(save(app, storage), true);
      assert.equal(storage.data.has('c4game'), true);
      const loaded = load(storage);
      assert.deepEqual(loaded, { state: app.state, stateSeq: app.stateSeq });
      assert.deepEqual(loadOrCreateAppState(storage), loaded);
    });
  }

  test('saves only state and stateSeq, no extra properties', () => {
    const storage = createStorageMock();
    save({ ...createAppState(), extra: 1 }, storage);
    assert.deepEqual(Object.keys(JSON.parse(storage.data.get('c4game'))).sort(), ['state', 'stateSeq']);
  });

  test('doesn\'t change the saved app state', () => {
    const app = playAll([0, 1, 2]);
    const before = clone(app);
    save(app, createStorageMock());
    assert.deepEqual(app, before);
  });
});

describe('isValidGameState / isValidAppState', () => {
  test('valid states are accepted', () => {
    assert.equal(isValidGameState(createAppState().state), true);
    assert.equal(isValidAppState(playAll(drawSequence)), true);
    assert.equal(isValidAppState(playAll(winRedHorizontal)), true);
  });

  test('not an object: invalid', () => {
    for (const value of [null, undefined, 1, 'x', [], true]) {
      assert.equal(isValidGameState(value), false);
      assert.equal(isValidAppState(value), false);
    }
  });
});

describe('load: invalid saved data gives null', () => {
  /** Checks that load returns null and loadOrCreateAppState falls back to the initial state. */
  function assertRejected(storage) {
    assert.equal(load(storage), null);
    assert.deepEqual(loadOrCreateAppState(storage), createAppState());
  }

  test('missing key', () => {
    assertRejected(createStorageMock());
  });

  test("invalid JSON '{broken'", () => {
    assertRejected(storageWithRaw('{broken'));
  });

  test('JSON is null, a primitive value, an array or an empty object', () => {
    for (const raw of ['null', '42', '"text"', 'true', '[]', '[1,2]', '{}']) {
      assertRejected(storageWithRaw(raw));
    }
  });

  const base = () => clone(playAll([0, 1, 2]));

  test('wrong board dimensions (5 rows, 7 rows, 6 columns, 8 columns, row not an array)', () => {
    const variants = [];
    const five = base();
    five.state.board = five.state.board.slice(0, 5);
    variants.push(five);
    const seven = base();
    seven.state.board.push(Array(7).fill(''));
    variants.push(seven);
    const sixCols = base();
    sixCols.state.board[0] = Array(6).fill('');
    variants.push(sixCols);
    const eightCols = base();
    eightCols.state.board[0] = Array(8).fill('');
    variants.push(eightCols);
    const nonArrayRow = base();
    nonArrayRow.state.board[2] = 'rrrrrrr';
    variants.push(nonArrayRow);
    const noBoard = base();
    delete noBoard.state.board;
    variants.push(noBoard);

    for (const app of variants) assertRejected(storageWithApp(app));
  });

  test("invalid cell values ('x', '_', 0, null)", () => {
    for (const cell of ['x', '_', 0, null]) {
      const app = base();
      app.state.board[0][0] = cell;
      assertRejected(storageWithApp(app));
    }
  });

  test('invalid next, status or winner', () => {
    const badNext = base();
    badNext.state.next = 'x';
    const missingNext = base();
    delete missingNext.state.next;
    const badStatus = base();
    badStatus.state.status = 'finished';
    const badWinner = base();
    badWinner.state.winner = 'x';

    for (const app of [badNext, missingNext, badStatus, badWinner]) {
      assertRejected(storageWithApp(app));
    }
  });

  test('status/winner don\'t match the board', () => {
    // Empty board claims a win
    const emptyWon = clone(createAppState());
    emptyWon.state.status = 'won';
    emptyWon.state.winner = 'r';

    // Winning board claims a running game
    const wonPlaying = clone(playAll(winRedHorizontal));
    wonPlaying.state.status = 'playing';
    wonPlaying.state.winner = null;

    // Wrong winner
    const wrongWinner = clone(playAll(winRedHorizontal));
    wrongWinner.state.winner = 'b';

    // Running board claims a draw
    const fakeDraw = base();
    fakeDraw.state.status = 'draw';

    // Winner set although the game is running
    const playingWithWinner = base();
    playingWithWinner.state.winner = 'r';

    // Draw claims a win
    const drawWon = clone(playAll(drawSequence));
    drawWon.state.status = 'won';
    drawWon.state.winner = 'r';

    for (const app of [emptyWon, wonPlaying, wrongWinner, fakeDraw, playingWithWinner, drawWon]) {
      assertRejected(storageWithApp(app));
    }
  });

  test('stateSeq is not an array or contains a corrupted entry', () => {
    const notArray = base();
    notArray.stateSeq = 'abc';
    const missing = base();
    delete missing.stateSeq;

    const corrupted = base();
    corrupted.stateSeq[1] = { ...corrupted.stateSeq[1], next: 'green' };

    const nullEntry = base();
    nullEntry.stateSeq.push(null);

    for (const app of [notArray, missing, corrupted, nullEntry]) {
      assertRejected(storageWithApp(app));
    }
  });

  test('state missing', () => {
    assertRejected(storageWithApp({ stateSeq: [] }));
  });
});

describe('save: invalid app state', () => {
  test('returns false and doesn\'t overwrite the storage', () => {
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

describe('Error resilience', () => {
  test('setItem/getItem throw (QuotaExceededError, SecurityError)', () => {
    for (const name of ['QuotaExceededError', 'SecurityError']) {
      const storage = createThrowingStorage(name);
      assert.doesNotThrow(() => save(createAppState(), storage));
      assert.equal(save(createAppState(), storage), false);
      assert.doesNotThrow(() => load(storage));
      assert.equal(load(storage), null);
      assert.doesNotThrow(() => loadOrCreateAppState(storage));
      assert.deepEqual(loadOrCreateAppState(storage), createAppState());
    }
  });

  test('storage = null or without matching methods', () => {
    for (const storage of [null, undefined, {}, { getItem: 1, setItem: 1 }]) {
      assert.equal(save(createAppState(), storage), false);
      assert.equal(load(storage), null);
      assert.deepEqual(loadOrCreateAppState(storage), createAppState());
    }
  });

  test('without LocalStorage (Node) the default storage falls back safely', () => {
    assert.equal(load(), null);
    assert.deepEqual(loadOrCreateAppState(), createAppState());
    assert.equal(typeof save(createAppState()), 'boolean');
  });
});

describe('Loaded state can be played on right away', () => {
  test('playMove and undoMove work on the loaded app state', () => {
    const storage = createStorageMock();
    const app = playAll([0, 1, 2]);
    save(app, storage);

    const loaded = load(storage);
    const moved = playMove(loaded, 3);
    assert.notEqual(moved, loaded);
    assert.equal(moved.stateSeq.length, loaded.stateSeq.length + 1);
    assert.equal(moved.state.board[5][3], loaded.state.next);

    const undone = undoMove(moved);
    assert.deepEqual(undone, loaded);
    assert.deepEqual(undoMove(loaded).state, app.stateSeq[app.stateSeq.length - 1]);
  });
});
