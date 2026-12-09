import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { fetchDiaryWeather, fetchHistoricalDiaryWeather, getDiaryWeatherLabel, parseDiaryCoordinates } from '../src/weather.ts'

const today = '2026-12-08'
const seoul = { latitude: 37.5665, longitude: 126.978 }
const busan = { latitude: 35.1796, longitude: 129.0756 }
const daily = (date) => Response.json({
  daily: { time: [date], weather_code: [61], temperature_2m_max: [8], temperature_2m_min: [-1] },
})

function mockFetch(t, handle) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new URL(url)
    calls.push(request)
    assert.equal(options.credentials, 'omit')
    assert.equal(request.searchParams.get('temperature_unit'), 'celsius')
    assert.equal(request.searchParams.get('timezone'), 'auto')
    return handle(request)
  })
  return calls
}

test('today uses current Celsius weather and past dates use daily highs and lows for the selected place', async (t) => {
  const calls = mockFetch(t, ({ searchParams }) => searchParams.has('current')
    ? Response.json({ current: { temperature_2m: 2.5, weather_code: 2 } })
    : daily('2026-11-28'))
  const { signal } = new AbortController()
  assert.deepEqual(await fetchDiaryWeather(seoul, today, today, signal), { kind: 'current', temperature: 2.5, code: 2 })
  assert.deepEqual(await fetchDiaryWeather(busan, '2026-11-28', today, signal), { kind: 'historical', high: 8, low: -1, code: 61 })
  assert.equal(calls[0].hostname, 'api.open-meteo.com')
  assert.equal(calls[0].searchParams.get('current'), 'temperature_2m,weather_code')
  assert.equal(calls[0].searchParams.get('latitude'), String(seoul.latitude))
  assert.equal(calls[1].hostname, 'archive-api.open-meteo.com')
  assert.equal(calls[1].searchParams.get('longitude'), String(busan.longitude))
  assert.equal(calls[1].searchParams.get('daily'), 'weather_code,temperature_2m_max,temperature_2m_min')
  assert.equal(calls[1].searchParams.get('start_date'), '2026-11-28')
  assert.equal(calls[1].searchParams.get('end_date'), '2026-11-28')
})

test('recent missing archive data falls back to the forecast for the same day and coordinates', async (t) => {
  const yesterday = '2026-12-07'
  const calls = mockFetch(t, ({ hostname }) => hostname.startsWith('archive')
    ? daily('2026-12-06')
    : daily(yesterday))
  const { signal } = new AbortController()
  assert.deepEqual(await fetchDiaryWeather(seoul, yesterday, today, signal), { kind: 'historical', high: 8, low: -1, code: 61 })
  assert.deepEqual(calls.map(({ hostname }) => hostname), ['archive-api.open-meteo.com', 'api.open-meteo.com'])
  assert.equal(calls[0].search, calls[1].search)
})

test('historical-only lookup identifies the source for storage and skips today', async (t) => {
  const date = '2026-12-07'
  const calls = mockFetch(t, ({ hostname, searchParams }) => {
    assert.equal(searchParams.get('latitude'), String(busan.latitude))
    assert.equal(searchParams.get('start_date'), date)
    return hostname.startsWith('archive') && calls.length > 1
      ? Response.json({ daily: {} })
      : daily(date)
  })
  const { signal } = new AbortController()
  await assert.rejects(fetchHistoricalDiaryWeather(busan, today, today, signal), /과거 날짜/)
  assert.equal(calls.length, 0)
  const archive = await fetchHistoricalDiaryWeather(busan, date, today, signal)
  const fallback = await fetchHistoricalDiaryWeather(busan, date, today, signal)
  assert.equal(archive.source, 'open-meteo-archive')
  assert.equal(fallback.source, 'open-meteo-forecast')
  assert.deepEqual(archive.reading, fallback.reading)
})

