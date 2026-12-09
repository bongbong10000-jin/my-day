import { useEffect, useRef, useState } from 'react'
import { searchKakaoPlaces, showKakaoPlaceMap, type KakaoPlace } from './kakaoAdministrativeRegion'

function DiaryPlaceMap({ place }: { place: KakaoPlace }) {
  const container = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!container.current || !place.coordinates) return
    const controller = new AbortController()
    void showKakaoPlaceMap(container.current, place, import.meta.env.VITE_KAKAO_MAP_API_KEY, controller.signal)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [place])

  if (failed || !place.coordinates) return <p role="status">선택한 장소의 지도를 표시할 수 없습니다.</p>
  return <div ref={container} className="diary-place-map" role="region" aria-label={`${place.name} 지도`} tabIndex={0} />
}

export default function DiaryPlaceSearch({ saving }: { saving: boolean }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<KakaoPlace[]>([])
  const [selected, setSelected] = useState<KakaoPlace>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  async function search() {
    if (saving || inFlight.current) return
    if (!query.trim()) {
      setMessage('장소명이나 주소를 입력해 주세요.')
      return
    }
    inFlight.current = true
    setBusy(true)
    setResults([])
    setMessage('장소를 검색하는 중입니다.')
    try {
      const places = await searchKakaoPlaces(query, import.meta.env.VITE_KAKAO_MAP_API_KEY)
      setResults(places)
      setMessage(places.length ? '' : '검색 결과가 없습니다.')
    } catch {
      setMessage('장소를 검색하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <div className="diary-place-search">
      <div className="diary-place-field">
        <label>
          장소명 또는 주소 검색
          <input type="search" value={query} disabled={busy || saving}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
              setResults([])
              setMessage('')
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              void search()
            }} />
        </label>
        <button type="button" disabled={busy || saving} onClick={() => void search()}>검색</button>
      </div>
      <input type="hidden" name="kakaoPlaceId" value={selected?.id ?? ''} />
      {selected && (
        <>
          <div className="diary-place-field">
            <p><strong>선택한 장소 · {selected.name}</strong><br />{selected.address}</p>
            <button type="button" disabled={saving} onClick={() => setSelected(undefined)}>선택 삭제</button>
          </div>
          <DiaryPlaceMap key={selected.id} place={selected} />
        </>
      )}
      {message && <p role="status">{message}</p>}
      {results.length > 0 && (
        <ul className="diary-place-results">
          {results.map((place) => (
            <li key={place.id}>
              <button type="button" disabled={saving} onClick={() => {
                setSelected(place)
                setResults([])
              }}>
                <strong>{place.name}</strong><br />{place.address}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
