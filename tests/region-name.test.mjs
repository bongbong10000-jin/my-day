import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

test('the Edge Function validates origin, identity, coordinates and quota before requesting legal regions', async (t) => {
  let handle
  const secrets = new Map([
    ['KAKAO_REST_API_KEY', 'test-only-key'], ['REGION_ALLOWED_ORIGINS', 'https://app.example'],
    ['SUPABASE_URL', 'https://db.example'], ['SUPABASE_ANON_KEY', 'public'], ['SUPABASE_SERVICE_ROLE_KEY', 'server'],
  ])
  globalThis.Deno = { env: secrets, serve: (handler) => { handle = handler } }
  t.after(() => { delete globalThis.Deno })
  const userId = '06ecacad-d16a-40ab-96c6-393f4f180877'
  const reservations = []
  let documents = []
  let upstreamStatus = 200
  let upstreamCode
  let networkError = false
  let available = true
  let upstreamCalls = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.pathname === '/auth/v1/user') {
      assert.equal(options.headers.apikey, 'public')
      return options.headers.Authorization === 'Bearer valid' ? Response.json({ id: userId }) : new Response(null, { status: 401 })
    }
    if (url.pathname === '/rest/v1/rpc/region_lookup_limit') {
      assert.equal(options.headers.Authorization, 'Bearer server')
      const reservation = JSON.parse(options.body)
      reservations.push(reservation)
      if (reservation.p_block) available = false
      return Response.json(available)
    }
    upstreamCalls++
    assert.equal(url.origin + url.pathname, 'https://dapi.kakao.com/v2/local/geo/coord2regioncode.json')
    assert.equal(options.method, 'GET')
    assert.deepEqual(Object.fromEntries(url.searchParams), { x: '127.1045', y: '37.4026', input_coord: 'WGS84' })
    assert.deepEqual(options.headers, { Authorization: 'KakaoAK test-only-key' })
    if (networkError) throw new Error('offline')
    return Response.json({ documents, code: upstreamCode }, { status: upstreamStatus })
  })
  await import('../supabase/functions/region-name/index.ts')
  function lookup({ origin = 'https://app.example', authorization = 'Bearer valid', context = 'diary', latitude = 37.4026, guest = false } = {}) {
    return handle(new Request('https://db.example/functions/v1/region-name', {
      method: 'POST', headers: { Origin: origin, Authorization: authorization, 'x-region-guest': guest ? '1' : '0' },
      body: JSON.stringify({ context, latitude, longitude: 127.1045, unused: 'private diary text' }),
    }))
  }

  assert.equal((await lookup({ origin: 'https://other.example' })).status, 403)
  assert.equal((await lookup({ latitude: 91 })).status, 400)
  assert.equal((await lookup({ authorization: 'Bearer invalid' })).status, 401)
  assert.equal((await lookup({ authorization: 'Bearer public', guest: true })).status, 401)
  assert.equal(upstreamCalls, 0)
  const preflight = await handle(new Request('https://db.example/functions/v1/region-name', {
    method: 'OPTIONS', headers: { Origin: 'https://app.example' },
  }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://app.example')

  for (const name of ['삼평동', '양평읍', '죽산면']) {
    documents = [
      { region_type: 'H', region_3depth_name: '행정동' },
      { region_type: 'B', region_1depth_name: '경기도', region_2depth_name: '시군구', region_3depth_name: name, region_4depth_name: '법정리' },
    ]
    const response = await lookup()
    assert.deepEqual(await response.json(), { region: { province: '경기도', district: '시군구', name } })
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(reservations.at(-1), { p_user: userId, p_block: false })
  }
  documents = [{ region_type: 'H', region_3depth_name: '행정동' }]
  assert.deepEqual(await (await lookup({ context: 'home', authorization: 'Bearer public', guest: true })).json(), { region: null })
  assert.deepEqual(reservations.at(-1), { p_user: null, p_block: false })

  secrets.delete('KAKAO_REST_API_KEY')
  assert.deepEqual(await (await lookup()).json(), { error: 'KAKAO_KEY_NOT_CONFIGURED' })
  assert.equal(upstreamCalls, 4)
  secrets.set('KAKAO_REST_API_KEY', 'test-only-key')
  for (const [status, error] of [[401, 'KAKAO_AUTH_FAILED'], [403, 'KAKAO_MAP_UNAVAILABLE'], [500, 'REGION_LOOKUP_FAILED']]) {
    upstreamStatus = status
    assert.deepEqual(await (await lookup()).json(), { error })
  }
  networkError = true
  assert.deepEqual(await (await lookup()).json(), { error: 'SERVICE_UNAVAILABLE' })
  networkError = false
  available = false
  assert.equal((await lookup()).status, 429)
  assert.equal(upstreamCalls, 8)
  available = true
  upstreamStatus = 400
  upstreamCode = -10
  assert.equal((await lookup()).status, 429)
  assert.deepEqual(reservations.at(-1), { p_user: userId, p_block: true })
  assert.equal((await lookup()).status, 429)
  assert.equal(upstreamCalls, 9)
})

