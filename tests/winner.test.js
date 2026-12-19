import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { connect4Winner, isBoardFull, isEmptyCell } from '../src/winner.js';

const ROWS = 6;
const COLS = 7;
const EMPTY_SYMBOLS = ['', '_', ' '];

/** Empty 6×7 board (default: ''). */
function emptyBoard(empty = '') {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(empty));
}

/** Copy of the board with the given [row, col] positions set to element. */
function place(board, positions, element) {
  const copy = board.map((row) => [...row]);
  for (const [row, col] of positions) copy[row][col] = element;
  return copy;
}

const LINES = {
  horizontal: [0, 1],
  vertical: [1, 0],
  'diagonal ↘': [1, 1],
  'diagonal ↗': [-1, 1],
};

/** All positions of a line of the given length starting at (row, col). */
function linePositions(row, col, dRow, dCol, length) {
  return Array.from({ length }, (_, i) => [row + dRow * i, col + dCol * i]);
}

function inBounds([r, c]) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

/** All start positions where a line of the given length still fits into the board. */
function allStarts(dRow, dCol, length) {
  const starts = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (linePositions(r, c, dRow, dCol, length).every(inBounds)) starts.push([r, c]);
    }
  }
  return starts;
}

const other = (element) => (element === 'r' ? 'b' : 'r');

const fullDraw = () => [
  ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
  ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
  ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
  ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
  ['r', 'r', 'b', 'r', 'r', 'b', 'b'],
  ['b', 'b', 'r', 'b', 'b', 'r', 'r'],
];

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

  test('same result with spaces instead of underscores', () => {
    const spaces = testBoard.map((row) => row.map((cell) => (cell === '_' ? ' ' : cell)));
    assert.equal(connect4Winner('r', spaces), true);
    assert.equal(connect4Winner('b', spaces), false);
  });
});

for (const empty of EMPTY_SYMBOLS) {
  describe(`Exhaustive: every possible line of four/five/three (empty cells '${empty}')`, () => {
    for (const [name, [dRow, dCol]] of Object.entries(LINES)) {
      for (const element of ['r', 'b']) {
        test(`${name}: exactly 4 × '${element}' at every position is detected, opponent isn't`, () => {
          const starts = allStarts(dRow, dCol, 4);
          assert.ok(starts.length > 0);
          for (const [r, c] of starts) {
            const board = place(emptyBoard(empty), linePositions(r, c, dRow, dCol, 4), element);
            const where = `${name} from [${r},${c}]`;
            assert.equal(connect4Winner(element, board), true, where);
            assert.equal(connect4Winner(other(element), board), false, `${where} (opponent)`);
          }
        });

        test(`${name}: 5 × '${element}' at every position counts as a win`, () => {
          for (const [r, c] of allStarts(dRow, dCol, 5)) {
            const board = place(emptyBoard(empty), linePositions(r, c, dRow, dCol, 5), element);
            assert.equal(connect4Winner(element, board), true, `${name} from [${r},${c}]`);
            assert.equal(connect4Winner(other(element), board), false);
          }
        });

        test(`${name}: only 3 × '${element}' at every position is not a win`, () => {
          for (const [r, c] of allStarts(dRow, dCol, 3)) {
            const board = place(emptyBoard(empty), linePositions(r, c, dRow, dCol, 3), element);
            assert.equal(connect4Winner(element, board), false, `${name} from [${r},${c}]`);
            assert.equal(connect4Winner(other(element), board), false);
          }
        });

        test(`${name}: 4 × '${element}', bounded by the opponent at both extensions`, () => {
          for (const [r, c] of allStarts(dRow, dCol, 4)) {
            const board = place(emptyBoard(empty), linePositions(r, c, dRow, dCol, 4), element);
            const before = [r - dRow, c - dCol];
            const after = [r + 4 * dRow, c + 4 * dCol];
            const bounded = place(board, [before, after].filter(inBounds), other(element));
            assert.equal(connect4Winner(element, bounded), true, `${name} from [${r},${c}]`);
            assert.equal(connect4Winner(other(element), bounded), false);
          }
        });
      }
    }
  });

  describe(`Interrupted by the other color or a gap, at every position (empty cells '${empty}')`, () => {
    for (const [name, [dRow, dCol]] of Object.entries(LINES)) {
      for (const element of ['r', 'b']) {
        test(`${name}: X X opponent X and X opponent X X are not a win for '${element}'`, () => {
          for (const [r, c] of allStarts(dRow, dCol, 4)) {
            const positions = linePositions(r, c, dRow, dCol, 4);
            for (const breakIndex of [1, 2]) {
              const board = place(emptyBoard(empty), positions, element);
              const [br, bc] = positions[breakIndex];
              board[br][bc] = other(element);
              const where = `${name} from [${r},${c}], interruption at position ${breakIndex}`;
              assert.equal(connect4Winner(element, board), false, where);
              assert.equal(connect4Winner(other(element), board), false, where);
            }
          }
        });

        test(`${name}: four '${element}' with a gap in between are not a win`, () => {
          for (const [r, c] of allStarts(dRow, dCol, 4)) {
            const positions = linePositions(r, c, dRow, dCol, 4);
            for (const gapIndex of [1, 2]) {
              const board = place(emptyBoard(empty), positions, element);
              const [gr, gc] = positions[gapIndex];
              board[gr][gc] = empty;
              assert.equal(connect4Winner(element, board), false, `${name} from [${r},${c}], gap ${gapIndex}`);
            }
          }
        });
      }
    }
  });
}

