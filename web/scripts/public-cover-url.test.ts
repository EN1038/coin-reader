import assert from 'node:assert/strict';
import { publicCoverUrl } from '../src/lib/publicCoverUrl';

const id = 'cc4f8540-5bb7-4153-8268-c8644fd5691a';
const path = 'writer/cover.jpg';
for (const status of ['published', 'completed'] as const) {
  assert.equal(publicCoverUrl({ id, status, rating: 'ทั่วไป' }, path),
    `/api/cover?work=${id}&v=writer%2Fcover.jpg`);
}
assert.equal(publicCoverUrl({ id, status: 'draft', rating: 'ทั่วไป' }, path), null);
assert.equal(publicCoverUrl({ id, status: 'completed', rating: '18+' }, path), null);
assert.equal(publicCoverUrl({ id, status: 'completed', rating: 'ทั่วไป' }, null), null);
console.log('public cover URL tests passed');
