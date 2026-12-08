import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

test('the server requests WGS84 and returns only the legal dong, eup or myeon name', async (t) => {
  let handle
  const secrets = new Map([['KAKAO_REST_API_KEY', 'test-only-key']])
  globalThis.Deno = { env: secrets, serve: (handler) => { handle = handler } }
  t.after(() => { delete globalThis.Deno })
  let documents = []
  const mock = t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    assert.equal(url.origin + url.pathname, 'https://dapi.kakao.com/v2/local/geo/coord2regioncode.json')
    assert.deepEqual(Object.fromEntries(url.searchParams), { x: '127.1045', y: '37.4026', input_coord: 'WGS84' })
    assert.equal(headers.Authorization, 'KakaoAK test-only-key')
    return Response.json({ documents })
  })
  await import('../supabase/functions/region-name/index.ts')
  function lookup(body = { latitude: 37.4026, longitude: 127.1045 }) {
    return handle(new Request('https://test.supabase.invalid/functions/v1/region-name', {
      method: 'POST', body: JSON.stringify(body),
    }))
  }
  for (const name of ['삼평동', '양평읍', '죽산면']) {
    documents = [
      { region_type: 'H', region_3depth_name: '행정동' },
      { region_type: 'B', region_3depth_name: name, region_4depth_name: '법정리' },
    ]
    assert.deepEqual(await (await lookup()).json(), { name })
  }
  documents = [{ region_type: 'H', region_3depth_name: '행정동' }]
  assert.deepEqual(await (await lookup()).json(), { name: null })
  assert.equal((await lookup({ latitude: 91, longitude: 127 })).status, 400)
  secrets.delete('KAKAO_REST_API_KEY')
  assert.equal((await lookup()).status, 503)
  assert.equal(mock.mock.callCount(), 4)
})

test('region lookups share pending requests and cache results while allowing retries after failures', async (t) => {
  const calls = []
  let nextName = '삼평동'
  globalThis.testRegionClient = {
    functions: {
      async invoke(name, { body }) {
        assert.equal(name, 'region-name')
        calls.push(body)
        return nextName ? { data: { name: nextName } } : { error: new Error('unavailable') }
      },
    },
  }
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === './supabase' && context.parentURL?.endsWith('/regions.ts')) {
        return { url: 'data:text/javascript,export const supabase = globalThis.testRegionClient', shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
  t.after(() => { hooks.deregister(); delete globalThis.testRegionClient })
  const { resolveRegionName } = await import('../src/regions.ts')
  const first = { latitude: 37.4026, longitude: 127.1045 }
  assert.deepEqual(await Promise.all([resolveRegionName(first), resolveRegionName({ ...first })]), [nextName, nextName])
  assert.equal(await resolveRegionName(first), nextName)
  assert.equal(calls.length, 1)

  const second = { latitude: 37.4911, longitude: 127.4875 }
  nextName = null
  assert.equal(await resolveRegionName(second), null)
  assert.equal(await resolveRegionName(second), null)
  assert.equal(calls.length, 2)
  nextName = '양평읍'
  assert.equal(await resolveRegionName(second, true), nextName)
  assert.equal(calls.length, 3)
})
