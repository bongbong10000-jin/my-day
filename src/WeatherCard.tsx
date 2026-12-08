import { useEffect, useId, useRef, useState } from 'react'
import { getWeatherCondition, watchCurrentWeather } from './weather'
import type { Coordinates, WeatherState } from './weather'
import { useRegionName } from './regions'

export default function WeatherCard({ guest }: { guest: boolean }) {
  const titleId = useId()
  const privacyId = useId()
  const [state, setState] = useState<WeatherState>({ status: 'checking' })
  const [coordinates, setCoordinates] = useState<Coordinates>()
  const region = useRegionName(coordinates, 'home', guest)
  const watcher = useRef<ReturnType<typeof watchCurrentWeather> | null>(null)

  useEffect(() => {
    const subscription = watchCurrentWeather((next) => {
      setState(next)
      if (next.status === 'ready') setCoordinates(next.weather.coordinates)
    }, true)
    watcher.current = subscription
    return () => {
      subscription.stop()
      watcher.current = null
    }
  }, [])

  const busy = state.status === 'checking' || state.status === 'locating' || state.status === 'loading'
  const weather = state.status === 'ready' ? state.weather : null
  const condition = weather && getWeatherCondition(weather.code, weather.isDay)
  const message = {
    checking: '위치 권한을 확인하는 중입니다.',
    permission: '현재 위치의 날씨를 보려면 위치 사용을 눌러 주세요.',
    locating: '현재 위치를 확인하는 중입니다.',
    loading: '날씨 정보를 불러오는 중입니다.',
    error: state.status === 'error' ? state.message : '',
    ready: '',
  }[state.status]

  return (
    <section className="card weather" aria-labelledby={titleId}>
      <div className="weather-header">
        <h2 id={titleId}>오늘의 날씨</h2>
        <button type="button" disabled={busy} aria-describedby={privacyId}
          onClick={() => watcher.current?.refresh()}>
          {state.status === 'permission' ? '위치 사용' : state.status === 'error' ? '다시 시도' : '새로고침'}
        </button>
      </div>
      <p className="weather-note" id={privacyId}>
        날씨와 지역 이름을 확인하기 위해 현재 위치의 위도와 경도를 Open-Meteo와 카카오에 전송합니다.
      </p>
      <div className="weather-content" role="status">
        {weather ? (
          <>
            <p className="weather-location">
              현재 위치 · {region.label}
              {region.canRetry && <button type="button" className="region-retry" onClick={region.retry}>다시 조회</button>}
            </p>
            <p className="weather-reading">
              <span className="weather-symbol" aria-hidden="true">
                {condition?.icon ?? '❔'}
              </span>
              <strong>{weather.temperature}℃</strong>
              <span>{condition?.label ?? '날씨 정보 없음'} · {weather.isDay ? '주간' : '야간'}</span>
            </p>
            <p className="weather-note">
              현지 기준 <time dateTime={weather.time}>{weather.time.replace('T', ' ')}</time>
            </p>
          </>
        ) : <p>{message}</p>}
      </div>
      <footer className="weather-note">
        날씨 제공: <a href="https://open-meteo.com/">Open-Meteo</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        {' · '}날씨 코드를 한글 문구로 변환했습니다.
        {region.name && <> · 지역명 제공 <a href="https://map.kakao.com/">카카오맵</a></>}
      </footer>
    </section>
  )
}
