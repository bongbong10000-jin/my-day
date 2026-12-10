import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { watchCurrentWeather } from '../src/weather.ts'

const reading = { temperature_2m: -2.5, weather_code: 0, is_day: 0, time: '2026-12-08T07:15' }

test('dashboard styles place weather at the upper right and stack it first on narrow screens', async () => {
  const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  const [wide, narrow] = css.split('@media (max-width: 680px)')
  assert.match(wide, /grid-template-areas: 'todos weather' 'todos diaries'/)
  assert.match(narrow, /grid-template-columns: minmax\(0, 1fr\); grid-template-areas: 'weather' 'todos' 'diaries'/)
  assert.match(wide, /\.weather-header,\s*\.weather-reading\s*\{[^}]*flex-wrap: wrap/)
})

function setup(t, permission = 'granted', storage = new Map()) {
  const states = []
  const requests = []
  const locations = []
  const navigator = {
    permissions: { query: async () => ({ state: permission }) },
    geolocation: {
      getCurrentPosition(success, failure) {
        locations.push({ success, failure })
      },
    },
  }
  t.mock.getter(globalThis, 'navigator', () => navigator)
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key) => storage.get(key),
        setItem: (key, value) => storage.set(key, value),
      },
    },
  })
  t.after(() => { delete globalThis.window })
  t.mock.method(globalThis, 'fetch', (url, options) => {
    return new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }))
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const watcher = watchCurrentWeather((state) => states.push(state))
  t.after(watcher.stop)
  return { watcher, states, requests, locations }
}

test('granted location automatically loads Celsius readings and refreshes until unmounted', async (t) => {
  const { watcher, states, requests, locations } = setup(t)
  await setImmediate()
  assert.equal(locations.length, 1)
  locations[0].success({ coords: { latitude: 37.51, longitude: 127.02 } })
  await setImmediate()
  const url = new URL(requests[0].url)
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: '37.51', longitude: '127.02', current: 'temperature_2m,weather_code,is_day',
    temperature_unit: 'celsius', timezone: 'auto',
  })
  assert.equal(requests[0].options.credentials, 'omit')
  assert.equal(requests.length, 1)
  requests[0].resolve(Response.json({ current: reading }))
  await setImmediate()
  assert.deepEqual(states.at(-1), {
    status: 'ready',
    defaultRegion: false,
    weather: {
      coordinates: { latitude: 37.51, longitude: 127.02 },
      temperature: -2.5, code: 0, isDay: false, time: reading.time,
    },
  })

  t.mock.timers.tick(15 * 60_000 - 1)
  await setImmediate()
  assert.equal(locations.length, 1)
  t.mock.timers.tick(1)
  await setImmediate()
  assert.equal(locations.length, 2)
  locations[1].success({ coords: { latitude: 35.1, longitude: 129.1 } })
  await setImmediate()
  assert.equal(new URL(requests[1].url).searchParams.get('latitude'), '35.1')
  watcher.stop()
  assert.equal(requests[1].options.signal.aborted, true)
  requests[1].resolve(Response.json({ current: reading }))
  await setImmediate()
  t.mock.timers.tick(15 * 60_000)
  assert.equal(locations.length, 2)
  assert.equal(states.at(-1).weather.coordinates.latitude, 37.51)
})

test('ungranted permission automatically loads Seoul weather', async (t) => {
  const { states, requests, locations } = setup(t, 'prompt')
  await setImmediate()
  assert.equal(locations.length, 0)
  assert.equal(new URL(requests[0].url).searchParams.get('latitude'), '37.5665')
  requests[0].resolve(Response.json({ current: reading }))
  await setImmediate()
  assert.equal(states.at(-1).defaultRegion, true)
})

test('denied permission uses the saved coordinates on a new dashboard visit', async (t) => {
  const storage = new Map([['my-day:home-weather-location:guest', JSON.stringify({ latitude: 35.1, longitude: 129.1 })]])
  const { states, locations, requests } = setup(t, 'denied', storage)
  await setImmediate()
  assert.equal(locations.length, 0)
  assert.equal(new URL(requests[0].url).searchParams.get('latitude'), '35.1')
  requests[0].resolve(Response.json({ current: reading }))
  await setImmediate()
  assert.equal(states.at(-1).defaultRegion, false)
})

test('a failed location lookup falls back to Seoul', async (t) => {
  const { states, locations, requests } = setup(t)
  await setImmediate()
  locations[0].failure({ code: 2 })
  await setImmediate()
  requests[0].resolve(Response.json({ current: reading }))
  await setImmediate()
  assert.equal(states.at(-1).defaultRegion, true)
})

for (const [name, respond, expected] of [
  ['network failure', (request) => request.reject(new TypeError('offline')), /인터넷 연결/],
  ['rate limit', (request) => request.resolve(new Response(null, { status: 429 })), /조회 한도/],
  ['server failure', (request) => request.resolve(new Response(null, { status: 503 })), /날씨 서비스에서/],
  ['missing data', (request) => request.resolve(Response.json({ current: { is_day: 0 } })), /필요한 정보/],
]) {
  test(name, async (t) => {
    const { states, requests, locations } = setup(t)
    await setImmediate()
    locations[0].success({ coords: { latitude: 37.51, longitude: 127.02 } })
    await setImmediate()
    respond(requests[0])
    await setImmediate()
    assert.equal(states.at(-1).status, 'error')
    assert.match(states.at(-1).message, expected)
    assert.equal(states.some(({ status }) => status === 'ready'), false)
  })
}