test('future, unavailable older dates and rate limiting avoid unnecessary fallback calls', async (t) => {
  const calls = mockFetch(t, () => Response.json({ daily: {} }))
  const { signal } = new AbortController()
  await assert.rejects(fetchDiaryWeather(seoul, '2026-12-09', today, signal), /오늘 또는 과거/)
  assert.equal(calls.length, 0)
  await assert.rejects(fetchDiaryWeather(seoul, '2025-12-07', today, signal), /과거 날씨 데이터가 없습니다/)
  assert.equal(calls.length, 1)
  globalThis.fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }))
  await assert.rejects(fetchDiaryWeather(seoul, '2026-12-07', today, signal), /조회 한도/)
  assert.equal(globalThis.fetch.mock.callCount(), 2)
})

test('saved or typed coordinates are recognized, while place names and out-of-range coordinates are not', () => {
  assert.deepEqual(parseDiaryCoordinates('위도 37.56650, 경도 126.97800'), seoul)
  assert.deepEqual(parseDiaryCoordinates('35.1796, 129.0756'), busan)
  for (const place of ['서울', '', '위도 91, 경도 0', '0, -181']) {
    assert.equal(parseDiaryCoordinates(place), null)
  }
})

test('WMO weather labels match the diary choices and never infer strong wind', () => {
  for (const [label, codes] of [
    ['맑음', [0]], ['구름 조금', [1, 2]], ['흐림', [3]], ['안개', [45, 48]],
    ['비', [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]],
    ['눈', [71, 73, 75, 77, 85, 86]], ['뇌우', [95, 96, 99]],
  ]) {
    for (const code of codes) assert.equal(getDiaryWeatherLabel(code), label)
  }
  assert.equal(getDiaryWeatherLabel(100), undefined)
})

test('the form rechecks changed dates and locations, asks before using current location for a past day, and keeps manual weather', async (t) => {
  const state = []
  const effects = []
  let slot = 0
  let firstRender = true
  const hooksMock = {
    useState(initial) {
      const index = slot++
      if (firstRender) state[index] = typeof initial === 'function' ? initial() : initial
      return [state[index], (value) => { state[index] = value }]
    },
    useRef(initial) {
      const index = slot++
      if (firstRender) state[index] = { current: initial }
      return state[index]
    },
    useEffect(effect) { if (firstRender) effects.push(effect()) },
    useCallback: (callback) => callback,
  }
  Object.defineProperty(globalThis, 'diaryTestHooks', { value: hooksMock, configurable: true })
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.endsWith('/useDiaryWeather.ts')) {
        if (specifier === './weather') return nextResolve('./weather.ts', context)
        if (specifier === 'react') {
          return {
            url: 'data:text/javascript,export const { useState, useRef, useEffect, useCallback } = globalThis.diaryTestHooks',
            shortCircuit: true,
          }
        }
      }
      return nextResolve(specifier, context)
    },
  })
  t.after(() => {
    effects.forEach((cleanup) => cleanup())
    hooks.deregister()
    delete globalThis.diaryTestHooks
    delete globalThis.window
  })
  const confirmations = []
  globalThis.window = { confirm: (prompt) => { confirmations.push(prompt); return true } }
  let position = seoul
  t.mock.getter(globalThis, 'navigator', () => ({
    permissions: { query: async () => ({ state: 'granted' }) },
    geolocation: { getCurrentPosition: (success) => success({ coords: position }) },
  }))
  const calls = mockFetch(t, ({ searchParams }) => searchParams.has('current')
    ? Response.json({ current: { temperature_2m: 2.5, weather_code: 0 } })
    : daily(searchParams.get('start_date')))

  const { useDiaryWeather: formHook } = await import('../src/useDiaryWeather.ts')
  let managedHistory = false
  function render() {
    slot = 0
    const form = formHook('', '', '', managedHistory)
    firstRender = false
    return form
  }
  render()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(render().selectedWeather, '맑음')
  render().selectWeather('강풍')
  const now = new Date()
  const past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const date = [past.getFullYear(), past.getMonth() + 1, past.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  render().changeDate(date)
  await setImmediate()
  assert.equal(calls.length, 1)
  assert.equal(confirmations.length, 0)

  position = busan
  render().useCurrentLocation()
  render().refresh()
  await setImmediate()
  assert.equal(confirmations.length, 1)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].searchParams.get('latitude'), String(busan.latitude))
  assert.equal(calls[1].searchParams.get('start_date'), date)
  assert.equal(render().reportedWeather, '비')
  assert.equal(render().selectedWeather, '강풍')
  assert.equal(render().weather.kind, 'historical')

  render().changePlace('37.5665, 126.978')
  assert.equal(render().weather, null)
  render().refresh()
  await setImmediate()
  assert.equal(confirmations.length, 1)
  assert.equal(calls[2].searchParams.get('latitude'), String(seoul.latitude))
  assert.equal(render().selectedWeather, '강풍')

  const dayBefore = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2)
  const newDate = [dayBefore.getFullYear(), dayBefore.getMonth() + 1, dayBefore.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
  render().changeDate(newDate)
  await setImmediate()
  assert.equal(calls[3].searchParams.get('start_date'), newDate)
  assert.equal(calls[3].searchParams.get('latitude'), String(seoul.latitude))
  assert.equal(render().selectedWeather, '강풍')

  managedHistory = true
  const currentDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
  render().changeDate(currentDate)
  await setImmediate()
  render().useCurrentLocation()
  await setImmediate()
  assert.match(render().place, /위도 35/)
  render().changeDate(date)
  assert.equal(render().needsPastLocationConfirmation, true)
  render().useCurrentLocation()
  await setImmediate()
  assert.equal(confirmations.length, 2)
  assert.equal(render().needsPastLocationConfirmation, false)

  let before = calls.length
  render().refresh()
  assert.equal(render().busy, true)
  render().refresh()
  await setImmediate()
  assert.equal(calls.length, before + 1)
  assert.equal(calls.at(-1).searchParams.get('start_date'), date)
  assert.equal(render().selectedWeather, '비')
  assert.equal(render().busy, false)

  render().changeDate(currentDate)
  assert.equal(render().selectedWeather, undefined)
  before = calls.length
  await setImmediate()
  assert.equal(calls.length, before)
  render().refresh()
  await setImmediate()
  assert.ok(calls.at(-1).searchParams.has('current'))
  assert.equal(render().selectedWeather, '맑음')
  render().selectWeather('눈')
  render().changeDate(newDate)
  assert.equal(render().selectedWeather, '눈')

  render().changePlace('')
  t.mock.getter(globalThis, 'navigator', () => ({
    geolocation: { getCurrentPosition: (_, reject) => reject({ code: 1 }) },
  }))
  before = calls.length
  render().refresh()
  await setImmediate()
  assert.equal(calls.length, before)
  assert.match(render().message, /위치 접근.*날씨를 직접 선택/)
  assert.equal(render().busy, false)
  render().selectWeather('흐림')
  assert.equal(render().selectedWeather, '흐림')
})

