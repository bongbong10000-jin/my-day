const holidayNames = new Map([
  ["new year's day", '신정'],
  ['lunar new year', '설날'],
  ["lunar new year's day", '설날'],
  ['independence movement day', '삼일절'],
  ['labour day', '노동절'],
  ['labor day', '노동절'],
  ["children's day", '어린이날'],
  ["buddha's birthday", '부처님오신날'],
  ['local election day', '지방선거일'],
  ['presidential election day', '대통령선거일'],
  ['legislative election day', '국회의원선거일'],
  ['national assembly election day', '국회의원선거일'],
  ['election day', '선거일'],
  ['memorial day', '현충일'],
  ['constitution day', '제헌절'],
  ['liberation day', '광복절'],
  ['chuseok', '추석'],
  ['national foundation day', '개천절'],
  ['hangul day', '한글날'],
  ['christmas day', '성탄절'],
  ['temporary public holiday', '임시공휴일'],
  ['temporary holiday', '임시공휴일'],
])

function koreanHolidayName(name: string) {
  const normalized = name.trim().toLowerCase().replaceAll('’', "'")
  if (/substitut|\bobserved\b/.test(normalized)) return '대체공휴일'
  return holidayNames.get(normalized) ?? (/\p{Script=Hangul}/u.test(name) ? name : '공휴일')
}

type Holiday = {
  date: string
  name: string
  countryCode: string
  nationalHoliday: boolean
  holidayTypes: string[]
}

type HolidaysByDate = ReadonlyMap<string, string>

const freshness = 24 * 60 * 60 * 1000
const cache = new Map<number, { data: HolidaysByDate; expiresAt: number }>()
const pending = new Map<number, Promise<HolidaysByDate>>()

export function getCachedCalendarHolidays(year: number) {
  return cache.get(year)?.data
}

export async function getCalendarHolidays(year: number): Promise<HolidaysByDate> {
  const cached = cache.get(year)
  if (cached && cached.expiresAt > Date.now()) return cached.data
  const active = pending.get(year)
  if (active) return active

  const request = fetch(`https://nagerholidays.com/api/v4/Holidays/KR/${year}`, {
    cache: 'no-cache',
    signal: AbortSignal.timeout(10_000),
  }).then(async (response) => {
    if (!response.ok) throw new Error(`Holiday request failed: ${response.status}`)
    const holidays: Holiday[] = await response.json()
    if (!Array.isArray(holidays)) throw new Error('Invalid holiday response')

    const namesByDate = new Map<string, Set<string>>()
    for (const holiday of holidays) {
      if (holiday?.countryCode !== 'KR' || !holiday.nationalHoliday ||
        !holiday.holidayTypes?.includes('Public') || typeof holiday.name !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(holiday.date) || !holiday.date.startsWith(`${year}-`)) continue
      const names = namesByDate.get(holiday.date) ?? new Set<string>()
      names.add(koreanHolidayName(holiday.name))
      namesByDate.set(holiday.date, names)
    }
    const data = new Map(Array.from(namesByDate, ([date, names]) => [date, [...names].join(' · ')]))
    cache.set(year, { data, expiresAt: Date.now() + freshness })
    return data
  }).finally(() => pending.delete(year))

  pending.set(year, request)
  return request
}
