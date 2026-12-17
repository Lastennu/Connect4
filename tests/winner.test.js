import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { connect4Winner, isBoardFull, isEmptyCell } from '../src/winner.js';

/** Creates an empty 6×7 board with the given empty-cell symbol. */
function emptyBoard(empty = '') {
  return Array.from({ length: 6 }, () => Array(7).fill(empty));
}

/** Places pieces given [row, col, element] triples (non-destructive). */
function withPieces(board, pieces) {
  const copy = board.map((row) => [...row]);
  for (const [row, col, element] of pieces) copy[row][col] = element;
  return copy;
}

describe('connect4Winner – grader example from W10', () => {
  const testBoard = [
    ['_', '_', '_', '_', '_', '_', '_'],
    ['_', '_', '_', '_', '_', '_', '_'],
    ['_', '_', '_', '_', 'r', '_', '_'],
    ['_', '_', '_', 'r', 'r', 'b', 'b'],
    ['_', '_', 'r', 'b', 'r', 'r', 'b'],
    ['b', 'b', 'b', 'r', 'r', 'b', 'b'],
  ];

  test("connect4Winner('r', testBoard) === true", () => {
    assert.equal(connect4Winner('r', testBoard), true);
  });

  test("connect4Winner('b', testBoard) === false", () => {
    assert.equal(connect4Winner('b', testBoard), false);
  });
});

