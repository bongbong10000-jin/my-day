import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getCachedCalendarHolidays, getCalendarHolidays } from '../src/calendarHolidays.ts'

function holiday(date, name, overrides = {}) {
  return { date, name, countryCode: 'KR', nationalHoliday: true, holidayTypes: ['Public'], ...overrides }
}

test('groups Korean national public holidays by date and shares requests for the same year', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => Response.json(
    url.endsWith('/2026') ? [
      holiday('2026-02-17', 'Lunar New Year'),
      holiday('2026-09-25', 'Chuseok'),
      holiday('2026-05-25', "Buddha's Birthday (Observed)"),
      holiday('2026-05-25', 'Substitute Holiday'),
      holiday('2026-05-25', 'Temporary Public Holiday'),
      holiday('2026-06-06', 'Memorial Day', { nationalHoliday: false }),
      holiday('2026-10-09', 'Hangul Day', { holidayTypes: ['Observance'] }),
    ] : [holiday('2027-01-01', "New Year's Day")],
  ))

  const [current, shared, otherYear] = await Promise.all([
    getCalendarHolidays(2026), getCalendarHolidays(2026), getCalendarHolidays(2027),
  ])
  assert.deepEqual(Object.fromEntries(current), {
    '2026-02-17': '설날',
    '2026-09-25': '추석',
    '2026-05-25': '대체공휴일 · 임시공휴일',
  })
  assert.equal(shared, current)
  assert.equal(await getCalendarHolidays(2026), current)
  assert.equal(otherYear.get('2027-01-01'), '신정')
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url] }) => url), [
    'https://nagerholidays.com/api/v4/Holidays/KR/2026',
    'https://nagerholidays.com/api/v4/Holidays/KR/2027',
  ])
})

test('refreshes expired holiday data and keeps the previous result if the API fails', async (t) => {
  const year = 2028
  let now = Date.now()
  let response = Response.json([holiday('2028-01-01', "New Year's Day")])
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async () => response)

  const original = await getCalendarHolidays(year)
  now += 86_400_000
  response = new Response(null, { status: 503 })
  await assert.rejects(getCalendarHolidays(year), /503/)
  assert.equal(getCachedCalendarHolidays(year), original)

  response = Response.json([holiday('2028-01-01', "New Year's Day"), holiday('2028-01-03', 'Temporary Holiday')])
  assert.equal((await getCalendarHolidays(year)).get('2028-01-03'), '임시공휴일')
})
