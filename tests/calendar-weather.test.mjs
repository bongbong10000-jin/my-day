import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchCalendarHistory, fetchWeather, getWeatherCondition, seoulDateKey } from '../src/weather.ts'

const coordinates = { latitude: 37.5, longitude: 127 }

test('calendar requests one archive range, fills recent gaps, and matches weather by Seoul date', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    requests.push(url)
    return url.pathname === '/v1/archive'
      ? Response.json({ daily: { time: ['2026-12-02', '2026-12-01', '2026-12-03', '2026-12-05'], weather_code: [null, 3, 0, 71] } })
      : Response.json({ daily: { time: ['2026-12-04', '2026-12-01', '2026-12-02', '2026-12-03'], weather_code: [61, 0, 80, 99] } })
  })
  const readings = await fetchCalendarHistory(coordinates, '2026-12-01', '2026-12-31', '2026-12-05', new AbortController().signal)
  assert.deepEqual(Object.fromEntries(readings), { '2026-12-01': 3, '2026-12-02': 80, '2026-12-03': 0, '2026-12-04': 61 })
  assert.deepEqual(requests.map((url) => [url.hostname, url.searchParams.get('start_date'), url.searchParams.get('end_date')]), [
    ['archive-api.open-meteo.com', '2026-12-01', '2026-12-04'], ['api.open-meteo.com', '2026-12-02', '2026-12-04'],
  ])
  for (const { searchParams } of requests) {
    assert.equal(searchParams.get('daily'), 'weather_code')
    assert.equal(searchParams.get('timezone'), 'Asia/Seoul')
    assert.equal(searchParams.get('latitude'), '37.5')
    assert.equal(searchParams.get('longitude'), '127')
  }
})

test('future months skip requests, older months use the requested bounds, and today uses the current reading', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    calls.push(url)
    if (url.pathname === '/v1/archive') return Response.json({ daily: { time: ['2024-02-29'], weather_code: [71] } })
    return Response.json({ current: { temperature_2m: 2, weather_code: 0, is_day: 0, time: '2026-12-05T00:00' } })
  })
  const { signal } = new AbortController()
  assert.equal(seoulDateKey(new Date('2026-12-04T15:00:00Z')), '2026-12-05')
  assert.equal((await fetchCalendarHistory(coordinates, '2027-01-01', '2027-01-31', '2026-12-05', signal)).size, 0)
  assert.equal(calls.length, 0)
  const result = await fetchCalendarHistory(coordinates, '2024-02-01', '2024-02-29', '2026-12-05', signal)
  assert.equal(result.get('2024-02-29'), 71)
  assert.equal(calls[0].searchParams.get('end_date'), '2024-02-29')
  const today = await fetchWeather(coordinates, signal, 'Asia/Seoul')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].searchParams.get('current'), 'temperature_2m,weather_code,is_day')
  assert.deepEqual(getWeatherCondition(today.code, today.isDay), { label: '맑음', icon: '🌙' })
})

test('archive icons remain available when the recent forecast fallback fails', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input) => new URL(input).pathname === '/v1/archive'
    ? Response.json({ daily: { time: ['2026-12-01'], weather_code: [3] } })
    : new Response(null, { status: 503 }))
  const data = await fetchCalendarHistory(coordinates, '2026-12-01', '2026-12-31', '2026-12-03', new AbortController().signal)
  assert.deepEqual([...data], [['2026-12-01', 3]])
})
