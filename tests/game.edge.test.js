import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setInList, setInObj } from '../src/immutable.js';
import {
  ROWS,
  COLS,
  FIRST_PLAYER,
  createInitialState,
  newGame,
  dropPiece,
  getLowestFreeRow,
  getStatus,
} from '../src/game.js';

/** Plays a sequence of columns and returns the final state. */
function play(columns, state = createInitialState()) {
  return columns.reduce((current, column) => dropPiece(current, column), state);
}

/** Plays a sequence and returns all states (index 0 = initial state). */
function playWithHistory(columns) {
  const history = [createInitialState()];
  for (const column of columns) history.push(dropPiece(history[history.length - 1], column));
  return history;
}

const clone = (value) => structuredClone(value);
const countPieces = (board) => board.flat().filter((cell) => cell !== '').length;

const drawSequence = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];

// 42 moves: the 42nd piece fills the board and makes blue win (win before draw).
const lastStoneWinSequence = [
  1, 0, 3, 0, 2, 3, 0, 4, 4, 0, 1, 3, 2, 1, 1, 2, 2, 3, 4, 2, 2,
  1, 0, 6, 6, 6, 5, 5, 3, 1, 3, 6, 4, 4, 6, 0, 4, 5, 6, 5, 5, 5,
];

describe('Constants', () => {
  test('ROWS = 6, COLS = 7, FIRST_PLAYER = r', () => {
    assert.equal(ROWS, 6);
    assert.equal(COLS, 7);
    assert.equal(FIRST_PLAYER, 'r');
  });
});

describe('setInList – edge and outside', () => {
  test('first and last valid index', () => {
    assert.deepEqual(setInList(['a', 'b', 'c'], 0, 'x'), ['x', 'b', 'c']);
    assert.deepEqual(setInList(['a', 'b', 'c'], 2, 'x'), ['a', 'b', 'x']);
  });

  test('index = length appends an element, original stays the same', () => {
    const list = ['a', 'b'];
    const result = setInList(list, 2, 'c');
    assert.deepEqual(result, ['a', 'b', 'c']);
    assert.deepEqual(list, ['a', 'b']);
  });

  test('index far outside extends the copy with holes, original stays the same', () => {
    const list = ['a', 'b'];
    const result = setInList(list, 5, 'x');
    assert.equal(result.length, 6);
    assert.equal(result[5], 'x');
    assert.deepEqual(list, ['a', 'b']);
  });

  test('negative index doesn\'t change any array element of the copy, original stays the same', () => {
    const list = ['a', 'b'];
    const result = setInList(list, -1, 'x');
    // With a negative index JS creates a named property; elements 0..n-1 stay the same.
    assert.deepEqual(Array.from(result), ['a', 'b']);
    assert.equal(result.length, 2);
    assert.deepEqual(list, ['a', 'b']);
    assert.equal(Object.hasOwn(list, '-1'), false);
    assert.notEqual(result, list);
  });

  test('nested elements at unchanged positions are shared (also at the edge index)', () => {
    const rows = [[1], [2], [3]];
    const result = setInList(rows, 2, [9]);
    assert.equal(result[0], rows[0]);
    assert.equal(result[1], rows[1]);
    assert.notEqual(result[2], rows[2]);
  });
});

describe('setInObj – edge cases', () => {
  test('unchanged nested attributes keep their reference, original stays the same', () => {
    const nested = { deep: [1] };
    const obj = { board: nested, next: 'r', status: 'playing' };
    const before = clone(obj);
    const result = setInObj(obj, 'next', 'b');
    assert.equal(result.board, nested);
    assert.equal(result.next, 'b');
    assert.deepEqual(obj, before);
  });

  test('same attribute with same value still gives a new object', () => {
    const obj = { a: 1 };
    const result = setInObj(obj, 'a', 1);
    assert.notEqual(result, obj);
    assert.deepEqual(result, { a: 1 });
  });
});

describe('createInitialState / newGame – independence', () => {
  test('two calls of createInitialState don\'t share row arrays', () => {
    const a = createInitialState();
    const b = createInitialState();
    assert.notEqual(a, b);
    assert.notEqual(a.board, b.board);
    for (let row = 0; row < ROWS; row++) assert.notEqual(a.board[row], b.board[row]);
  });

  test('the rows within a board are different arrays', () => {
    const { board } = createInitialState();
    for (let i = 0; i < ROWS; i++) {
      for (let j = i + 1; j < ROWS; j++) assert.notEqual(board[i], board[j]);
    }
  });

  test('newGame returns a fresh, independent state', () => {
    const a = newGame();
    const b = newGame();
    const c = createInitialState();
    assert.notEqual(a, b);
    assert.notEqual(a.board, c.board);
    for (let row = 0; row < ROWS; row++) {
      assert.notEqual(a.board[row], b.board[row]);
      assert.notEqual(a.board[row], c.board[row]);
    }
    assert.deepEqual(a, c);
  });

  test('a move in one game doesn\'t change another new game', () => {
    const a = dropPiece(createInitialState(), 3);
    const b = newGame();
    assert.equal(countPieces(a.board), 1);
    assert.equal(countPieces(b.board), 0);
  });
});

