import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canUndo,
  pushHistory,
  popHistory,
  createAppState,
  playMove,
  undoMove,
  resetGame,
} from '../src/history.js';

const clone = (value) => structuredClone(value);

/** Plays a sequence of columns on the app state. */
function playAll(columns, appState = createAppState()) {
  return columns.reduce((current, column) => playMove(current, column), appState);
}

// Move sequences from game.test.js
const winRedHorizontal = [0, 0, 1, 1, 2, 2, 3];
const winBlueVertical = [0, 1, 0, 1, 0, 1, 6, 1];
// Found by random search: 42 moves without a win, then the board is full.
const drawSequence = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];

describe('canUndo', () => {
  test('empty history: false', () => {
    assert.equal(canUndo([]), false);
  });

  test('non-empty history: true', () => {
    assert.equal(canUndo([{ a: 1 }]), true);
    assert.equal(canUndo([1, 2, 3]), true);
  });

  test('not an array: false', () => {
    for (const value of [null, undefined, 'abc', 3, {}, { length: 2 }]) {
      assert.equal(canUndo(value), false);
    }
  });
});

describe('pushHistory', () => {
  test('returns a new history with the state appended', () => {
    const seq = [{ id: 1 }];
    const state = { id: 2 };
    const result = pushHistory(seq, state);
    assert.deepEqual(result, [{ id: 1 }, { id: 2 }]);
    assert.notEqual(result, seq);
    assert.equal(result[1], state);
  });

  test('doesn\'t change the original history', () => {
    const seq = [{ id: 1 }, { id: 2 }];
    const before = clone(seq);
    pushHistory(seq, { id: 3 });
    assert.deepEqual(seq, before);
  });
});

describe('popHistory', () => {
  test('returns the last state and the shortened history', () => {
    const last = { id: 3 };
    const seq = [{ id: 1 }, { id: 2 }, last];
    const result = popHistory(seq);
    assert.equal(result.state, last);
    assert.deepEqual(result.stateSeq, [{ id: 1 }, { id: 2 }]);
    assert.notEqual(result.stateSeq, seq);
  });

  test('doesn\'t change the original history', () => {
    const seq = [{ id: 1 }, { id: 2 }];
    const before = clone(seq);
    popHistory(seq);
    assert.deepEqual(seq, before);
  });

  test('empty history: state is null, history stays the same', () => {
    const seq = [];
    const result = popHistory(seq);
    assert.equal(result.state, null);
    assert.equal(result.stateSeq, seq);
    assert.deepEqual(popHistory(undefined), { state: null, stateSeq: undefined });
  });
});

describe('createAppState', () => {
  test('initial state: playing, red starts, empty history', () => {
    const app = createAppState();
    assert.equal(app.state.status, 'playing');
    assert.equal(app.state.next, 'r');
    assert.equal(app.state.winner, null);
    assert.ok(app.state.board.every((row) => row.every((cell) => cell === '')));
    assert.deepEqual(app.stateSeq, []);
    assert.equal(canUndo(app.stateSeq), false);
  });
});

describe('playMove', () => {
  test('valid move stores the previous state in the history', () => {
    const app = createAppState();
    const next = playMove(app, 3);
    assert.equal(next.state.board[5][3], 'r');
    assert.equal(next.state.next, 'b');
    assert.equal(next.stateSeq.length, 1);
    assert.equal(next.stateSeq[0], app.state);
  });

  test('several moves: history grows in the order of the game states', () => {
    const a0 = createAppState();
    const a1 = playMove(a0, 0);
    const a2 = playMove(a1, 1);
    const a3 = playMove(a2, 2);
    assert.deepEqual(a3.stateSeq, [a0.state, a1.state, a2.state]);
  });

  test('original app state and original history stay unchanged', () => {
    const app = playAll([0, 1]);
    const before = clone(app);
    const seqBefore = app.stateSeq;
    playMove(app, 2);
    assert.deepEqual(app, before);
    assert.equal(app.stateSeq, seqBefore);
    assert.equal(app.stateSeq.length, 2);
  });

  test('invalid column: same app state, nothing in the history', () => {
    const app = playMove(createAppState(), 0);
    for (const column of [-1, 7, NaN, 2.5, undefined, '3']) {
      assert.equal(playMove(app, column), app);
      assert.equal(app.stateSeq.length, 1);
    }
  });

  test('full column: same app state, nothing in the history', () => {
    const app = playAll([0, 0, 0, 0, 0, 0]);
    assert.equal(app.stateSeq.length, 6);
    assert.equal(playMove(app, 0), app);
    assert.equal(app.stateSeq.length, 6);
  });

  test('after a win: same app state, nothing in the history', () => {
    const app = playAll(winRedHorizontal);
    assert.equal(app.state.status, 'won');
    assert.equal(playMove(app, 5), app);
    assert.equal(app.stateSeq.length, winRedHorizontal.length);
  });

  test('after a draw: same app state, nothing in the history', () => {
    const app = playAll(drawSequence);
    assert.equal(app.state.status, 'draw');
    assert.equal(playMove(app, 0), app);
    assert.equal(app.stateSeq.length, 42);
  });
});