test('new and existing diaries save, refresh and clear historical weather independently of the manual field', async (t) => {
  const writes = []
  const filters = []
  const selections = []
  let legacy = false
  let readError = null
  const ownerId = 'owner'
  const table = {
    insert(values) { return query(values) },
    update(values) { return query(values) },
    select(selection) {
      selections.push(selection)
      return {
        eq(column, value) { filters.push([column, value]); return this },
        order() { return this },
        range() { return this },
        abortSignal() { return this },
        async overrideTypes() {
          return { data: table.row ? [table.row] : [], error: readError }
        },
      }
    },
  }
  function query(values) {
    writes.push(values)
    return {
      eq(column, value) { filters.push([column, value]); return this },
      abortSignal(signal) { assert.equal(signal.aborted, false); return this },
      select() { return this },
      single() { return this },
      overrideTypes() { return this },
      then(resolve) {
        if (legacy && Object.hasOwn(values, 'historical_weather_code')) {
          return Promise.resolve({ data: null, error: {
            code: 'PGRST204', message: "Could not find the 'historical_weather_code' column",
          } }).then(resolve)
        }
        const data = { ...table.row, ...values, id: 'entry', created_at: '2026-12-08T10:00:00Z' }
        table.row = data
        return Promise.resolve({ data, error: null }).then(resolve)
      },
    }
  }
  const client = { from: () => table, auth: { getUser: async () => ({ data: { user: { id: ownerId } } }) } }
  t.mock.method(globalThis, 'fetch', () => assert.fail('Diary persistence test must not call the network'))
  Object.defineProperty(globalThis, 'diaryTestSupabase', { value: client, configurable: true })
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === './supabase' && context.parentURL?.endsWith('/diaries.ts')) {
        return { url: 'data:text/javascript,export const supabase = globalThis.diaryTestSupabase', shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
  t.after(() => { hooks.deregister(); delete globalThis.diaryTestSupabase })

  const { writeDiary, saveDiaryHistory, loadDiaries } = await import('../src/diaries.ts')
  const fields = { title: '일기', date: '2026-12-03', content: '내용', mood: '좋음', place: '강남역', weather: '강풍' }
  const snapshot = {
    date: fields.date, place: fields.place, coordinates: seoul,
    source: 'open-meteo-archive', fetchedAt: '2026-12-08T07:15:00Z',
    reading: { kind: 'historical', code: 80, high: 4, low: -7 },
  }
  const inserted = await writeDiary(ownerId, fields, undefined, { snapshot })
  assert.equal(Object.hasOwn(writes[0], 'kakao_place_id'), false)
  assert.deepEqual(inserted.history, snapshot)
  assert.equal(inserted.weather, '강풍')
  const { signal } = new AbortController()
  const updated = await saveDiaryHistory(ownerId, inserted.id, {
    ...snapshot, source: 'open-meteo-forecast', reading: { ...snapshot.reading, high: 5 },
  }, signal)
  assert.equal(updated.weather, '강풍')
  assert.equal(updated.history.reading.high, 5)
  assert.equal(updated.history.source, 'open-meteo-forecast')
  assert.equal(Object.hasOwn(writes[1], 'weather'), false)
  assert.deepEqual(filters, [['user_id', ownerId], ['id', 'entry'], ['diary_date', fields.date], ['location', fields.place]])

  const moved = await writeDiary(ownerId, { ...fields, place: '부산역' }, inserted.id, {
    snapshot, previous: inserted,
  })
  assert.equal(moved.history, undefined)
  assert.equal(moved.weather, '강풍')
  assert.equal(writes[2].historical_latitude, null)
  const shifted = { ...snapshot, place: moved.place, date: '2026-12-04', coordinates: busan }
  const edited = await writeDiary(ownerId, { ...fields, place: moved.place, date: shifted.date, weather: '눈' }, moved.id, {
    previous: moved, snapshot: shifted,
  })
  assert.deepEqual(edited.history, shifted)
  assert.equal(edited.weather, '눈')
  assert.equal(writes.at(-1).weather, '눈')
  assert.equal(writes[0].user_id, ownerId)

  const upgraded = await loadDiaries(ownerId, { withHistory: true }, signal)
  assert.deepEqual(upgraded[0].history, shifted)
  assert.equal(upgraded[0].weather, '눈')
  assert.equal(selections.at(-1), '*')

  legacy = true
  table.row = undefined
  const legacyInserted = await writeDiary(ownerId, fields, undefined, { snapshot })
  assert.equal(legacyInserted.weather, '강풍')
  assert.equal(legacyInserted.historyStorage, false)
  assert.equal(Object.hasOwn(writes.at(-1), 'historical_weather_code'), false)
  const legacyList = await loadDiaries(ownerId, { withHistory: true }, signal)
  assert.deepEqual(legacyList, [legacyInserted])
  assert.equal(legacyList[0].history, undefined)
  const home = await loadDiaries(ownerId, { limit: 2 }, signal)
  assert.equal(home[0].id, legacyList[0].id)
  assert.equal(selections.at(-1), 'id,title,diary_date,content,mood,weather,location,created_at')
  table.row = undefined
  assert.deepEqual(await loadDiaries(ownerId, { withHistory: true }, signal), [])
  readError = { code: '42501', message: 'permission denied for table diaries' }
  await assert.rejects(loadDiaries(ownerId, { withHistory: true }, signal), (error) => error === readError)

  await writeDiary(ownerId, { ...fields, kakaoPlaceId: '1234' })
  assert.deepEqual(writes.at(-1), {
    title: fields.title, diary_date: fields.date, content: fields.content,
    mood: fields.mood, weather: fields.weather, location: fields.place,
    user_id: ownerId, kakao_place_id: '1234',
  })
})