describe('connect4Winner – directions', () => {
  test('horizontal', () => {
    const board = withPieces(emptyBoard(), [[5, 1, 'r'], [5, 2, 'r'], [5, 3, 'r'], [5, 4, 'r']]);
    assert.equal(connect4Winner('r', board), true);
    assert.equal(connect4Winner('b', board), false);
  });

  test('vertical', () => {
    const board = withPieces(emptyBoard(), [[2, 3, 'b'], [3, 3, 'b'], [4, 3, 'b'], [5, 3, 'b']]);
    assert.equal(connect4Winner('b', board), true);
    assert.equal(connect4Winner('r', board), false);
  });

  test('diagonal ↘ (top left to bottom right)', () => {
    const board = withPieces(emptyBoard(), [[2, 1, 'r'], [3, 2, 'r'], [4, 3, 'r'], [5, 4, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('diagonal ↗ (bottom left to top right)', () => {
    const board = withPieces(emptyBoard(), [[5, 1, 'b'], [4, 2, 'b'], [3, 3, 'b'], [2, 4, 'b']]);
    assert.equal(connect4Winner('b', board), true);
  });
});

describe('connect4Winner – edges and corners', () => {
  test('horizontal at the left edge of the bottom row', () => {
    const board = withPieces(emptyBoard(), [[5, 0, 'r'], [5, 1, 'r'], [5, 2, 'r'], [5, 3, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('horizontal at the right edge of the top row', () => {
    const board = withPieces(emptyBoard(), [[0, 3, 'r'], [0, 4, 'r'], [0, 5, 'r'], [0, 6, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('vertical in the left column at the top', () => {
    const board = withPieces(emptyBoard(), [[0, 0, 'b'], [1, 0, 'b'], [2, 0, 'b'], [3, 0, 'b']]);
    assert.equal(connect4Winner('b', board), true);
  });

  test('vertical in the right column at the bottom', () => {
    const board = withPieces(emptyBoard(), [[2, 6, 'b'], [3, 6, 'b'], [4, 6, 'b'], [5, 6, 'b']]);
    assert.equal(connect4Winner('b', board), true);
  });

  test('diagonal from the top left corner', () => {
    const board = withPieces(emptyBoard(), [[0, 0, 'r'], [1, 1, 'r'], [2, 2, 'r'], [3, 3, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('diagonal up to the bottom right corner', () => {
    const board = withPieces(emptyBoard(), [[2, 3, 'r'], [3, 4, 'r'], [4, 5, 'r'], [5, 6, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('diagonal from the bottom left corner', () => {
    const board = withPieces(emptyBoard(), [[5, 0, 'b'], [4, 1, 'b'], [3, 2, 'b'], [2, 3, 'b']]);
    assert.equal(connect4Winner('b', board), true);
  });

  test('diagonal up to the top right corner', () => {
    const board = withPieces(emptyBoard(), [[3, 3, 'b'], [2, 4, 'b'], [1, 5, 'b'], [0, 6, 'b']]);
    assert.equal(connect4Winner('b', board), true);
  });
});

describe('connect4Winner – special cases', () => {
  test('five in a row counts as a win', () => {
    const board = withPieces(emptyBoard(), [[5, 1, 'r'], [5, 2, 'r'], [5, 3, 'r'], [5, 4, 'r'], [5, 5, 'r']]);
    assert.equal(connect4Winner('r', board), true);
  });

  test('only three in a row is not a win', () => {
    const board = withPieces(emptyBoard(), [
      [5, 0, 'r'], [5, 1, 'r'], [5, 2, 'r'],
      [4, 4, 'r'], [3, 4, 'r'], [2, 4, 'r'],
      [2, 0, 'r'], [3, 1, 'r'], [4, 2, 'r'],
    ]);
    assert.equal(connect4Winner('r', board), false);
  });

  test('mixed colors: r r b r is not a win, four b in a row is', () => {
    const board = withPieces(emptyBoard(), [
      [5, 0, 'r'], [5, 1, 'r'], [5, 2, 'b'], [5, 3, 'r'],
      [4, 3, 'b'], [4, 4, 'b'], [4, 5, 'b'], [4, 6, 'b'],
    ]);
    assert.equal(connect4Winner('r', board), false);
    assert.equal(connect4Winner('b', board), true);
  });

  test('empty board: no winner', () => {
    assert.equal(connect4Winner('r', emptyBoard()), false);
    assert.equal(connect4Winner('b', emptyBoard('_')), false);
  });

  test("'_' and ' ' as empty cells don't break a line and don't win themselves", () => {
    const underscore = [
      ['_', '_', '_', '_'],
      ['_', '_', '_', '_'],
      ['_', '_', '_', '_'],
      ['_', '_', '_', '_'],
    ];
    assert.equal(connect4Winner('_', underscore), false);
    assert.equal(connect4Winner(' ', emptyBoard(' ')), false);
    assert.equal(connect4Winner('', emptyBoard()), false);

    const gap = withPieces(emptyBoard('_'), [[5, 0, 'r'], [5, 1, 'r'], [5, 3, 'r'], [5, 4, 'r']]);
    assert.equal(connect4Winner('r', gap), false);
  });

  test('board size is taken from the array (4×4 and 7×6)', () => {
    const small = withPieces(Array.from({ length: 4 }, () => Array(4).fill('')), [[0, 0, 'b'], [1, 1, 'b'], [2, 2, 'b'], [3, 3, 'b']]);
    assert.equal(connect4Winner('b', small), true);
    const tall = withPieces(Array.from({ length: 7 }, () => Array(6).fill('')), [[3, 5, 'r'], [4, 5, 'r'], [5, 5, 'r'], [6, 5, 'r']]);
    assert.equal(connect4Winner('r', tall), true);
  });

  test('doesn\'t change the board', () => {
    const board = withPieces(emptyBoard(), [[5, 1, 'r'], [5, 2, 'r'], [5, 3, 'r'], [5, 4, 'r']]);
    const before = JSON.stringify(board);
    connect4Winner('r', board);
    assert.equal(JSON.stringify(board), before);
  });
});

describe('isBoardFull', () => {
  test('empty board is not full', () => {
    assert.equal(isBoardFull(emptyBoard()), false);
    assert.equal(isBoardFull(emptyBoard('_')), false);
  });

  test('partly filled board is not full', () => {
    const board = emptyBoard();
    for (let col = 0; col < 7; col++) board[5][col] = col % 2 ? 'r' : 'b';
    board[0][3] = '';
    assert.equal(isBoardFull(board), false);
  });

  test('full board without a win (draw)', () => {
    // rr/bb blocks per column, shifted per row: no four equal pieces in a line
    const full = [
      ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
      ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
      ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
      ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
      ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
      ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
    ];
    assert.equal(isBoardFull(full), true);
    assert.equal(connect4Winner('r', full), false);
    assert.equal(connect4Winner('b', full), false);
  });
});

describe('Robust handling of broken boards or boards with rows of different lengths', () => {
  test("connect4Winner with a null row doesn't throw ([['r'], null, ['r'], ['r']])", () => {
    const board = [['r'], null, ['r'], ['r']];
    assert.doesNotThrow(() => connect4Winner('r', board));
    // The null row breaks the vertical line: only 1 or 2 in a row
    assert.equal(connect4Winner('r', board), false);
  });

  test('connect4Winner with an undefined row and rows that aren\'t arrays', () => {
    assert.doesNotThrow(() => connect4Winner('r', [['r', 'r'], undefined, 'x', ['r']]));
    assert.equal(connect4Winner('r', [['r', 'r'], undefined, 'x', ['r']]), false);
  });

  test('connect4Winner detects a win even with rows of different lengths', () => {
    const board = [
      ['b'],
      ['b', 'r'],
      ['b', 'r', 'r'],
      ['b', 'r', 'r', 'r', 'r'],
    ];
    assert.equal(connect4Winner('b', board), true);
    assert.equal(connect4Winner('r', board), true);
  });

  test('connect4Winner: rows of different lengths without a win', () => {
    const board = [['r', 'b', 'r'], ['b'], ['r', 'b']];
    assert.equal(connect4Winner('r', board), false);
    assert.equal(connect4Winner('b', board), false);
  });

  test('isBoardFull([[]]) and isBoardFull([]) are false', () => {
    assert.equal(isBoardFull([[]]), false);
    assert.equal(isBoardFull([]), false);
  });

  test('isBoardFull with an invalid row is false', () => {
    assert.equal(isBoardFull([['r', 'b'], null]), false);
  });
});

describe('isEmptyCell', () => {
  test("'', '_', ' ' and null/undefined count as empty", () => {
    for (const cell of ['', '_', ' ', null, undefined]) assert.equal(isEmptyCell(cell), true);
  });

  test("'r' and 'b' don't count as empty", () => {
    assert.equal(isEmptyCell('r'), false);
    assert.equal(isEmptyCell('b'), false);
  });
});
