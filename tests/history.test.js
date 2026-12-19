// Tests for step 5 (multiple undo). The move sequences for wins and draws
// are the ones checked in tests/game.test.js.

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

function playAll(columns, appState = createAppState()) {
  return columns.reduce((current, column) => playMove(current, column), appState);
}

/** All app states along a game, initial state first. */
function statesAlong(columns) {
  const list = [createAppState()];
  for (const column of columns) list.push(playMove(list[list.length - 1], column));
  return list;
}

const countPieces = (board) => board.flat().filter((cell) => cell !== '').length;

const RED_HORIZONTAL = [0, 6, 1, 6, 2, 5, 3];
const RED_HORIZONTAL_ALT = [0, 0, 1, 1, 2, 2, 3];
const RED_VERTICAL = [3, 4, 3, 4, 3, 4, 3];
const RED_DIAG_UP_RIGHT = [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3];
const RED_DIAG_UP_LEFT = [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3];
const BLUE_HORIZONTAL = [6, 0, 6, 1, 5, 2, 4, 3];
const BLUE_VERTICAL = [0, 1, 0, 1, 0, 1, 6, 1];
const BLUE_DIAG_DOWN_RIGHT = [0, 6, 4, 2, 1, 2, 5, 6, 6, 3, 1, 1, 3, 4, 4, 6, 0, 5, 0, 0];
const DRAW_SEQUENCE = [
  2, 4, 5, 5, 6, 4, 6, 2, 0, 1, 3, 4, 4, 5, 3, 4, 6, 4, 0, 3, 1,
  5, 2, 1, 2, 1, 1, 1, 0, 0, 2, 6, 6, 3, 6, 3, 0, 0, 3, 2, 5, 5,
];
// 42 moves: the 42nd piece fills the board and makes blue win (win before draw).
const LAST_STONE_WIN = [
  1, 0, 3, 0, 2, 3, 0, 4, 4, 0, 1, 3, 2, 1, 1, 2, 2, 3, 4, 2, 2,
  1, 0, 6, 6, 6, 5, 5, 3, 1, 3, 6, 4, 4, 6, 0, 4, 5, 6, 5, 5, 5,
];

describe('canUndo', () => {
  test('empty history and not an array: false', () => {
    assert.equal(canUndo([]), false);
    for (const value of [null, undefined, '', 0, false, 'abc', 3, {}, { length: 1 }]) assert.equal(canUndo(value), false);
  });

  test('1 element and several elements: true', () => {
    assert.equal(canUndo([{}]), true);
    assert.equal(canUndo([{}, {}, {}]), true);
  });

  test('doesn\'t change the history', () => {
    const seq = [{ id: 1 }, { id: 2 }];
    const before = clone(seq);
    canUndo(seq);
    canUndo([]);
    assert.deepEqual(seq, before);
  });
});

describe('pushHistory', () => {
  test('on empty history: exactly one entry, same reference', () => {
    const state = { id: 1 };
    const result = pushHistory([], state);
    assert.equal(result.length, 1);
    assert.equal(result[0], state);
  });

  test('on 1 element and on several elements: appends at the end', () => {
    const a = { id: 1 };
    const b = { id: 2 };
    const c = { id: 3 };
    assert.deepEqual(pushHistory([a], b), [a, b]);
    const result = pushHistory([a, b], c);
    assert.equal(result.length, 3);
    assert.equal(result[0], a);
    assert.equal(result[1], b);
    assert.equal(result[2], c);
  });

  test('changes neither an empty nor a filled input history', () => {
    const empty = [];
    pushHistory(empty, { id: 1 });
    assert.deepEqual(empty, []);
    const seq = [{ id: 1 }];
    const before = clone(seq);
    const result = pushHistory(seq, { id: 2 });
    assert.deepEqual(seq, before);
    assert.notEqual(result, seq);
  });
});

describe('popHistory', () => {
  test('1 element: state returned, rest is an empty history (new array)', () => {
    const only = { id: 1 };
    const seq = [only];
    const result = popHistory(seq);
    assert.equal(result.state, only);
    assert.deepEqual(result.stateSeq, []);
    assert.notEqual(result.stateSeq, seq);
    assert.deepEqual(seq, [only]);
  });

  test('several elements: last state, rest in the same order', () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    const seq = [...items];
    const result = popHistory(seq);
    assert.equal(result.state, items[3]);
    assert.equal(result.stateSeq.length, 3);
    result.stateSeq.forEach((s, i) => assert.equal(s, items[i]));
    assert.deepEqual(seq, items);
  });

  test('empty history: state is null, history stays the same', () => {
    const seq = [];
    const result = popHistory(seq);
    assert.equal(result.state, null);
    assert.equal(result.stateSeq, seq);
    assert.deepEqual(popHistory(undefined), { state: null, stateSeq: undefined });
  });

  test('push and pop cancel each other out (same content, same history)', () => {
    const seq = [{ id: 1 }];
    const state = { id: 2 };
    const result = popHistory(pushHistory(seq, state));
    assert.equal(result.state, state);
    assert.deepEqual(result.stateSeq, seq);
  });
});

