import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setInList, setInObj } from '../src/immutable.js';

describe('setInList', () => {
  test('returns a new array with the changed element', () => {
    const list = ['a', 'b', 'c'];
    const result = setInList(list, 1, 'x');
    assert.deepEqual(result, ['a', 'x', 'c']);
    assert.notEqual(result, list);
  });

  test('doesn\'t change the original', () => {
    const list = ['a', 'b', 'c'];
    const before = structuredClone(list);
    setInList(list, 0, 'z');
    assert.deepEqual(list, before);
  });

  test('doesn\'t make a deep copy: unchanged elements keep their reference', () => {
    const inner = { v: 1 };
    const other = { v: 2 };
    const list = [inner, other];
    const result = setInList(list, 0, { v: 9 });
    assert.equal(result[1], other);
  });
});

describe('setInObj', () => {
  test('returns a new object with the changed attribute', () => {
    const obj = { a: 1, b: 2 };
    const result = setInObj(obj, 'b', 5);
    assert.deepEqual(result, { a: 1, b: 5 });
    assert.notEqual(result, obj);
  });

  test('doesn\'t change the original', () => {
    const obj = { a: 1, b: 2 };
    const before = structuredClone(obj);
    setInObj(obj, 'a', 7);
    assert.deepEqual(obj, before);
  });

  test('doesn\'t make a deep copy: unchanged attributes keep their reference', () => {
    const nested = [1, 2];
    const obj = { board: nested, next: 'r' };
    const result = setInObj(obj, 'next', 'b');
    assert.equal(result.board, nested);
  });

  test('can add a new attribute', () => {
    assert.deepEqual(setInObj({ a: 1 }, 'b', 2), { a: 1, b: 2 });
  });
});
