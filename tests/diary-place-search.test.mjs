import assert from 'node:assert/strict'
import { test } from 'node:test'

test('place search authenticates before calling Kakao and returns place coordinates', async (t) => {
  const calls = []
  const secrets = new Map([
    ['SUPABASE_URL', 'https://test.supabase.invalid'],
    ['SUPABASE_ANON_KEY', 'test-anon'],
    ['KAKAO_REST_API_KEY', 'test-kakao'],
  ])
  let handler
  globalThis.Deno = { env: secrets, serve: (serve) => { handler = serve } }
  t.after(() => { delete globalThis.Deno })
  t.mock.method(globalThis, 'fetch', async (endpoint, { headers }) => {
    const url = new URL(endpoint)
    calls.push(url)
    if (url.pathname === '/auth/v1/user') {
      return new Response(null, { status: headers.Authorization === 'Bearer session' ? 200 : 401 })
    }
    assert.equal(url.hostname, 'dapi.kakao.com')
    assert.equal(url.searchParams.get('query'), '강남역')
    assert.equal(headers.Authorization, 'KakaoAK test-kakao')
    return Response.json({ documents: [{
      id: 'station', place_name: '강남역', road_address_name: '서울 강남구 강남대로',
      x: '127.0276', y: '37.4979',
    }, { id: 'invalid', x: '', y: '' }] })
  })
  await import('../supabase/functions/diary-place-search/index.ts')

  function request(token, query) {
    return handler(new Request('https://test.supabase.invalid/functions/v1/diary-place-search', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify({ query }),
    }))
  }

  assert.equal((await request(undefined, '강남역')).status, 401)
  assert.equal(calls.length, 0)
  assert.equal((await request('invalid', '강남역')).status, 401)
  assert.equal(calls.length, 1)
  assert.equal((await request('session', '')).status, 400)
  assert.equal(calls.length, 2)
  const result = await request('session', '강남역')
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { places: [{
    id: 'station', name: '강남역', address: '서울 강남구 강남대로', longitude: 127.0276, latitude: 37.4979,
  }] })
})
