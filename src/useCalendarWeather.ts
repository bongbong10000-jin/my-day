import { useEffect, useRef, useState } from 'react'
import { calendarWeatherTimezone, currentWeatherRefreshInterval, fetchCalendarHistory, fetchWeather, locateForCalendar, seoulDateKey } from './weather'
import type { Coordinates } from './weather'

type History = Awaited<ReturnType<typeof fetchCalendarHistory>>
type Current = Awaited<ReturnType<typeof fetchWeather>>
type Result<T> = { key: string; data?: T; error?: string }

export function useCalendarWeather(ownerId: string, start: string, end: string) {
  const [today, setToday] = useState(() => seoulDateKey(new Date()))
  const [coordinates, setCoordinates] = useState<Coordinates>()
  const [locating, setLocating] = useState(true)
  const [locationError, setLocationError] = useState('')
  const [history, setHistory] = useState<Result<History>>()
  const [current, setCurrent] = useState<Result<Current>>()
  const [attempt, setAttempt] = useState(0)
  const histories = useRef(new Map<string, History>())
  const lastCurrent = useRef<{ key: string; data: Current; receivedAt: number }>(null)
  const latitude = coordinates?.latitude
  const longitude = coordinates?.longitude
  const placeKey = `${latitude}:${longitude}`
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)
  const through = end < yesterday ? end : yesterday
  const historyKey = start <= through ? `${placeKey}:${start}:${through}` : ''
  const currentKey = start <= today && today <= end ? `${placeKey}:${today}` : ''

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void locateForCalendar(ownerId, signal).then((location) => {
      if (!signal.aborted) setCoordinates(location)
    }).catch((error: Error) => {
      if (!signal.aborted) setLocationError(error.message)
    }).finally(() => {
      if (!signal.aborted) setLocating(false)
    })
    return () => controller.abort()
  }, [ownerId])

  useEffect(() => {
    const tick = () => setToday(seoulDateKey(new Date()))
    const midnight = Date.parse(`${today}T00:00:00+09:00`) + 86_400_000
    const timer = window.setTimeout(tick, Math.max(0, midnight - Date.now()))
    window.addEventListener('focus', tick)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', tick)
    }
  }, [today])

  useEffect(() => {
    if (latitude === undefined || longitude === undefined || !historyKey) return
    const cache = histories.current
    const cached = cache.get(historyKey)
    if (cached) {
      setHistory({ key: historyKey, data: cached })
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    // Defer the request so development effect replay can cancel it before it starts.
    const timer = window.setTimeout(() => {
      void fetchCalendarHistory({ latitude, longitude }, start, through, today, signal).then((data) => {
        if (signal.aborted) return
        const expectedDays = (Date.parse(through) - Date.parse(start)) / 86_400_000 + 1
        if (data.size === expectedDays) {
          cache.set(historyKey, data)
          if (cache.size > 12) {
            const oldest = cache.keys().next()
            if (!oldest.done) cache.delete(oldest.value)
          }
        }
        setHistory({ key: historyKey, data, error: data.size ? undefined : '이 달의 과거 날씨 정보가 없습니다.' })
      }).catch((error: Error) => {
        if (!signal.aborted) setHistory({ key: historyKey, error: error.message })
      })
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [latitude, longitude, historyKey, start, through, today, attempt])

  useEffect(() => {
    if (latitude === undefined || longitude === undefined || !currentKey) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    const cached = lastCurrent.current

    async function refresh(coordinates: Coordinates) {
      try {
        const data = await fetchWeather(coordinates, signal, calendarWeatherTimezone)
        if (signal.aborted) return
        if (data.time.slice(0, 10) !== today) {
          setCurrent({ key: currentKey, error: '오늘의 날씨 정보가 없습니다.' })
          return
        }
        lastCurrent.current = { key: currentKey, data, receivedAt: Date.now() }
        setCurrent({ key: currentKey, data })
      } catch (error) {
        if (!signal.aborted) setCurrent({ key: currentKey, error: (error as Error).message })
      } finally {
        if (!signal.aborted) timer = window.setTimeout(() => void refresh(coordinates), currentWeatherRefreshInterval)
      }
    }

    const remaining = cached?.key === currentKey ? cached.receivedAt + currentWeatherRefreshInterval - Date.now() : 0
    if (cached && remaining > 0) setCurrent({ key: currentKey, data: cached.data })
    timer = window.setTimeout(() => void refresh({ latitude, longitude }), Math.max(0, remaining))
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [latitude, longitude, currentKey, today, attempt])

  const period = history?.key === historyKey ? history : undefined
  const live = current?.key === currentKey ? current : undefined
  const loading = locating || Boolean(coordinates && ((historyKey && !period) || (currentKey && !live)))
  return {
    locating, loading, locationError,
    history: period?.data, current: live?.data, today,
    error: period?.error ?? live?.error,
    retry() {
      if (period?.error) setHistory(undefined)
      if (live?.error) setCurrent(undefined)
      setAttempt((value) => value + 1)
    },
  }
}
