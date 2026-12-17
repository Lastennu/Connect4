import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState,
  newGame,
  dropPiece,
  getLowestFreeRow,
  getStatus,
  otherPlayer,
} from '../src/game.js';

/** Plays a sequence of columns and returns the final state. */
function play(columns, state = createInitialState()) {
  return columns.reduce((current, column) => dropPiece(current, column), state);
}

const clone = (value) => structuredClone(value);

describe('createInitialState / newGame', () => {
  test('empty 6×7 board, red starts, status playing', () => {
    const state = createInitialState();
    assert.equal(state.board.length, 6);
    assert.ok(state.board.every((row) => row.length === 7 && row.every((cell) => cell === '')));
    assert.equal(state.next, 'r');
    assert.equal(state.status, 'playing');
    assert.equal(state.winner, null);
  });

  test('every call returns its own board', () => {
    const a = createInitialState();
    const b = createInitialState();
    assert.notEqual(a.board, b.board);
    assert.notEqual(a.board[0], b.board[0]);
  });

  test('newGame is the same as createInitialState', () => {
    assert.deepEqual(newGame(), createInitialState());
  });

  test('otherPlayer switches between r and b', () => {
    assert.equal(otherPlayer('r'), 'b');
    assert.equal(otherPlayer('b'), 'r');
  });
});

describe('dropPiece – piece falling', () => {
  test('empty column: piece lands in the bottom row', () => {
    const state = dropPiece(createInitialState(), 3);
    assert.equal(state.board[5][3], 'r');
    assert.equal(getLowestFreeRow(state.board, 3), 4);
  });

  test('partly full column: piece lands on top of the top piece', () => {
    const state = play([2, 2, 2]);
    assert.deepEqual(
      state.board.map((row) => row[2]),
      ['', '', '', 'r', 'b', 'r'],
    );
  });

  test('full column: state stays the same (same reference)', () => {
    const full = play([0, 0, 0, 0, 0, 0]);
    assert.equal(getLowestFreeRow(full.board, 0), -1);
    assert.equal(dropPiece(full, 0), full);
  });

  test('invalid column (-1, 7, NaN, 2.5, undefined): state stays the same', () => {
    const state = createInitialState();
    for (const column of [-1, 7, NaN, 2.5, undefined, '3']) {
      assert.equal(dropPiece(state, column), state);
      assert.equal(getLowestFreeRow(state.board, column), -1);
    }
  });
});

describe('dropPiece – non-destructiveness', () => {
  test('original state and original board stay unchanged', () => {
    const state = createInitialState();
    const before = clone(state);
    const next = dropPiece(state, 3);
    assert.deepEqual(state, before);
    assert.notEqual(next, state);
    assert.notEqual(next.board, state.board);
  });

  test('only the changed row is copied, other rows keep their reference', () => {
    const state = createInitialState();
    const next = dropPiece(state, 3);
    for (let row = 0; row < 5; row++) assert.equal(next.board[row], state.board[row]);
    assert.notEqual(next.board[5], state.board[5]);
  });
});

describe('dropPiece – player switch', () => {
  test('after red it\'s blue\'s turn, then red again', () => {
    const s1 = dropPiece(createInitialState(), 0);
    assert.equal(s1.next, 'b');
    const s2 = dropPiece(s1, 1);
    assert.equal(s2.next, 'r');
    assert.equal(s2.board[5][1], 'b');
  });

  test('ignored moves don\'t switch the player', () => {
    const full = play([0, 0, 0, 0, 0, 0]);
    assert.equal(dropPiece(full, 0).next, full.next);
  });
});

describe('dropPiece – win in all directions', () => {
  test('horizontal: red wins', () => {
    // Red: 0,1,2,3 – Blue: 0,1,2 (one row higher each time)
    const state = play([0, 0, 1, 1, 2, 2, 3]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'r');
  });

  test('vertical: blue wins', () => {
    // Red always plays column 0, blue always column 1
    const state = play([0, 1, 0, 1, 0, 1, 6, 1]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'b');
  });

  test('diagonal up-right: red wins', () => {
    // Setup (from bottom): column 0: r; column 1: b,r; column 2: b,r,r; column 3: b,b,r,r
    // Diagonal red: (5,0) (4,1) (3,2) (2,3)
    const state = play([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'r');
  });

  test('diagonal up-left: red wins', () => {
    // Mirror image: red in columns 6,5,4,3
    const state = play([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'r');
  });

  test('getStatus detects a win and a running game', () => {
    const state = play([0, 0, 1, 1, 2, 2, 3]);
    assert.deepEqual(getStatus(state.board), { status: 'won', winner: 'r' });
    assert.deepEqual(getStatus(createInitialState().board), { status: 'playing', winner: null });
  });
});

describe('dropPiece – game over', () => {
  // Found by random search: 42 moves without a win, then the board is full.
  const drawSequence = [
    2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
    5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
  ];

  test('full board without a win gives a draw', () => {
    const state = play(drawSequence);
    assert.equal(state.status, 'draw');
    assert.equal(state.winner, null);
    assert.ok(state.board.every((row) => row.every((cell) => cell !== '')));
  });

  test('move after a win is ignored', () => {
    const won = play([0, 0, 1, 1, 2, 2, 3]);
    assert.equal(won.status, 'won');
    const before = clone(won);
    assert.equal(dropPiece(won, 5), won);
    assert.deepEqual(won, before);
  });

  test('move after a draw is ignored', () => {
    const draw = play(drawSequence);
    assert.equal(dropPiece(draw, 0), draw);
  });
});

describe('dropPiece – next after game over', () => {
  const drawSequence = [
    2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
    5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
  ];

  test('after a win by red, next stays on red', () => {
    const state = play([0, 0, 1, 1, 2, 2, 3]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'r');
    assert.equal(state.next, 'r');
  });

  test('after a win by blue, next stays on blue', () => {
    const state = play([0, 1, 0, 1, 0, 1, 6, 1]);
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'b');
    assert.equal(state.next, 'b');
  });

  test('after a draw, next stays on the player of the last move (blue)', () => {
    const state = play(drawSequence);
    assert.equal(state.status, 'draw');
    assert.equal(state.next, 'b');
  });

  test('while the game is running, next keeps switching', () => {
    const state = play([0, 0, 1, 1, 2, 2]);
    assert.equal(state.status, 'playing');
    assert.equal(state.next, 'r');
  });
});

describe('getLowestFreeRow – fixed board size 6×7', () => {
  test('column 0..6 is valid, column 7 isn\'t', () => {
    const { board } = createInitialState();
    assert.equal(getLowestFreeRow(board, 6), 5);
    assert.equal(getLowestFreeRow(board, 7), -1);
  });

  test('empty board array [] doesn\'t throw', () => {
    assert.doesNotThrow(() => getLowestFreeRow([], 0));
    assert.equal(getLowestFreeRow([], 0), -1);
  });
});
