import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseImport } from '../src/lib/importRows.ts';

test('reads pasted spreadsheet cells without a header', () => {
  assert.deepEqual(parseImport('Ana Plays\tana@example.com\tanaplays\r\nNightOwl\t\tnightowl\n'), [
    { name: 'Ana Plays', email: 'ana@example.com', discord: 'anaplays' },
    { name: 'NightOwl', discord: 'nightowl' },
  ]);
});

test('maps CSV headers in any order and handles quotes', () => {
  const csv = '\uFEFFEmail,Notes,Streamer name\nana@example.com,"Speedruns, ""any%""\nand chess",Ana\n\n';
  assert.deepEqual(parseImport(csv), [
    { name: 'Ana', email: 'ana@example.com', notes: 'Speedruns, "any%"\nand chess' },
  ]);
});

test('reads semicolon CSV, and nothing from empty text', () => {
  assert.deepEqual(parseImport('Name;Discord\nAna;anaplays'), [{ name: 'Ana', discord: 'anaplays' }]);
  assert.deepEqual(parseImport('  \n'), []);
});
