import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisTicks, smoothPath } from '../src/lib/chart.ts';

test('axis marks are whole, evenly spaced and reach the tallest bar', () => {
  assert.deepEqual(axisTicks(0), [0, 1]);
  assert.deepEqual(axisTicks(3), [0, 1, 2, 3]);
  assert.deepEqual(axisTicks(18), [0, 5, 10, 15, 20]);
  assert.deepEqual(axisTicks(21), [0, 10, 20, 30]);
  for (const max of [1, 7, 40, 99, 1234, 80_001]) {
    const ticks = axisTicks(max);
    assert.ok((ticks.at(-1) ?? 0) >= max && ticks.length <= 5, String(max));
  }
});

test('smooth lines pass through every point and never leave the range of their neighbours', () => {
  const points: [number, number][] = [
    [0, 10],
    [10, 0],
    [20, 0],
    [30, 8],
    [40, 3],
  ];
  const path = smoothPath(points);
  assert.ok(path.startsWith('M0,10C') && path.endsWith(' 40,3'));
  const ys = [...path.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(Math.min(...ys) >= 0 && Math.max(...ys) <= 10);
  assert.equal(smoothPath([[0, 5]]), 'M0,5');
});
