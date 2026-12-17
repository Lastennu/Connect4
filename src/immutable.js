/**
 * Helpers for non-destructive changes.
 *
 * Both functions return a new array or object, but don't make a deep copy:
 * existing references to unchanged parts stay the same.
 * This way earlier game states can be shared for undo.
 */

/**
 * Sets position idx in array lst to value val.
 * @param {Array} lst source array
 * @param {number} idx position
 * @param {*} val new value
 * @returns {Array} new array with the changed element
 */
export function setInList(lst, idx, val) {
  const copy = lst.slice();
  copy[idx] = val;
  return copy;
}

/**
 * Sets attribute attr on object obj to value val.
 * @param {Object} obj source object
 * @param {string} attr attribute name
 * @param {*} val new value
 * @returns {Object} new object with the changed attribute
 */
export function setInObj(obj, attr, val) {
  return { ...obj, [attr]: val };
}
