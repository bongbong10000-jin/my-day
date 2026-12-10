import { useEffect, useId, useState } from 'react'
import { RegionName } from './RegionName'
import { getWeatherCondition, watchCurrentWeather } from './weather'
import type { WeatherState } from './weather'

export default function WeatherCard({ ownerId }: { ownerId?: string }) {
  const titleId = useId()
  const [state, setState] = useState<WeatherState>({ status: 'loading' })

  useEffect(() => {
    const subscription = watchCurrentWeather(setState, ownerId)
    return subscription.stop
  }, [ownerId])

  const weather = state.status === 'ready' ? state.weather : null
  const condition = weather && getWeatherCondition(weather.code, weather.isDay)

  return (
    <section className="card weather" aria-labelledby={titleId}>
      <div className="weather-header">
        <h2 id={titleId}>오늘의 날씨</h2>
      </div>
      <div className="weather-content" role="status">
        {state.status === 'ready' && weather ? (
            <p className="weather-reading">
              <span className="weather-symbol" aria-hidden="true">
                {condition?.icon ?? '❔'}
              </span>
              <strong>{weather.temperature}℃</strong>
              <span>{condition?.label ?? '날씨 정보 없음'} · {weather.isDay ? '주간' : '야간'}</span>
              <span className="weather-location">
                {state.defaultRegion ? '서울' : (
                  <RegionName coordinates={weather.coordinates} home guest={!ownerId} interactive={false} />
                )}
              </span>
              <a className="weather-note" href="https://open-meteo.com/en/license"
                title="Open-Meteo · CC BY 4.0 · 날씨 코드 번역"
                aria-label="Open-Meteo 날씨 데이터 출처 및 라이선스">ⓘ</a>
            </p>
        ) : <p>{state.status === 'error' ? state.message : '날씨 정보를 불러오는 중입니다.'}</p>}
      </div>
    </section>
  )
}
