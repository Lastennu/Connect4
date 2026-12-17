/**
 * Win and draw detection for Connect Four.
 *
 * Plain ES module without dependencies: runs in the browser
 * (<script type="module"> or Babel JSX import) and in Node (node --test).
 *
 * The board is a two-dimensional array (rows from top to bottom)
 * with 'r' (red), 'b' (blue) and empty cells. Empty cells may be '',
 * '_' or ' ' (empty cells can be shown as '_' or ' ').
 */

/** Values that stand for an empty cell. */
const EMPTY_CELLS = new Set(['', '_', ' ']);

/**
 * Direction vectors [dRow, dCol]: horizontal, vertical, diagonal down-right, diagonal down-left.
 * The opposite directions (left/up) aren't needed because every cell is checked
 * as a start point. A line going up-right is covered by the down-left diagonal
 * starting from the other (lower) end.
 */
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Number of equal pieces in a line needed to win. */
const WIN_LENGTH = 4;

/**
 * Checks whether a cell is empty.
 * @param {*} cell cell content
 * @returns {boolean} true for '', '_', ' ' and null/undefined
 */
export function isEmptyCell(cell) {
  return cell === null || cell === undefined || EMPTY_CELLS.has(cell);
}

/**
 * Checks whether `element` has at least four pieces in a line
 * (horizontal, vertical or diagonal). The board size is taken from the array,
 * so the function also works for sizes other than 6×7.
 *
 * @param {string} element piece, e.g. 'r' or 'b'
 * @param {string[][]} board board as an array of rows
 * @returns {boolean} true if `element` has won
 */
export function connect4Winner(element, board) {
  // An "empty" element can never win.
  if (isEmptyCell(element) || !Array.isArray(board)) {
    return false;
  }

  const rows = board.length;

  for (let row = 0; row < rows; row++) {
    const startLine = board[row];
    // Skip rows that aren't arrays (broken boards).
    if (!Array.isArray(startLine)) continue;
    const cols = startLine.length;
    for (let col = 0; col < cols; col++) {
      if (board[row][col] !== element) continue;

      for (const [dRow, dCol] of DIRECTIONS) {
        let count = 1;
        while (count < WIN_LENGTH) {
          const r = row + dRow * count;
          const c = col + dCol * count;
          const line = board[r];
          if (r < 0 || r >= rows || !Array.isArray(line) || c < 0 || c >= line.length) break;
          if (board[r][c] !== element) break;
          count++;
        }
        if (count === WIN_LENGTH) return true;
      }
    }
  }
  return false;
}

/**
 * Checks whether the board has no empty cells left.
 * Together with connect4Winner this can detect a draw:
 * full board and no player has won.
 *
 * @param {string[][]} board board as an array of rows
 * @returns {boolean} true if no cell is empty
 */
export function isBoardFull(board) {
  if (!Array.isArray(board) || board.length === 0) return false;
  // Rows must be real, non-empty arrays; [[]] does not count as full.
  return board.every(
    (row) => Array.isArray(row) && row.length > 0 && row.every((cell) => !isEmptyCell(cell)),
  );
}
