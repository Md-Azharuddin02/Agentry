import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleDataInBuild } from '../mock/inBuild.ts';

test('sample data is built only on Vercel, and never from staging, main or an unknown branch', () => {
  assert.equal(sampleDataInBuild({ VERCEL: '1', VERCEL_GIT_COMMIT_REF: 'feature/x' }), true);
  assert.equal(sampleDataInBuild({ VERCEL: '1', VERCEL_GIT_COMMIT_REF: 'staging' }), false);
  assert.equal(sampleDataInBuild({ VERCEL: '1', VERCEL_GIT_COMMIT_REF: 'main' }), false);
  assert.equal(sampleDataInBuild({ VERCEL: '1' }), false);
  assert.equal(sampleDataInBuild({ VERCEL_GIT_COMMIT_REF: 'feature/x' }), false);
});