describe('dropPiece – stacking in a column', () => {
  test('6 pieces in one column stack from bottom to top, players alternate', () => {
    let state = createInitialState();
    const expected = ['r', 'b', 'r', 'b', 'r', 'b'];
    for (let i = 0; i < ROWS; i++) {
      state = dropPiece(state, 2);
      assert.equal(state.board[ROWS - 1 - i][2], expected[i], `piece ${i + 1}`);
      assert.equal(getLowestFreeRow(state.board, 2), i === ROWS - 1 ? -1 : ROWS - 2 - i);
      assert.equal(state.status, 'playing');
    }
    assert.deepEqual(state.board.map((row) => row[2]), ['b', 'r', 'b', 'r', 'b', 'r']);
  });

  test('edge columns 0 and 6 can also be filled to the top', () => {
    for (const column of [0, COLS - 1]) {
      const state = play(Array(ROWS).fill(column));
      assert.ok(state.board.every((row) => row[column] !== ''));
      assert.equal(getLowestFreeRow(state.board, column), -1);
    }
  });

  test('7th piece in a full column: same reference, content and next unchanged', () => {
    const full = play([4, 4, 4, 4, 4, 4]);
    const before = clone(full);
    const result = dropPiece(full, 4);
    assert.equal(result, full);
    assert.deepEqual(full, before);
    assert.equal(result.next, full.next);
  });

  test('full column doesn\'t block the neighboring columns', () => {
    const full = play([4, 4, 4, 4, 4, 4]);
    const next = dropPiece(full, 5);
    assert.notEqual(next, full);
    assert.equal(next.board[ROWS - 1][5], full.next);
  });
});

describe('dropPiece – invalid columns', () => {
  const invalid = [-1, COLS, 1.5, NaN, '3', undefined, null, Infinity, -Infinity, true, false, [3], {}, 3n];

  test('invalid columns return the same reference (empty board)', () => {
    const state = createInitialState();
    for (const column of invalid) {
      assert.equal(dropPiece(state, column), state, `column ${String(column)}`);
      assert.equal(getLowestFreeRow(state.board, column), -1, `column ${String(column)}`);
    }
  });

  test('invalid columns return the same reference (running game, content and next unchanged)', () => {
    const state = play([0, 1, 2]);
    const before = clone(state);
    for (const column of invalid) {
      assert.equal(dropPiece(state, column), state, `column ${String(column)}`);
    }
    assert.deepEqual(state, before);
    assert.equal(state.next, 'b');
  });

  test('valid edge columns 0 and 6 are accepted', () => {
    assert.equal(dropPiece(createInitialState(), 0).board[ROWS - 1][0], 'r');
    assert.equal(dropPiece(createInitialState(), COLS - 1).board[ROWS - 1][COLS - 1], 'r');
  });
});

describe('dropPiece – non-destructiveness (in depth)', () => {
  test('original state, original board and all original rows stay unchanged', () => {
    const state = play([0, 1, 0]);
    const before = clone(state);
    const boardRef = state.board;
    const rowRefs = state.board.slice();
    const next = dropPiece(state, 0);
    assert.deepEqual(state, before);
    assert.equal(state.board, boardRef);
    state.board.forEach((row, i) => assert.equal(row, rowRefs[i], `row ${i}`));
    assert.notEqual(next, state);
  });

  test('only the changed row is new, all other rows are shared (move into a middle row)', () => {
    const state = play([3, 3, 3]); // next piece lands in row 2
    const next = dropPiece(state, 3);
    const changed = next.board
      .map((row, i) => (row !== state.board[i] ? i : -1))
      .filter((i) => i !== -1);
    assert.deepEqual(changed, [2]);
    assert.notEqual(next.board, state.board);
  });

  test('earlier states in the history stay unchanged after further moves (basis for undo)', () => {
    const columns = [3, 3, 4, 2, 4, 4, 0, 6];
    const history = playWithHistory(columns);
    const snapshots = history.map(clone);
    play([1, 1, 5, 5]);
    history.forEach((state, i) => {
      assert.deepEqual(state, snapshots[i], `state ${i}`);
      assert.equal(countPieces(state.board), i);
    });
  });

  test('getStatus and getLowestFreeRow don\'t change the board', () => {
    const state = play([0, 0, 1, 1, 2, 2, 3]);
    const before = clone(state.board);
    getStatus(state.board);
    getLowestFreeRow(state.board, 0);
    assert.deepEqual(state.board, before);
  });
});

