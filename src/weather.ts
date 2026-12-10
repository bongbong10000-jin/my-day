export type Coordinates = Pick<GeolocationCoordinates, 'latitude' | 'longitude'>

type CurrentWeather = {
  coordinates: Coordinates
  temperature: number
  code: number
  isDay: boolean
  time: string
}

export type WeatherState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; weather: CurrentWeather; defaultRegion: boolean }

export const currentWeatherRefreshInterval = 15 * 60_000
export const locationDenied = '위치 접근이 차단되어 있습니다. 브라우저에서 위치 접근을 허용한 뒤 다시 시도해 주세요.'
const missingWeather = '날씨 응답에 필요한 정보가 없습니다. 다시 시도해 주세요.'
const forecastUrl = 'https://api.open-meteo.com/v1/forecast'
const archiveUrl = 'https://archive-api.open-meteo.com/v1/archive'

export async function getLocationPermission() {
  return (await navigator.permissions?.query({ name: 'geolocation' }).catch(() => undefined))?.state
}

export function locate(): Promise<Coordinates> {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('현재 환경에서 위치를 사용할 수 없습니다. HTTPS 연결과 브라우저 설정을 확인해 주세요.'))
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => resolve({ latitude, longitude }),
      (error) => reject(new Error(error.code === 1
        ? locationDenied
        : '현재 위치를 확인하지 못했습니다. 기기의 위치 설정을 확인한 뒤 다시 시도해 주세요.')),
      { timeout: 10_000 },
    )
  })
}

export async function locateForCalendar(ownerId: string, signal: AbortSignal): Promise<Coordinates> {
  const storageKey = `my-day:calendar-weather-location:${ownerId}`
  let saved: Coordinates | undefined
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
    if (typeof value?.latitude === 'number' && Math.abs(value.latitude) <= 90 &&
      typeof value.longitude === 'number' && Math.abs(value.longitude) <= 180) {
      saved = { latitude: value.latitude, longitude: value.longitude }
    }
  } catch {
    // Location can still be used if browser storage is unavailable.
  }

  const permission = await getLocationPermission()
  signal.throwIfAborted()
  if (permission !== 'granted' && saved) return saved
  if (permission === 'denied') throw new Error(locationDenied)

  try {
    const coordinates = await locate()
    signal.throwIfAborted()
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(coordinates))
    } catch {
      // The current lookup can continue without saving the coordinates.
    }
    return coordinates
  } catch (error) {
    signal.throwIfAborted()
    if (saved) return saved
    throw error
  }
}

type WeatherResponse = {
  current?: Record<string, unknown>
  daily?: Record<string, unknown>
}

async function requestWeather(
  endpoint: string, coordinates: Coordinates, parameters: Record<string, string>, signal: AbortSignal,
) {
  const query = new URLSearchParams({
    latitude: String(coordinates.latitude),
    longitude: String(coordinates.longitude),
    temperature_unit: 'celsius',
    timezone: 'auto',
    ...parameters,
  })

  let response: Response
  try {
    response = await fetch(`${endpoint}?${query}`, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
  } catch (error) {
    throw new Error(error instanceof Error && error.name === 'TimeoutError'
      ? '날씨 서비스의 응답 시간이 초과되었습니다. 다시 시도해 주세요.'
      : '날씨 서비스에 연결할 수 없습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.')
  }
  if (response.status === 429) throw new Error('날씨 조회 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.')
  // The archive may reject dates outside its available range.
  if (response.status === 400 && parameters.daily) return null
  if (!response.ok) throw new Error('날씨 서비스에서 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')

  return await response.json().catch(() => null) as WeatherResponse | null
}

function readCurrent(data: WeatherResponse | null) {
  const { temperature_2m, weather_code } = data?.current ?? {}
  if (typeof temperature_2m !== 'number' || !Number.isFinite(temperature_2m)
    || typeof weather_code !== 'number' || !Number.isInteger(weather_code)) {
    throw new Error(missingWeather)
  }
  return { temperature: temperature_2m, code: weather_code }
}

export async function fetchWeather(coordinates: Coordinates, signal: AbortSignal, timezone = 'auto'): Promise<CurrentWeather> {
  const data = await requestWeather(forecastUrl, coordinates, { current: 'temperature_2m,weather_code,is_day', timezone }, signal)
  const reading = readCurrent(data)
  const { is_day, time } = data?.current ?? {}
  if ((is_day !== 0 && is_day !== 1)
    || typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)) {
    throw new Error(missingWeather)
  }

  return { coordinates, ...reading, isDay: is_day === 1, time }
}

