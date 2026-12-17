/**
 * Game logic for Connect Four as pure, non-destructive functions.
 *
 * State (GameState):
 *   {
 *     board:  6×7 array (rows from top to bottom), cells '', 'r' or 'b'
 *     next:   'r' | 'b'   – whose turn it is (red starts)
 *     status: 'playing' | 'won' | 'draw'
 *     winner: 'r' | 'b' | null
 *   }
 *
 * No function changes the state it gets; changes go through
 * setInList/setInObj so earlier states stay available for undo.
 */

import { setInList, setInObj } from './immutable.js';
import { connect4Winner, isBoardFull, isEmptyCell } from './winner.js';

export const ROWS = 6;
export const COLS = 7;

/** Player who starts. */
export const FIRST_PLAYER = 'r';

/** Creates an empty board with ROWS rows and COLS columns. */
function createEmptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(''));
}

/**
 * Returns the other player.
 * @param {'r'|'b'} player
 * @returns {'r'|'b'}
 */
export function otherPlayer(player) {
  return player === 'r' ? 'b' : 'r';
}

/**
 * Creates the initial state: empty board, red to move.
 * @returns {{board: string[][], next: string, status: string, winner: null}}
 */
export function createInitialState() {
  return {
    board: createEmptyBoard(),
    next: FIRST_PLAYER,
    status: 'playing',
    winner: null,
  };
}

/**
 * Starts a new game. Same as createInitialState(); the undo history
 * is cleared by the caller in step 5.
 * @returns {{board: string[][], next: string, status: string, winner: null}}
 */
export function newGame() {
  return createInitialState();
}

/**
 * Checks whether column is a valid column number.
 * The game is fixed at 6×7 (ROWS×COLS), so the number of columns is not
 * taken from the board.
 * @param {*} column
 * @returns {boolean}
 */
function isValidColumn(column) {
  return Number.isInteger(column) && column >= 0 && column < COLS;
}

/**
 * Finds the lowest free cell in a column.
 * @param {string[][]} board
 * @param {number} column
 * @returns {number} row index, or -1 if the column is full or invalid
 */
export function getLowestFreeRow(board, column) {
  if (!isValidColumn(column)) return -1;
  for (let row = board.length - 1; row >= 0; row--) {
    if (isEmptyCell(board[row][column])) return row;
  }
  return -1;
}

/**
 * Gets the game status of a board after a move.
 * @param {string[][]} board
 * @returns {{status: 'playing'|'won'|'draw', winner: 'r'|'b'|null}}
 */
export function getStatus(board) {
  if (connect4Winner('r', board)) return { status: 'won', winner: 'r' };
  if (connect4Winner('b', board)) return { status: 'won', winner: 'b' };
  if (isBoardFull(board)) return { status: 'draw', winner: null };
  return { status: 'playing', winner: null };
}

/**
 * Drops a piece of the player whose turn it is into column.
 *
 * If the column is full or invalid, or the game is already over, the same
 * state (same reference) is returned unchanged.
 * After a win or a draw, next stays on the player who moved last.
 *
 * @param {Object} state current state
 * @param {number} column column index 0..6
 * @returns {Object} new state or the unchanged state
 */
export function dropPiece(state, column) {
  if (state.status !== 'playing') return state;

  const row = getLowestFreeRow(state.board, column);
  if (row === -1) return state;

  const player = state.next;
  const newRow = setInList(state.board[row], column, player);
  const newBoard = setInList(state.board, row, newRow);
  const { status, winner } = getStatus(newBoard);

  // After the game ends the player doesn't change anymore: next stays on the
  // player who made the last move.
  const nextPlayer = status === 'playing' ? otherPlayer(player) : player;

  const withBoard = setInObj(state, 'board', newBoard);
  const withNext = setInObj(withBoard, 'next', nextPlayer);
  const withStatus = setInObj(withNext, 'status', status);
  return setInObj(withStatus, 'winner', winner);
}