describe('createAppState', () => {
  test('initial state: 6×7 empty board, playing, red starts, empty history', () => {
    const app = createAppState();
    assert.equal(app.state.board.length, 6);
    assert.ok(app.state.board.every((row) => row.length === 7 && row.every((cell) => cell === '')));
    assert.equal(app.state.status, 'playing');
    assert.equal(app.state.next, 'r');
    assert.equal(app.state.winner, null);
    assert.deepEqual(app.stateSeq, []);
    assert.equal(canUndo(app.stateSeq), false);
  });

  test('two calls return independent app states', () => {
    const a = createAppState();
    const b = createAppState();
    assert.notEqual(a, b);
    assert.notEqual(a.state, b.state);
    assert.notEqual(a.state.board, b.state.board);
    assert.notEqual(a.stateSeq, b.stateSeq);
    const aAfter = playMove(a, 3);
    assert.equal(aAfter.state.board[5][3], 'r');
    assert.ok(b.state.board.every((row) => row.every((cell) => cell === '')));
    assert.deepEqual(b.stateSeq, []);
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

  test('original app state and original history stay unchanged', () => {
    const app = playAll([0, 1]);
    const before = clone(app);
    const seqBefore = app.stateSeq;
    playMove(app, 2);
    assert.deepEqual(app, before);
    assert.equal(app.stateSeq, seqBefore);
    assert.equal(app.stateSeq.length, 2);
  });
});

describe('playMove – ignored moves don\'t extend the history', () => {
  test('invalid columns of all kinds', () => {
    const app = playAll([2, 3, 4]);
    for (const column of [-1, 7, 100, 1.5, NaN, Infinity, '3', null, undefined, true, [3], {}, 3n]) {
      const result = playMove(app, column);
      assert.equal(result, app, 'column ' + String(column));
      assert.equal(result.stateSeq.length, 3);
    }
  });

  test('full column, also after an earlier undo', () => {
    let app = playAll([5, 5, 5, 5, 5, 5]);
    assert.equal(app.state.status, 'playing');
    assert.equal(playMove(app, 5), app);
    assert.equal(app.stateSeq.length, 6);
    app = undoMove(app);
    app = playMove(app, 5); // full again
    assert.equal(playMove(app, 5), app);
    assert.equal(app.stateSeq.length, 6);
  });

  test('after a win in all directions (red and blue)', () => {
    for (const [name, columns] of [
      ['red horizontal', RED_HORIZONTAL],
      ['red vertical', RED_VERTICAL],
      ['red diagonal ↗', RED_DIAG_UP_RIGHT],
      ['red diagonal ↖', RED_DIAG_UP_LEFT],
      ['blue horizontal', BLUE_HORIZONTAL],
      ['blue vertical', BLUE_VERTICAL],
      ['blue diagonal ↘', BLUE_DIAG_DOWN_RIGHT],
    ]) {
      const app = playAll(columns);
      assert.equal(app.state.status, 'won', name);
      for (let col = 0; col < 7; col++) {
        assert.equal(playMove(app, col), app, name + ', column ' + col);
      }
      assert.equal(app.stateSeq.length, columns.length, name);
    }
  });

  test('win with the 42nd piece (full board): nothing in the history', () => {
    const app = playAll(LAST_STONE_WIN);
    assert.equal(app.state.status, 'won');
    assert.equal(app.state.winner, 'b');
    assert.equal(playMove(app, LAST_STONE_WIN[41]), app);
    assert.equal(app.stateSeq.length, 42);
  });

  test('after a draw: nothing in the history', () => {
    const app = playAll(DRAW_SEQUENCE);
    assert.equal(app.state.status, 'draw');
    for (let col = 0; col < 7; col++) assert.equal(playMove(app, col), app);
    assert.equal(app.stateSeq.length, 42);
  });

  test('ignored moves don\'t switch the player and don\'t change the state', () => {
    const app = playAll([0, 0, 0, 0, 0, 0]);
    const before = clone(app);
    playMove(app, 0);
    playMove(app, -1);
    assert.deepEqual(app, before);
    assert.equal(app.state.next, 'r');
  });
});

describe('undoMove – multiple times back to the start', () => {
  test('step by step identical to the game states of the game, then no-op', () => {
    const moves = [3, 3, 2, 4, 2, 5, 6];
    const along = statesAlong(moves);
    let app = along[along.length - 1];
    for (let i = moves.length; i > 0; i--) {
      app = undoMove(app);
      assert.equal(app.state, along[i - 1].state, 'after undo to state ' + (i - 1));
      assert.deepEqual(app.stateSeq, along[i - 1].stateSeq);
      assert.equal(countPieces(app.state.board), i - 1);
    }
    assert.equal(canUndo(app.stateSeq), false);
    assert.equal(app.state.next, 'r');
    const extra = undoMove(app);
    assert.equal(extra, app);
    assert.equal(undoMove(extra), app);
  });

  test('original app state stays unchanged on undo', () => {
    const app = playAll([0, 1, 2]);
    const before = clone(app);
    undoMove(app);
    assert.deepEqual(app, before);
  });

  test('42 times undo after a draw leads to the empty board', () => {
    let app = playAll(DRAW_SEQUENCE);
    for (let i = 42; i > 0; i--) {
      assert.equal(canUndo(app.stateSeq), true, 'before undo no. ' + (43 - i));
      app = undoMove(app);
      assert.equal(countPieces(app.state.board), i - 1);
    }
    assert.equal(canUndo(app.stateSeq), false);
    assert.equal(app.state.status, 'playing');
    assert.equal(app.state.next, 'r');
    assert.equal(undoMove(app), app);
  });
});

describe('undoMove – after a win', () => {
  const cases = [
    ['red horizontal', RED_HORIZONTAL, 'r'],
    ['red horizontal (variant)', RED_HORIZONTAL_ALT, 'r'],
    ['red vertical', RED_VERTICAL, 'r'],
    ['red diagonal ↗', RED_DIAG_UP_RIGHT, 'r'],
    ['red diagonal ↖', RED_DIAG_UP_LEFT, 'r'],
    ['blue horizontal', BLUE_HORIZONTAL, 'b'],
    ['blue vertical', BLUE_VERTICAL, 'b'],
    ['blue diagonal ↘', BLUE_DIAG_DOWN_RIGHT, 'b'],
    ['blue with the 42nd piece', LAST_STONE_WIN, 'b'],
  ];

  for (const [name, columns, winner] of cases) {
    test(name + ': playing, winner null, winner to move again, different move possible', () => {
      const along = statesAlong(columns);
      const won = along[along.length - 1];
      assert.equal(won.state.status, 'won', name);
      assert.equal(won.state.winner, winner, name);

      const undone = undoMove(won);
      const beforeWin = along[along.length - 2];
      assert.equal(undone.state, beforeWin.state, name);
      assert.equal(undone.state.status, 'playing', name);
      assert.equal(undone.state.winner, null, name);
      assert.equal(undone.state.next, winner, name);
      assert.equal(undone.stateSeq.length, columns.length - 1, name);

      // Another move after undo is accepted. If possible in another
      // column; for the win with the 42nd piece only the winning column is still free,
      // so it is played there (board full again afterwards, but not won).
      const winColumn = columns[columns.length - 1];
      const other = [0, 1, 2, 3, 4, 5, 6].find(
        (col) => col !== winColumn && undone.state.board[0][col] === ''
      );
      const nextColumn = other ?? winColumn;
      const continued = playMove(undone, nextColumn);
      assert.notEqual(continued, undone, name);
      assert.equal(countPieces(continued.state.board), columns.length, name);
      assert.equal(continued.stateSeq.length, columns.length, name);
      if (other !== undefined) {
        assert.ok(continued.state.status === 'playing' || continued.state.winner === winner, name);
      } else {
        assert.equal(continued.state.board[0][winColumn] !== '', true, name);
      }

      // The same move as before leads to a win again
      const again = playMove(undone, winColumn);
      assert.equal(again.state.status, 'won', name);
      assert.equal(again.state.winner, winner, name);
    });
  }

  test('undo twice after a win: two moves back, correct player', () => {
    const along = statesAlong(RED_DIAG_UP_RIGHT);
    const won = along[along.length - 1];
    const twice = undoMove(undoMove(won));
    assert.equal(twice.state, along[along.length - 3].state);
    assert.equal(twice.state.next, 'b');
    assert.equal(twice.state.status, 'playing');
  });
});

describe('undoMove – after a 42-move draw', () => {
  test('41 pieces, playing, winner null, blue to move', () => {
    const along = statesAlong(DRAW_SEQUENCE);
    const draw = along[42];
    assert.equal(draw.state.status, 'draw');
    const undone = undoMove(draw);
    assert.equal(undone.state, along[41].state);
    assert.equal(countPieces(undone.state.board), 41);
    assert.equal(undone.state.status, 'playing');
    assert.equal(undone.state.winner, null);
    assert.equal(undone.state.next, 'b');
    assert.equal(undone.stateSeq.length, 41);
  });

  test('another move possible afterwards: same move gives a draw again', () => {
    const undone = undoMove(playAll(DRAW_SEQUENCE));
    const lastColumn = DRAW_SEQUENCE[41];
    const again = playMove(undone, lastColumn);
    assert.notEqual(again, undone);
    assert.equal(again.state.status, 'draw');
    assert.equal(again.stateSeq.length, 42);
    // and back again
    const back = undoMove(again);
    assert.equal(back.state, undone.state);
  });

  test('after undo the last column is the only one with a free cell', () => {
    const undone = undoMove(playAll(DRAW_SEQUENCE));
    const free = [0, 1, 2, 3, 4, 5, 6].filter((col) => undone.state.board[0][col] === '');
    assert.deepEqual(free, [DRAW_SEQUENCE[41]]);
  });
});

describe('resetGame', () => {
  test('is the same as createAppState and doesn\'t change the old app state', () => {
    const app = playAll(RED_HORIZONTAL_ALT);
    const before = clone(app);
    assert.deepEqual(resetGame(), createAppState());
    assert.deepEqual(app, before);
  });

  test('after a win and after a draw: empty history, fresh board, canUndo false', () => {
    for (const columns of [RED_DIAG_UP_RIGHT, DRAW_SEQUENCE, [0]]) {
      const app = playAll(columns);
      const before = clone(app);
      const reset = resetGame();
      assert.deepEqual(reset.stateSeq, []);
      assert.equal(canUndo(reset.stateSeq), false);
      assert.equal(countPieces(reset.state.board), 0);
      assert.equal(reset.state.status, 'playing');
      assert.equal(reset.state.next, 'r');
      assert.equal(reset.state.winner, null);
      assert.deepEqual(app, before, 'old app state changed');
    }
  });

  test('two resets are independent, history separate afterwards', () => {
    const a = resetGame();
    const b = resetGame();
    assert.notEqual(a.stateSeq, b.stateSeq);
    const aPlayed = playMove(a, 0);
    assert.equal(aPlayed.stateSeq.length, 1);
    assert.equal(b.stateSeq.length, 0);
    assert.equal(undoMove(b), b);
  });
});

describe('Branching of the history after undo + new move', () => {
  test('new branch doesn\'t change older history entries', () => {
    const along = statesAlong([0, 1, 2, 3]);
    const snapshots = along.map((app) => clone(app.state));

    let app = along[4];
    app = undoMove(app); // back to the state after 3 moves
    app = undoMove(app); // back to the state after 2 moves
    const branchBase = app;
    app = playMove(app, 6);
    app = playMove(app, 5);

    // History of the new branch: start, after 1, after 2 moves
    assert.equal(app.stateSeq.length, 4);
    assert.equal(app.stateSeq[0], along[0].state);
    assert.equal(app.stateSeq[1], along[1].state);
    assert.equal(app.stateSeq[2], along[2].state);
    assert.notEqual(app.stateSeq, branchBase.stateSeq);

    // All old game states unchanged in content
    along.forEach((old, i) => assert.deepEqual(old.state, snapshots[i], 'old state ' + i));

    // Undo in the new branch goes back past the branch point
    let back = undoMove(app);
    back = undoMove(back);
    assert.equal(back.state, along[2].state);
    back = undoMove(back);
    assert.equal(back.state, along[1].state);
    assert.equal(back.stateSeq.length, 1);
  });

  test('undo after a win, different move, then undo again', () => {
    const along = statesAlong(BLUE_VERTICAL);
    let app = undoMove(along[along.length - 1]);
    const beforeWin = app;
    app = playMove(app, 2);
    assert.equal(app.state.status, 'playing');
    assert.equal(app.state.board[5][2], 'b');
    const undone = undoMove(app);
    assert.equal(undone.state, beforeWin.state);
    assert.deepEqual(undone.stateSeq, beforeWin.stateSeq);
  });
});
