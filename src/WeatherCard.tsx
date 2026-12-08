import { useEffect, useId, useRef, useState } from 'react'
import { watchCurrentWeather } from './weather'
import type { WeatherState } from './weather'
import { RegionName } from './RegionName'

const conditions = [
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

export default function WeatherCard() {
  const titleId = useId()
  const privacyId = useId()
  const [state, setState] = useState<WeatherState>({ status: 'checking' })
  const watcher = useRef<ReturnType<typeof watchCurrentWeather> | null>(null)

  useEffect(() => {
    const subscription = watchCurrentWeather(setState)
    watcher.current = subscription
    return () => {
      subscription.stop()
      watcher.current = null
    }
  }, [])

  const busy = state.status === 'checking' || state.status === 'locating' || state.status === 'loading'
  const weather = state.status === 'ready' ? state.weather : null
  const condition = weather && conditions.find(({ codes }) => codes.includes(weather.code))
  const message = {
    checking: '위치 권한을 확인하는 중입니다.',
    permission: '현재 위치의 날씨를 보려면 위치 접근을 허용해 주세요.',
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
              현재 위치 · <RegionName coordinates={weather.coordinates} />
            </p>
            <p className="weather-reading">
              <span className="weather-symbol" aria-hidden="true">
                {(weather.isDay ? condition?.icon : condition?.nightIcon ?? condition?.icon) ?? '❔'}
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
      </footer>
    </section>
  )
}