describe('dropPiece – win in all 4 directions (both colors)', () => {
  const cases = [
    { name: 'horizontal, red', columns: [0, 6, 1, 6, 2, 5, 3], winner: 'r' },
    { name: 'horizontal, blue', columns: [6, 0, 6, 1, 5, 2, 4, 3], winner: 'b' },
    { name: 'vertical, red', columns: [3, 4, 3, 4, 3, 4, 3], winner: 'r' },
    { name: 'vertical, blue', columns: [0, 1, 0, 1, 0, 1, 6, 1], winner: 'b' },
    { name: 'diagonal up-right, red', columns: [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3], winner: 'r' },
    { name: 'diagonal up-left, red', columns: [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3], winner: 'r' },
    { name: 'diagonal down-right, blue', columns: [0, 6, 4, 2, 1, 2, 5, 6, 6, 3, 1, 1, 3, 4, 4, 6, 0, 5, 0, 0], winner: 'b' },
  ];

  for (const { name, columns, winner } of cases) {
    test(`${name}: status won, winner ${winner}, next stays on the winner`, () => {
      const history = playWithHistory(columns);
      const beforeLast = history[history.length - 2];
      const state = history[history.length - 1];
      assert.equal(beforeLast.status, 'playing', 'before the last move the game is still running');
      assert.equal(state.status, 'won');
      assert.equal(state.winner, winner);
      assert.equal(state.next, winner);
      assert.deepEqual(getStatus(state.board), { status: 'won', winner });
    });
  }
});

describe('dropPiece – win with the last piece that fills the board', () => {
  test('before the 42nd move the game is still running, then full and won (win before draw)', () => {
    assert.equal(lastStoneWinSequence.length, ROWS * COLS);
    const history = playWithHistory(lastStoneWinSequence);
    const beforeLast = history[history.length - 2];
    const state = history[history.length - 1];
    assert.equal(countPieces(beforeLast.board), ROWS * COLS - 1);
    assert.equal(beforeLast.status, 'playing');
    assert.equal(countPieces(state.board), ROWS * COLS);
    assert.ok(state.board.every((row) => row.every((cell) => cell !== '')));
    assert.equal(state.status, 'won');
    assert.equal(state.winner, 'b');
    assert.equal(state.next, 'b');
  });
});

describe('dropPiece – draw', () => {
  test('getStatus of a full board without a win is draw', () => {
    const state = play(drawSequence);
    assert.deepEqual(getStatus(state.board), { status: 'draw', winner: null });
  });

  test('before the last move to the draw the game is still running', () => {
    const history = playWithHistory(drawSequence);
    assert.equal(history[history.length - 2].status, 'playing');
    assert.equal(history[history.length - 1].status, 'draw');
  });
});

describe('dropPiece – moves after game over', () => {
  test('after a win: every column (also invalid ones) returns the same reference, next stays on the winner', () => {
    const won = play([0, 0, 1, 1, 2, 2, 3]);
    assert.equal(won.status, 'won');
    const before = clone(won);
    for (const column of [0, 1, 2, 3, 4, 5, 6, -1, 7, NaN, null]) {
      const result = dropPiece(won, column);
      assert.equal(result, won, `column ${String(column)}`);
      assert.equal(result.next, 'r');
    }
    assert.deepEqual(won, before);
  });

  test('after a draw: every column returns the same reference, next stays on the last player', () => {
    const draw = play(drawSequence);
    assert.equal(draw.status, 'draw');
    const before = clone(draw);
    for (const column of [0, 1, 2, 3, 4, 5, 6, -1, 7, NaN, null]) {
      const result = dropPiece(draw, column);
      assert.equal(result, draw, `column ${String(column)}`);
      assert.equal(result.next, 'b');
    }
    assert.deepEqual(draw, before);
  });
});

describe('getLowestFreeRow', () => {
  test('empty columns: bottom row (index 5)', () => {
    const { board } = createInitialState();
    for (let column = 0; column < COLS; column++) assert.equal(getLowestFreeRow(board, column), ROWS - 1);
  });

  test('one row higher after each piece, -1 for a full column', () => {
    let state = createInitialState();
    for (let i = 0; i < ROWS; i++) {
      assert.equal(getLowestFreeRow(state.board, 1), ROWS - 1 - i);
      state = dropPiece(state, 1);
    }
    assert.equal(getLowestFreeRow(state.board, 1), -1);
  });

  test('empty cells as _ or space also count as free', () => {
    const board = Array.from({ length: ROWS }, () => Array(COLS).fill('_'));
    board[ROWS - 1][0] = 'r';
    board[ROWS - 1][1] = ' ';
    assert.equal(getLowestFreeRow(board, 0), ROWS - 2);
    assert.equal(getLowestFreeRow(board, 1), ROWS - 1);
  });
});
