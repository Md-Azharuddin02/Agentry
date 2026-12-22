import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageOf, sortRows } from '../src/lib/table.ts';

test('sortRows sorts numbers and text, keeps missing values last, and does not mutate', () => {
  const rows = [10, null, 9];
  assert.deepEqual(
    sortRows(rows, (r) => r, 'ascending'),
    [9, 10, null],
  );
  assert.deepEqual(
    sortRows(rows, (r) => r, 'descending'),
    [10, 9, null],
  );
  assert.deepEqual(rows, [10, null, 9]);
  assert.deepEqual(
    sortRows(['wave 10', 'Wave 2'], (r) => r, 'ascending'),
    ['Wave 2', 'wave 10'],
  );
});

test('pageOf slices and clamps to the last page', () => {
  assert.deepEqual(pageOf([1, 2, 3], 0, 2), { pageCount: 2, page: 0, rows: [1, 2] });
  assert.deepEqual(pageOf([1, 2, 3], 5, 2), { pageCount: 2, page: 1, rows: [3] });
  assert.deepEqual(pageOf([], 1, 2), { pageCount: 1, page: 0, rows: [] });
});
