import assert from 'node:assert/strict';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem(k: string) { return store.get(k) ?? null; },
    setItem(k: string, v: string) { store.set(k, String(v)); },
    removeItem(k: string) { store.delete(k); },
  },
  configurable: true,
});

const { mockCollection, resetMockCollection } = await import('../src/lib/mock/collection.ts');

let passed = 0;
function ok(cond: unknown, label: string) {
  assert.ok(cond, label);
  console.log(`PASS ${++passed}: ${label}`);
}

resetMockCollection();
const item = mockCollection.listItems().find((i) => i.slug === 'frame-dawn');
assert.ok(item);
const user = 'user-a';
const first = mockCollection.grant({ user_id: user, item_id: item.id, idempotency_key: 'grant-1' });
const replay = mockCollection.grant({ user_id: user, item_id: item.id, idempotency_key: 'grant-1' });
ok(!first.replayed && first.active_grant_count === 1, 'first grant creates ownership');
ok(replay.replayed && replay.active_grant_count === 1, 'replayed grant does not increment ownership');
const second = mockCollection.grant({ user_id: user, item_id: item.id, idempotency_key: 'grant-2' });
ok(!second.replayed && second.active_grant_count === 2, 'distinct grant keys stack active_grant_count');

resetMockCollection();
mockCollection.reportQualified({
  user_id: user, chapter_id: 'ch-1', work_id: 'w-1', author_id: 'a-1',
  content_type: 'manga', work_origin: 'original', progress: 0.85, signal: 'threshold',
  hasAccess: true, published: true, hasProgressRow: true, category_slugs: ['romance', 'drama'],
  tags: ['slow burn', 'Slow Burn'], pageCount: 20,
});
mockCollection.reportQualified({
  user_id: user, chapter_id: 'ch-1', work_id: 'w-1', author_id: 'a-1',
  content_type: 'manga', work_origin: 'original', progress: 0.9, signal: 'threshold',
  hasAccess: true, published: true, hasProgressRow: true, category_slugs: ['romance'], pageCount: 20,
});
mockCollection.reportQualified({
  user_id: user, chapter_id: 'ch-2', work_id: 'w-1', author_id: 'a-1',
  content_type: 'manga', work_origin: 'translation', progress: 0.85, signal: 'threshold',
  hasAccess: true, published: true, hasProgressRow: true, category_slugs: ['romance'], pageCount: 20,
});
ok(mockCollection.uniqueChapterCount(user) === 2, 'unique chapter count is per chapter, not 1/N affinity');

resetMockCollection();
ok(mockCollection.listItems().some((i) => i.slug === 'legacy-frame-gold'), 'legacy gold template exists');
const once = mockCollection.bridgeLegacy(user, 'gold', 'gold');
ok(once.length === 1, `legacy bridge returns one grant, got ${once.length}`);
ok(!once[0].replayed, 'legacy bridge first grant is not a replay');
const twice = mockCollection.bridgeLegacy(user, 'gold', 'gold');
ok(twice.length === 1 && twice[0].replayed, 'legacy bridge is idempotent');
const mixed = mockCollection.bridgeLegacy(user, 'gold', 'platinum');
ok(mixed.length === 2, `distinct comment/profile frames grant separately, got ${mixed.length}`);

console.log(`mock collection tests passed: ${passed}`);
