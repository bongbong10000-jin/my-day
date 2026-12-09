import { useEffect, useId, useRef, useState } from 'react'
import { getWeatherCondition, watchCurrentWeather } from './weather'
import type { WeatherState } from './weather'

export default function WeatherCard() {
  const titleId = useId()
  const [state, setState] = useState<WeatherState>({ status: 'checking' })
  const watcher = useRef<ReturnType<typeof watchCurrentWeather> | null>(null)

  useEffect(() => {
    const subscription = watchCurrentWeather(setState, true)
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
        <button type="button" disabled={busy}
          onClick={() => watcher.current?.refresh()}>
          {state.status === 'permission' ? '위치 사용' : state.status === 'error' ? '다시 시도' : '새로고침'}
        </button>
      </div>
      <div className="weather-content" role="status">
        {weather ? (
          <>
            <p className="weather-reading">
              <span className="weather-symbol" aria-hidden="true">
                {condition?.icon ?? '❔'}
              </span>
              <strong>{weather.temperature}℃</strong>
              <span>{condition?.label ?? '날씨 정보 없음'} · {weather.isDay ? '주간' : '야간'}</span>
            </p>
            <p className="weather-note">
              현지 기준 <time dateTime={weather.time}>{weather.time.replace('T', ' ')}</time>
              {' · '}<a href="https://open-meteo.com/">Open-Meteo</a>
              {' ('}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>{', 날씨 코드 번역)'}
            </p>
          </>
        ) : <p>{message}</p>}
      </div>
    </section>
  )
}