describe('connect4Winner – full lines and special cases', () => {
  test('whole bottom row (7 × r) is a win', () => {
    const board = place(emptyBoard(), linePositions(5, 0, 0, 1, 7), 'r');
    assert.equal(connect4Winner('r', board), true);
    assert.equal(connect4Winner('b', board), false);
  });

  test('whole column (6 × b) is a win', () => {
    const board = place(emptyBoard(), linePositions(0, 3, 1, 0, 6), 'b');
    assert.equal(connect4Winner('b', board), true);
    assert.equal(connect4Winner('r', board), false);
  });

  test('longest diagonals ↘ and ↗ (6 pieces) are a win', () => {
    const down = place(emptyBoard(), linePositions(0, 0, 1, 1, 6), 'r');
    const up = place(emptyBoard(), linePositions(5, 0, -1, 1, 6), 'b');
    assert.equal(connect4Winner('r', down), true);
    assert.equal(connect4Winner('b', up), true);
  });

  test('empty element never wins, not even on a board full of empty cells', () => {
    for (const empty of EMPTY_SYMBOLS) {
      const board = emptyBoard(empty);
      for (const e of EMPTY_SYMBOLS) assert.equal(connect4Winner(e, board), false, `element '${e}', cell '${empty}'`);
    }
  });

  test('board size is taken from the array (4×4 and 7×6)', () => {
    const small = place(Array.from({ length: 4 }, () => Array(4).fill('')), [[0, 0], [1, 1], [2, 2], [3, 3]], 'b');
    assert.equal(connect4Winner('b', small), true);
    const tall = place(Array.from({ length: 7 }, () => Array(6).fill('')), [[3, 5], [4, 5], [5, 5], [6, 5]], 'r');
    assert.equal(connect4Winner('r', tall), true);
  });

  test('winning, non-winning and broken boards stay unchanged', () => {
    const boards = [
      place(emptyBoard(), linePositions(5, 1, -1, 1, 4), 'b'),
      place(emptyBoard('_'), linePositions(5, 0, 0, 1, 3), 'r'),
      [['r'], null, ['r'], ['r']],
    ];
    for (const board of boards) {
      const before = JSON.stringify(board);
      connect4Winner('r', board);
      connect4Winner('b', board);
      assert.equal(JSON.stringify(board), before);
    }
  });
});

describe('isBoardFull', () => {
  test('empty board is not full', () => {
    for (const empty of EMPTY_SYMBOLS) assert.equal(isBoardFull(emptyBoard(empty)), false);
  });

  test('full board without a win: full, nobody wins (draw)', () => {
    assert.equal(isBoardFull(fullDraw()), true);
    assert.equal(connect4Winner('r', fullDraw()), false);
    assert.equal(connect4Winner('b', fullDraw()), false);
  });

  for (const empty of EMPTY_SYMBOLS) {
    test(`a single gap '${empty}' at each of the 42 positions: not full`, () => {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const board = fullDraw();
          board[r][c] = empty;
          assert.equal(isBoardFull(board), false, `gap [${r},${c}]`);
        }
      }
    });
  }

  test('full board with a win: full and connect4Winner true', () => {
    const board = place(fullDraw(), linePositions(5, 0, 0, 1, 4), 'r');
    assert.equal(isBoardFull(board), true);
    assert.equal(connect4Winner('r', board), true);
  });

  test('isBoardFull doesn\'t change the board', () => {
    const board = fullDraw();
    board[0][0] = '';
    const before = JSON.stringify(board);
    isBoardFull(board);
    isBoardFull(fullDraw());
    assert.equal(JSON.stringify(board), before);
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
