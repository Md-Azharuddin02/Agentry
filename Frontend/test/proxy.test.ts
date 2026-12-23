import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { proxy } from '../functions/_proxy.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** What the API receives when a visitor sends this request. */
async function received(request: Request): Promise<Request> {
  let seen: Request | undefined;
  globalThis.fetch = async (input) => {
    seen = input as Request;
    return new Response('ok');
  };
  await proxy({ request, env: { API_ORIGIN: 'https://api.example' } } as unknown as Parameters<typeof proxy>[0]);
  assert.ok(seen);
  return seen;
}

test('the proxy passes a file on unchanged, to the same path on the API', async () => {
  const seen = await received(
    new Request('https://app.example/api/portal/abc/documents/d1?x=1', {
      method: 'PUT',
      headers: { 'X-File-Name': 'id.pdf', 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array([1, 0, 255]),
    }),
  );
  assert.deepEqual([seen.method, seen.url], ['PUT', 'https://api.example/api/portal/abc/documents/d1?x=1']);
  assert.equal(seen.headers.get('X-File-Name'), 'id.pdf');
  assert.deepEqual(new Uint8Array(await seen.arrayBuffer()), new Uint8Array([1, 0, 255]));
});

test('the address kept with a signature comes from Cloudflare, never from the visitor', async () => {
  const from = (headers: Record<string, string>) => received(new Request('https://app.example/api/x', { headers }));
  const real = await from({ 'CF-Connecting-IP': '203.0.113.7', 'X-Visitor-IP': '1.2.3.4' });
  assert.equal(real.headers.get('X-Visitor-IP'), '203.0.113.7');
  assert.equal((await from({ 'X-Visitor-IP': '1.2.3.4' })).headers.get('X-Visitor-IP'), '');
});
