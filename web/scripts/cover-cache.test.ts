import assert from 'node:assert/strict';
import handler from '../../api/cover';

const id = '11111111-1111-4111-8111-111111111111';
process.env.SUPABASE_URL = 'https://db.example';
process.env.SUPABASE_ANON_KEY = 'test-key';
const realFetch = globalThis.fetch;

async function run(work: Record<string, unknown> | null) {
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('/rest/v1/works?')) return Response.json(work ? [work] : []);
    if (url.includes('/object/sign/covers/') && init?.method === 'POST') return Response.json({ signedURL: '/object/sign/covers/test?token=abc' });
    if (url.includes('/object/sign/covers/test?')) {
      return new Response('image', { headers: { 'content-type': 'image/webp' } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
  try {
    return { response: await handler(new Request(`https://stockcomic.com/api/cover?work=${id}`)), requests };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const published = { cover_path: 'writer/cover.webp', status: 'published', rating: 'general', deleted_at: null };
const publicResult = await run(published);
assert.equal(publicResult.response.status, 200);
assert.equal(publicResult.response.headers.get('cache-control'), 'public, max-age=300, s-maxage=300');
assert.equal(await publicResult.response.text(), 'image');
assert.ok(publicResult.requests.some((url) => url.includes('.thumb.webp')));

for (const work of [null, { ...published, status: 'draft' }, { ...published, rating: '18+' }, { ...published, deleted_at: '2026-12-16' }]) {
  const result = await run(work);
  assert.equal(result.response.status, 404);
  assert.equal(result.requests.length, 1, 'private covers must never be requested');
}

console.log('cover cache access tests passed');
