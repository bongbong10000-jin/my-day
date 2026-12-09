import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchDiaryWeather, getDiaryWeatherLabel, getLocationPermission, locate, locationDenied, parseDiaryCoordinates } from './weather'
import type { Coordinates, DiaryWeather } from './weather'

type LookupMode = 'auto' | 'refresh' | 'locate'

export function localDateKey() {
  const date = new Date()
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
}

export function useDiaryWeather(initialDate: string, initialPlace: string, initialWeather: string, managedHistory = false) {
  const [today] = useState(localDateKey)
  const [date, setDate] = useState(initialDate || today)
  const [place, setPlace] = useState(initialPlace)
  const [weather, setWeather] = useState<DiaryWeather | null>(null)
  const [manualWeather, selectWeather] = useState(initialWeather || undefined)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsPastLocationConfirmation, setNeedsPastLocationConfirmation] = useState(false)
  const [locatedPlace, setLocatedPlace] = useState<string>()
  const request = useRef<AbortController | null>(null)
  const manualSelection = useRef(0)
  const currentPlace = useRef<{ text: string; approvedDate: string } | null>(null)

  const lookup = useCallback(async (date: string, place: string, mode: LookupMode, knownCoordinates?: Coordinates) => {
    if (request.current) return
    const usingLocationButton = mode === 'locate'
    const fillingWeather = managedHistory && mode === 'refresh'
    if (managedHistory && mode === 'auto') return
    const canFetch = Boolean(date && date <= today)
    if (!canFetch && !usingLocationButton) {
      setMessage(date ? '미래 날짜의 날씨는 조회하지 않습니다.' : '날짜를 먼저 선택해 주세요.')
      return
    }

    const past = Boolean(date && date < today)
    const requiresConfirmation = past && currentPlace.current?.text === place && currentPlace.current.approvedDate !== date
    let coordinates = knownCoordinates ?? parseDiaryCoordinates(place)
    const needsCurrentLocation = usingLocationButton || (!coordinates && (!place.trim() || fillingWeather))

    if (fillingWeather && needsCurrentLocation && !past
      && !window.confirm('현재 위치의 위도와 경도를 Open-Meteo에 전송하여 날씨를 조회할까요?')) return

    if (!needsCurrentLocation && place.trim() && !coordinates) {
      setMessage('장소를 위도, 경도 형식으로 입력하거나 현재 위치를 확인해 주세요.')
      return
    }
    if (past && (needsCurrentLocation || requiresConfirmation)) {
      const prompt = fillingWeather
        ? '현재 위치를 기준으로 선택한 날짜의 날씨를 조회할까요?'
        : '현재 위치를 이 과거 일기의 장소로 사용해 날씨를 조회할까요?'
      if (mode === 'auto') {
        setMessage('과거 날씨는 일기 장소의 좌표가 필요합니다. 현재 위치를 사용하려면 확인해 주세요.')
        return
      }
      if (!window.confirm(prompt)) return
    }

    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const selectionAtStart = manualSelection.current
    setBusy(true)
    if (!fillingWeather) setWeather(null)

    try {
      if (needsCurrentLocation) {
        if (mode === 'auto') {
          setMessage('위치 권한을 확인하는 중입니다.')
          const permission = await getLocationPermission()
          signal.throwIfAborted()
          if (permission === 'denied') throw new Error(locationDenied)
          if (permission !== 'granted') {
            setMessage('날씨를 불러오려면 위치 접근을 허용해 주세요.')
            return
          }
        }
        setMessage('현재 위치를 확인하는 중입니다.')
        coordinates = await locate()
        signal.throwIfAborted()
        if (usingLocationButton || (past && !fillingWeather)) {
          const text = `위도 ${coordinates.latitude.toFixed(5)}, 경도 ${coordinates.longitude.toFixed(5)}`
          currentPlace.current = { text, approvedDate: past ? date : '' }
          setLocatedPlace(text)
          setPlace(text)
          setNeedsPastLocationConfirmation(false)
          // Use the same coordinates for this lookup and future lookups of the saved place.
          coordinates = parseDiaryCoordinates(text)
        }
      } else if (requiresConfirmation && currentPlace.current) {
        currentPlace.current.approvedDate = date
      }

      if (!canFetch) {
        setMessage('현재 위치를 입력했습니다. 오늘 또는 과거 날짜의 날씨를 조회할 수 있습니다.')
        return
      }
      if (managedHistory && past && usingLocationButton) {
        setMessage('')
        return
      }
      if (!coordinates) return
      setMessage('날씨 정보를 불러오는 중입니다.')
      const reading = await fetchDiaryWeather(coordinates, date, today, signal)
      if (signal.aborted) return
      if (fillingWeather) {
        if (!getDiaryWeatherLabel(reading.code)) throw new Error('선택한 날짜의 날씨 정보가 없습니다.')
        if (manualSelection.current === selectionAtStart) selectWeather(undefined)
      }
      setWeather(reading)
      setMessage('')
    } catch (error) {
      if (!signal.aborted) {
        const reason = error instanceof Error ? error.message : '날씨를 조회할 수 없습니다.'
        setMessage(`${reason} 날씨를 직접 선택할 수 있습니다.`)
      }
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }, [managedHistory, today])

  useEffect(() => {
    // Defer the initial lookup so React's development effect replay cannot duplicate it.
    const start = setTimeout(() => void lookup(initialDate || today, initialPlace, 'auto'), 0)
    return () => {
      clearTimeout(start)
      request.current?.abort()
      request.current = null
    }
  }, [initialDate, initialPlace, lookup, today])

  function clearLookup() {
    request.current?.abort()
    request.current = null
    setBusy(false)
    setWeather(null)
    setMessage('')
  }

  function checkPastLocationConfirmation(date: string, place: string) {
    const location = currentPlace.current
    setNeedsPastLocationConfirmation(Boolean(managedHistory && date && date < today
      && location?.text === place.trim() && location.approvedDate !== date))
  }

  const label = weather ? getDiaryWeatherLabel(weather.code) : undefined
  const reportedWeather = managedHistory && label === '안개' ? '흐림'
    : managedHistory && label === '뇌우' ? '비' : label
  return {
    date, today, place, weather, message, busy, needsPastLocationConfirmation,
    usingCurrentLocation: locatedPlace === place,
    reportedWeather, selectedWeather: manualWeather ?? reportedWeather,
    selectWeather(value: string) {
      manualSelection.current += 1
      selectWeather(value)
    },
    canRefresh: Boolean(date && date <= today),
    changeDate(value: string) {
      clearLookup()
      setDate(value)
      checkPastLocationConfirmation(value, place)
      void lookup(value, place, 'auto')
    },
    changePlace(value: string) {
      clearLookup()
      setLocatedPlace(undefined)
      setPlace(value)
      checkPastLocationConfirmation(date, value)
    },
    refresh: (coordinates?: Coordinates) => void lookup(date, place, 'refresh', coordinates),
    useCurrentLocation: () => void lookup(date, place, 'locate'),
  }
}
