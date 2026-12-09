import { useCallback, useEffect, useRef, useState } from 'react'
import { searchDiaryPlaces } from './diaries'
import type { DiaryHistory, DiaryPlace } from './diaries'
import { diaryWeatherOptions, fetchHistoricalDiaryWeather, getDiaryWeatherLabel, parseDiaryCoordinates } from './weather'
import type { Coordinates } from './weather'

type Props = {
  date: string
  today: string
  place: string
  saved?: DiaryHistory
  storageAvailable?: boolean
  coordinates?: Coordinates
  lookupBusy?: boolean
  onReading: (history: DiaryHistory, signal: AbortSignal) => Promise<void> | void
  onBusy?: (busy: boolean) => void
}

export default function DiaryHistoricalWeather({ date, today, place, saved, storageAvailable = true, coordinates, lookupBusy = false, onReading, onBusy }: Props) {
  const [reading, setReading] = useState(saved)
  const [places, setPlaces] = useState<DiaryPlace[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const [selectedCoordinates, setSelectedCoordinates] = useState(() => saved?.coordinates ?? coordinates ?? parseDiaryCoordinates(place))
  const initialLookup = useRef(!saved)
  const canLookUp = Boolean(place.trim() && date && date < today)

  const run = useCallback(async (coordinates?: Coordinates) => {
    if (!canLookUp || lookupBusy || request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setBusy(true)
    onBusy?.(true)
    setMessage(coordinates ? '과거 날씨를 불러오는 중입니다.' : '장소를 검색하는 중입니다.')
    try {
      if (!coordinates) {
        const matches = await searchDiaryPlaces(place, signal)
        signal.throwIfAborted()
        setPlaces(matches)
        setMessage(matches.length ? '일기에 기록된 장소를 선택해 주세요.' : '장소를 찾을 수 없습니다. 수정 화면에서 장소를 확인해 주세요.')
        return
      }
      setPlaces([])
      const weather = await fetchHistoricalDiaryWeather(coordinates, date, today, signal)
      signal.throwIfAborted()
      const history = { ...weather, coordinates, date, place, fetchedAt: new Date().toISOString() }
      try {
        await onReading(history, signal)
      } catch {
        if (!signal.aborted) setMessage('날씨를 조회했지만 저장하지 못했습니다. 다시 조회해 주세요.')
        return
      }
      if (signal.aborted) return
      setReading(history)
      setMessage('')
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof Error ? error.message : '날씨를 불러오지 못했습니다.')
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
        onBusy?.(false)
      }
    }
  }, [canLookUp, date, lookupBusy, onBusy, onReading, place, today])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (initialLookup.current && selectedCoordinates && !lookupBusy) {
        initialLookup.current = false
        void run(selectedCoordinates)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [lookupBusy, run, selectedCoordinates])
  useEffect(() => () => {
    request.current?.abort()
    request.current = null
    onBusy?.(false)
  }, [onBusy])

  const label = reading && getDiaryWeatherLabel(reading.reading.code)
  const icon = diaryWeatherOptions.find(([, text]) => text === label)?.[0] ?? '❔'

  return (
    <div className="diary-historical-weather">
      <div className="diary-weather-heading">
        <p>{date && <time dateTime={date}>{date}</time>}{place && !parseDiaryCoordinates(place) && ` · ${place}`}</p>
        <button type="button" disabled={busy || lookupBusy || !canLookUp || !selectedCoordinates}
          onClick={() => {
            initialLookup.current = false
            if (selectedCoordinates) void run(selectedCoordinates)
          }}>
          날씨 다시 조회
        </button>
        {canLookUp && !selectedCoordinates && <button type="button" disabled={busy || lookupBusy} onClick={() => void run()}>장소 검색</button>}
      </div>
      {reading && <p><span aria-hidden="true">{icon}</span> {label ?? '날씨 정보 없음'}
        {' · '}최고 {reading.reading.high}℃ / 최저 {reading.reading.low}℃</p>}
      {reading && !storageAvailable && <p className="diary-weather-note">현재 서버에서는 조회한 날씨를 저장할 수 없습니다.</p>}
      <div role="status">
        {message || (!canLookUp ? '과거 날짜와 기록된 장소가 있어야 과거 날씨를 조회할 수 있습니다.' : '')}
      </div>
      {places.length > 0 && (
        <ul className="diary-place-matches" aria-label="장소 검색 결과">
          {places.map(({ id, name, address, latitude, longitude }) => (
            <li key={id}>
              <button type="button" disabled={busy || lookupBusy} onClick={() => {
                const coordinates = { latitude, longitude }
                initialLookup.current = false
                setSelectedCoordinates(coordinates)
                void run(coordinates)
              }}>
                {name}{address && ` · ${address}`}
              </button>
            </li>
          ))}
        </ul>
      )}
      {canLookUp && !selectedCoordinates && <p className="diary-weather-note">
        장소 검색을 누르면 기록된 장소명이 카카오에 전달됩니다.
      </p>}
      <p className="diary-weather-note">
        날씨 제공: <a href="https://open-meteo.com/">Open-Meteo</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        {' · '}날씨 코드를 한글로 변환했습니다.
      </p>
    </div>
  )
}
