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

  test('same attribute with same value still gives a new object', () => {
    const obj = { a: 1 };
    const result = setInObj(obj, 'a', 1);
    assert.notEqual(result, obj);
    assert.deepEqual(result, { a: 1 });
  });
});
