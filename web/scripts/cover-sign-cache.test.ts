import assert from 'node:assert/strict';
import {
  COVER_SIGN_MIN_REMAINING_MS,
  coverSignInflightKey,
  readCoverSignCache,
  resetCoverSignCacheForTests,
  writeCoverSignCache,
} from '../src/lib/coverSignCache.ts';

resetCoverSignCacheForTests();

const now = Date.now();
writeCoverSignCache([
  ['a/cover.webp', { url: 'https://cdn.example/a?token=1', expiresAt: now + 60 * 60 * 1000 }],
  ['b/cover.webp', { url: 'https://cdn.example/b?token=2', expiresAt: now + COVER_SIGN_MIN_REMAINING_MS - 1000 }],
]);

const usable = readCoverSignCache(now);
assert.equal(usable.get('a/cover.webp')?.url, 'https://cdn.example/a?token=1');
assert.equal(usable.has('b/cover.webp'), false, 'near-expiry entries must re-sign');

assert.equal(
  coverSignInflightKey(['b', 'a', 'a', '']),
  coverSignInflightKey(['a', 'b']),
  'inflight key is order-independent',
);

resetCoverSignCacheForTests();
console.log('cover sign cache tests passed');