const weatherConditions = [
  { codes: [0], label: '맑음', icon: '☀️', nightIcon: '🌙' },
  { codes: [1, 2], label: '구름조금', icon: '🌤️', nightIcon: '🌙☁️' },
  { codes: [3], label: '흐림', icon: '☁️' },
  { codes: [45, 48], label: '안개', icon: '🌫️' },
  { codes: [51, 53, 55, 56, 57], label: '이슬비', icon: '🌧️' },
  { codes: [61, 63, 65, 66, 67], label: '비', icon: '🌧️' },
  { codes: [71, 73, 75, 77], label: '눈', icon: '🌨️' },
  { codes: [80, 81, 82], label: '소나기', icon: '🌦️', nightIcon: '🌧️' },
  { codes: [85, 86], label: '눈 소나기', icon: '🌨️' },
  { codes: [95, 96, 99], label: '뇌우', icon: '⛈️' },
]

export function getWeatherCondition(code: number, isDay = true) {
  const condition = weatherConditions.find(({ codes }) => codes.includes(code))
  if (!condition) return undefined
  return { label: condition.label, icon: isDay ? condition.icon : condition.nightIcon ?? condition.icon }
}

export const calendarWeatherTimezone = 'Asia/Seoul'
const dayMilliseconds = 86_400_000
const seoulDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: calendarWeatherTimezone, dateStyle: 'short' })

export function seoulDateKey(date: Date) {
  return seoulDateFormat.format(date)
}

export async function fetchCalendarHistory(
  coordinates: Coordinates, start: string, end: string, today: string, signal: AbortSignal,
) {
  const lastPastDate = new Date(Date.parse(today) - dayMilliseconds).toISOString().slice(0, 10)
  const last = end < lastPastDate ? end : lastPastDate
  const readings = new Map<string, number>()
  if (start > last) return readings

  const parameters = { daily: 'weather_code', timezone: calendarWeatherTimezone }
  function collect(data: WeatherResponse | null, from: string, through: string) {
    const { time, weather_code: codes } = data?.daily ?? {}
    if (!Array.isArray(time) || !Array.isArray(codes)) return
    time.forEach((date: unknown, index) => {
      const code: unknown = codes[index]
      if (typeof date === 'string' && date >= from && date <= through && !readings.has(date)
        && typeof code === 'number' && Number.isInteger(code)) readings.set(date, code)
    })
  }

  collect(await requestWeather(archiveUrl, coordinates, { ...parameters, start_date: start, end_date: last }, signal), start, last)
  let missingFrom: string | undefined
  let missingThrough: string | undefined
  const recentStart = Math.max(Date.parse(start), Date.parse(today) - 92 * dayMilliseconds)
  const lastTime = Date.parse(last)
  for (let day = recentStart; day <= lastTime; day += dayMilliseconds) {
    const date = new Date(day).toISOString().slice(0, 10)
    if (!readings.has(date)) {
      missingFrom ??= date
      missingThrough = date
    }
  }
  if (missingFrom && missingThrough) {
    signal.throwIfAborted()
    try {
      const recent = await requestWeather(forecastUrl, coordinates, {
        ...parameters, start_date: missingFrom, end_date: missingThrough,
      }, signal)
      collect(recent, missingFrom, missingThrough)
    } catch (error) {
      // Keep the historical days already loaded if only the fallback service fails.
      if (signal.aborted || !readings.size) throw error
    }
  }
  return readings
}

export type DiaryWeather =
  | { kind: 'current'; code: number; temperature: number }
  | DailyDiaryWeather

type DailyDiaryWeather = { kind: 'historical'; code: number; high: number; low: number }

export type HistoricalDiaryWeather = {
  reading: DailyDiaryWeather
  source: 'open-meteo-archive' | 'open-meteo-forecast'
}

const diaryConditions = [
  { label: '맑음', codes: [0] },
  { label: '구름 조금', codes: [1, 2] },
  { label: '흐림', codes: [3] },
  { label: '비', codes: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82] },
  { label: '뇌우', codes: [95, 96, 99] },
  { label: '눈', codes: [71, 73, 75, 77, 85, 86] },
  { label: '안개', codes: [45, 48] },
]

export const diaryWeatherOptions = [
  ['☀️', '맑음'], ['🌤️', '구름 조금'], ['☁️', '흐림'], ['🌧️', '비'],
  ['⛈️', '뇌우'], ['🌨️', '눈'], ['🌫️', '안개'], ['💨', '강풍'],
] as const

export function getDiaryWeatherLabel(code: number) {
  return diaryConditions.find(({ codes }) => codes.includes(code))?.label
}

