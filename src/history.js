/**
 * Undo history for Connect Four as pure, non-destructive functions.
 *
 * App state (AppState):
 *   {
 *     state:    GameState from game.js (current game state)
 *     stateSeq: GameState[] (earlier game states, oldest first)
 *   }
 *
 * No function changes the arrays or objects it gets. Earlier game states
 * are only referenced, not copied.
 */

import { createInitialState, dropPiece, newGame } from './game.js';

/**
 * Checks whether an undo is possible.
 * @param {*} stateSeq history
 * @returns {boolean} true if stateSeq is an array with at least one entry
 */
export function canUndo(stateSeq) {
  return Array.isArray(stateSeq) && stateSeq.length > 0;
}

/**
 * Puts a game state on top of the history.
 * @param {Object[]} stateSeq history so far
 * @param {Object} state game state to store
 * @returns {Object[]} new history with state at the end
 */
export function pushHistory(stateSeq, state) {
  return [...stateSeq, state];
}

/**
 * Takes the last game state off the history.
 * If the history is empty, { state: null, stateSeq } with the same array is returned.
 *
 * @param {Object[]} stateSeq history so far
 * @returns {{state: Object|null, stateSeq: Object[]}} last game state and the remaining history
 */
export function popHistory(stateSeq) {
  if (!canUndo(stateSeq)) return { state: null, stateSeq };
  return {
    state: stateSeq[stateSeq.length - 1],
    stateSeq: stateSeq.slice(0, -1),
  };
}

/**
 * Creates a new app state: empty board, red starts, empty history.
 * @returns {{state: Object, stateSeq: Object[]}}
 */
export function createAppState() {
  return { state: createInitialState(), stateSeq: [] };
}

/**
 * Plays a move into column.
 *
 * If the move is invalid (invalid or full column, game already over),
 * the same app state (same reference) is returned and nothing is stored
 * in the history. Otherwise the previous game state is added to the history.
 *
 * @param {{state: Object, stateSeq: Object[]}} appState
 * @param {number} column column index 0..6
 * @returns {{state: Object, stateSeq: Object[]}} new or unchanged app state
 */
export function playMove(appState, column) {
  const nextState = dropPiece(appState.state, column);
  if (nextState === appState.state) return appState;
  return {
    state: nextState,
    stateSeq: pushHistory(appState.stateSeq, appState.state),
  };
}

/**
 * Undoes the last move, also after a win or a draw.
 * If the history is empty, the same app state (same reference) is returned.
 *
 * @param {{state: Object, stateSeq: Object[]}} appState
 * @returns {{state: Object, stateSeq: Object[]}} previous or unchanged app state
 */
export function undoMove(appState) {
  if (!canUndo(appState.stateSeq)) return appState;
  return popHistory(appState.stateSeq);
}

/**
 * Starts a new game. The undo history is cleared
 * @returns {{state: Object, stateSeq: Object[]}}
 */
export function resetGame() {
  return { state: newGame(), stateSeq: [] };
}