test('browser shares in-flight requests, leaves settled names uncached and reports quota failures', async (t) => {
  const calls = []
  let result = { data: { region: { name: '삼평동' } } }
  globalThis.testRegionClient = {
    functions: {
      async invoke(name, options) {
        assert.equal(name, 'region-name')
        calls.push(options)
        return result
      },
    },
  }
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === './supabase' && context.parentURL?.endsWith('/regions.ts')) {
        return { url: 'data:text/javascript,export const supabase = globalThis.testRegionClient', shortCircuit: true }
      }
      if (specifier === './kakaoAdministrativeRegion.ts' && context.parentURL?.endsWith('/regions.ts')) {
        return { url: 'data:text/javascript,export const lookupAdministrativeRegion = (...args) => globalThis.testRegionSdk(...args)', shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context)
      if (!url.endsWith('/regions.ts')) return loaded
      return { ...loaded, source: Buffer.from(loaded.source).toString().replace('import.meta.env', 'globalThis.testRegionEnv') }
    },
  })
  t.after(() => {
    hooks.deregister()
    delete globalThis.testRegionClient
    delete globalThis.testRegionEnv
    delete globalThis.testRegionSdk
  })
  const { resolveRegionName } = await import('../src/regions.ts')
  const first = { latitude: 37.4026, longitude: 127.1045 }
  assert.deepEqual(await Promise.all([resolveRegionName(first), resolveRegionName({ ...first })]), [
    { name: '삼평동' }, { name: '삼평동' },
  ])
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].body, { ...first, context: 'diary' })
  result = { error: { context: Response.json({ error: 'REGION_QUOTA_EXCEEDED' }, { status: 429 }) } }
  assert.deepEqual(await resolveRegionName(first, 'home', true), { error: 'REGION_QUOTA_EXCEEDED' })
  assert.equal(calls[1].headers['x-region-guest'], '1')
  result = { error: new Error('offline') }
  assert.deepEqual(await resolveRegionName(first), { error: 'NETWORK' })
  assert.equal(calls.length, 3)

  globalThis.testRegionEnv = { VITE_KAKAO_MAP_API_KEY: 'test-key' }
  const sdk = globalThis.testRegionSdk = t.mock.fn(async () => '경기도 성남시 분당구 삼평동')
  result = { error: { context: new Response(null, { status: 404 }) } }
  assert.deepEqual(await resolveRegionName(first), { name: '경기도 성남시 분당구 삼평동' })
  assert.deepEqual(sdk.mock.calls[0].arguments, [first, 'test-key'])
  result = { error: new Error('offline') }
  assert.deepEqual(await resolveRegionName(first), { name: '경기도 성남시 분당구 삼평동' })
  result = { error: { context: Response.json({ error: 'REGION_QUOTA_EXCEEDED' }, { status: 429 }) } }
  assert.deepEqual(await resolveRegionName(first), { error: 'REGION_QUOTA_EXCEEDED' })
  assert.equal(sdk.mock.callCount(), 2)
})