describe('undoMove', () => {
  test('back step by step down to the empty board', () => {
    const moves = [0, 1, 2, 3, 3];
    // Record the game states along exactly this game
    const played = [createAppState()];
    for (const column of moves) played.push(playMove(played[played.length - 1], column));
    let app = played.pop();
    for (let i = moves.length - 1; i >= 0; i--) {
      app = undoMove(app);
      assert.equal(app.state, played[i].state);
      assert.equal(app.stateSeq.length, i);
    }
    assert.ok(app.state.board.every((row) => row.every((cell) => cell === '')));
    assert.equal(canUndo(app.stateSeq), false);
  });

  test('original app state stays unchanged on undo', () => {
    const app = playAll([0, 1, 2]);
    const before = clone(app);
    undoMove(app);
    assert.deepEqual(app, before);
  });

  test('empty history: no-op with same reference', () => {
    const app = createAppState();
    assert.equal(undoMove(app), app);
    const undone = undoMove(playMove(app, 0));
    assert.equal(undoMove(undone), undone);
  });

  test('after a win by red: playing, winner null, red to move, can keep playing', () => {
    const won = playAll(winRedHorizontal);
    assert.equal(won.state.status, 'won');
    const undone = undoMove(won);
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    assert.equal(undone.state.next, 'r');
    assert.equal(undone.stateSeq.length, winRedHorizontal.length - 1);

    // Different move instead of column 3: red plays column 5, no win
    const continued = playMove(undone, 5);
    assert.notEqual(continued, undone);
    assert.equal(continued.state.status, 'playing');
    assert.equal(continued.state.board[5][5], 'r');
    assert.equal(continued.state.next, 'b');

    // The same move as before leads to a win again
    const again = playMove(undone, 3);
    assert.equal(again.state.status, 'won');
    assert.equal(again.state.winner, 'r');
  });

  test('after a win by blue: blue is to move again', () => {
    const won = playAll(winBlueVertical);
    assert.equal(won.state.winner, 'b');
    const undone = undoMove(won);
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    assert.equal(undone.state.next, 'b');
    assert.equal(playMove(undone, 2).state.board[5][2], 'b');
  });

  test('after a draw: playing, can keep playing', () => {
    const draw = playAll(drawSequence);
    assert.equal(draw.state.status, 'draw');
    const undone = undoMove(draw);
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    assert.equal(undone.stateSeq.length, 41);

    // The last cell is free again; the same move leads to a draw again
    const lastColumn = drawSequence[drawSequence.length - 1];
    const again = playMove(undone, lastColumn);
    assert.notEqual(again, undone);
    assert.equal(again.state.status, 'draw');
  });

  test('multiple undo after a win goes back to the start', () => {
    let app = playAll(winRedHorizontal);
    for (let i = 0; i < winRedHorizontal.length; i++) app = undoMove(app);
    assert.ok(app.state.board.every((row) => row.every((cell) => cell === '')));
    assert.equal(app.state.status, 'playing');
    assert.equal(app.state.next, 'r');
    assert.equal(canUndo(app.stateSeq), false);
  });
});

describe('resetGame', () => {
  test('clears the board and the history', () => {
    const app = playAll([0, 1, 2]);
    assert.equal(canUndo(app.stateSeq), true);
    const reset = resetGame();
    assert.ok(reset.state.board.every((row) => row.every((cell) => cell === '')));
    assert.equal(reset.state.status, 'playing');
    assert.equal(reset.state.next, 'r');
    assert.deepEqual(reset.stateSeq, []);
    assert.equal(canUndo(reset.stateSeq), false);
  });

  test('is the same as createAppState and doesn\'t change the old app state', () => {
    const app = playAll(winRedHorizontal);
    const before = clone(app);
    assert.deepEqual(resetGame(), createAppState());
    assert.deepEqual(app, before);
  });
});