export function parseDiaryCoordinates(place: string): Coordinates | null {
  const match = place.trim().match(/^(?:위도\s*)?([+-]?\d+(?:\.\d+)?)\s*,\s*(?:경도\s*)?([+-]?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

function readDaily(data: WeatherResponse | null, date: string): DailyDiaryWeather | null {
  const { time, weather_code, temperature_2m_max, temperature_2m_min } = data?.daily ?? {}
  const index = Array.isArray(time) ? time.indexOf(date) : -1
  if (index < 0 || !Array.isArray(weather_code)
    || !Array.isArray(temperature_2m_max) || !Array.isArray(temperature_2m_min)) return null
  const code: unknown = weather_code[index]
  const high: unknown = temperature_2m_max[index]
  const low: unknown = temperature_2m_min[index]
  if (typeof code !== 'number' || !Number.isInteger(code)
    || typeof high !== 'number' || !Number.isFinite(high)
    || typeof low !== 'number' || !Number.isFinite(low)) return null
  return { kind: 'historical', code, high, low }
}

export async function fetchDiaryWeather(
  coordinates: Coordinates, date: string, today: string, signal: AbortSignal,
): Promise<DiaryWeather> {
  if (!date || date > today) throw new Error('오늘 또는 과거 날짜의 날씨를 조회할 수 있습니다.')
  if (date === today) {
    const data = await requestWeather(forecastUrl, coordinates, { current: 'temperature_2m,weather_code' }, signal)
    return { kind: 'current', ...readCurrent(data) }
  }

  return (await fetchHistoricalDiaryWeather(coordinates, date, today, signal)).reading
}

export async function fetchHistoricalDiaryWeather(
  coordinates: Coordinates, date: string, today: string, signal: AbortSignal,
): Promise<HistoricalDiaryWeather> {
  if (!date || date >= today) throw new Error('과거 날짜의 일기 날씨만 조회할 수 있습니다.')
  const parameters = { start_date: date, end_date: date, daily: 'weather_code,temperature_2m_max,temperature_2m_min' }
  const archived = readDaily(await requestWeather(archiveUrl, coordinates, parameters, signal), date)
  if (archived) return { reading: archived, source: 'open-meteo-archive' }

  const daysAgo = (Date.parse(today) - Date.parse(date)) / 86_400_000
  if (daysAgo <= 92) {
    signal.throwIfAborted()
    const recent = readDaily(await requestWeather(forecastUrl, coordinates, parameters, signal), date)
    if (recent) return { reading: recent, source: 'open-meteo-forecast' }
  }
  throw new Error('선택한 날짜와 장소의 과거 날씨 데이터가 없습니다.')
}

const seoulWeatherCoordinates = { latitude: 37.5665, longitude: 126.978 }

export function watchCurrentWeather(update: (state: WeatherState) => void, ownerId?: string) {
  const controller = new AbortController()
  const { signal } = controller
  const storageKey = `my-day:home-weather-location:${ownerId ?? 'guest'}`
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastLocation: Coordinates | undefined
  let hasReading = false

  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
    if (typeof saved?.latitude === 'number' && Math.abs(saved.latitude) <= 90 &&
      typeof saved.longitude === 'number' && Math.abs(saved.longitude) <= 180) {
      lastLocation = { latitude: saved.latitude, longitude: saved.longitude }
    }
  } catch {
    // The dashboard can still use the default region without browser storage.
  }

  async function refresh() {
    try {
      const permission = await getLocationPermission()
      signal.throwIfAborted()
      if (permission === 'granted') {
        const coordinates = await locate().catch(() => undefined)
        signal.throwIfAborted()
        if (coordinates) {
          lastLocation = coordinates
          try {
            window.localStorage.setItem(storageKey, JSON.stringify(coordinates))
          } catch {
            // Keep using the coordinates in memory when browser storage is unavailable.
          }
        }
      }

      const weather = await fetchWeather(lastLocation ?? seoulWeatherCoordinates, signal)
      if (!signal.aborted) {
        hasReading = true
        update({ status: 'ready', weather, defaultRegion: !lastLocation })
      }
    } catch (error) {
      if (!signal.aborted && !hasReading) {
        update({ status: 'error', message: error instanceof Error ? error.message : missingWeather })
      }
    } finally {
      if (!signal.aborted) {
        timer = setTimeout(() => void refresh(), currentWeatherRefreshInterval)
      }
    }
  }

  void refresh()
  return {
    stop() {
      controller.abort()
      clearTimeout(timer)
    },
  }
}
