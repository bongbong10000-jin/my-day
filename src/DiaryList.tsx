import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode, Ref } from 'react'
import DiaryHistoricalWeather from './DiaryHistoricalWeather'
import { DiaryPlaceName } from './RegionName'
import { useRegionName } from './regions'
import { deleteDiaryById, DiarySessionError, saveDiaryHistory, useDiaries, writeDiary } from './diaries'
import type { Diary, DiaryFields, DiaryHistory } from './diaries'
import { localDateKey, useDiaryWeather } from './useDiaryWeather'
import { diaryWeatherOptions, getDiaryWeatherLabel, parseDiaryCoordinates } from './weather'
import './DiaryList.css'

type DialogMode = { kind: 'create' } | { kind: 'detail' | 'edit'; id: string }

const fields = [
  { name: 'title', label: '제목', required: true },
  { name: 'date', label: '날짜', required: true },
  { name: 'content', label: '내용', required: true },
  { name: 'mood', label: '기분', required: false },
  { name: 'weather', label: '날씨', required: false },
  { name: 'place', label: '장소', required: false },
] as const

const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full', timeZone: 'UTC' })

const pictureOptions = {
  mood: [
    ['🤩', '아주 좋음'], ['😊', '좋음'], ['😐', '보통'],
    ['😟', '걱정됨'], ['😢', '슬픔'], ['😡', '화남'],
  ],
  weather: diaryWeatherOptions,
} as const

function PictureChoices({ name, label, value, onChange, children }: {
  name: 'mood' | 'weather'
  label: ReactNode
  value?: string
  onChange?: (value: string) => void
  children?: ReactNode
}) {
  const options: readonly (readonly [string, string])[] = pictureOptions[name]

  return (
    <fieldset className="diary-picture-field">
      <legend>{label}</legend>
      {value && !options.some(([, text]) => text === value) && <p>기존 값: {value}</p>}
      {name === 'weather' && !options.some(([, text]) => text === value) &&
        <input type="hidden" name={name} value={value ?? ''} />}
      <div className={`diary-picture-options diary-picture-options--${name}`}>
        {options.map(([picture, text]) => (
          <label key={text}>
            <input type="radio" name={name} value={text}
              checked={onChange ? value === text : undefined}
              defaultChecked={onChange ? undefined : value === text}
              onClick={onChange && value === text ? () => onChange(text) : undefined}
              onChange={onChange ? () => onChange(text) : undefined} />
            <span><span aria-hidden="true">{picture}</span>{text}</span>
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  )
}

function DiaryFormFields({ diary, titleInput, historyBusy, onLookupBusy, onHistory, onHistoryBusy }: {
  diary?: Diary
  titleInput: Ref<HTMLInputElement>
  historyBusy: boolean
  onLookupBusy: (busy: boolean) => void
  onHistory: (history: DiaryHistory) => void
  onHistoryBusy: (busy: boolean) => void
}) {
  const lookup = useDiaryWeather(diary?.date ?? '', diary?.place ?? '', diary?.weather ?? '', true)
  useEffect(() => {
    onLookupBusy(lookup.busy)
    return () => onLookupBusy(false)
  }, [lookup.busy, onLookupBusy])
  const [history, setHistory] = useState(diary?.history)
  const past = Boolean(lookup.date && lookup.date < lookup.today)
  const place = lookup.place.trim()
  const placeCoordinates = parseDiaryCoordinates(place)
  const [approvedPlace, setApprovedPlace] = useState<string>()
  const regionApproved = lookup.usingCurrentLocation || approvedPlace === place
  const region = useRegionName(regionApproved ? placeCoordinates : null)
  const matchingHistory = [history, diary?.history].find((entry) => entry?.date === lookup.date && entry.place === place)
  const knownCoordinates = [history, diary?.history].find((entry) => entry?.place === place)?.coordinates
  const reading = lookup.weather

  return fields.map(({ name, label, required }) => {
    if (name === 'mood') return <PictureChoices key={name} name={name} label={label} value={diary?.mood} />
    if (name === 'weather') {
      return (
        <PictureChoices key={name} name={name}
          value={lookup.selectedWeather}
          onChange={lookup.selectWeather}
          label={<span className="diary-weather-heading">
            {label}
            <button type="button" onClick={() => lookup.refresh(knownCoordinates)}
              disabled={lookup.busy || historyBusy || !lookup.canRefresh}
              aria-describedby="diary-weather-privacy">
              {lookup.busy ? '불러오는 중...' : '날씨 불러오기'}
            </button>
          </span>}>
          {past && !lookup.needsPastLocationConfirmation && <DiaryHistoricalWeather key={JSON.stringify([lookup.date, place])}
            date={lookup.date} today={lookup.today} place={place} saved={matchingHistory} coordinates={knownCoordinates}
            lookupBusy={lookup.busy} onBusy={onHistoryBusy}
            onReading={(result) => { setHistory(result); onHistory(result) }} />}
          <div className="diary-weather-reading" role="status">
            {lookup.message ? <p>{lookup.message}</p> : reading ? (
              <p>
                {lookup.reportedWeather ?? '날씨 정보 없음'} · {reading.kind === 'current'
                  ? `현재 ${reading.temperature}℃`
                  : `최고 ${reading.high}℃ / 최저 ${reading.low}℃`}
              </p>
            ) : lookup.needsPastLocationConfirmation
              ? <p>현재 위치를 이 과거 일기의 장소로 사용하려면 ‘현재 위치 확인’을 눌러 주세요.</p> : null}
          </div>
          <p className="diary-weather-note" id="diary-weather-privacy">
            날씨와 지역 이름을 확인하기 위해 장소의 위도와 경도를 Open-Meteo와 카카오에 전송합니다.
          </p>
          <p className="diary-weather-note">
            날씨 제공: <a href="https://open-meteo.com/">Open-Meteo</a>
            {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            {' · '}날씨 코드를 한글로 변환했습니다.
          </p>
        </PictureChoices>
      )
    }
    if (name === 'place') {
      return (
        <div key={name} className="diary-place-field">
          <label>
            {label}
            <input value={placeCoordinates ? region.name ?? '' : lookup.place}
            placeholder={placeCoordinates ? regionApproved ? region.label : '저장된 위치' : undefined}
              onChange={(event) => lookup.changePlace(event.currentTarget.value)} />
            <input type="hidden" name={name} value={lookup.place} />
          </label>
          <button type="button" onClick={lookup.useCurrentLocation} disabled={lookup.busy || historyBusy}
            aria-describedby="diary-weather-privacy">현재 위치 확인</button>
          {placeCoordinates && <span className="diary-weather-note" aria-live="polite">
            {regionApproved && !region.name && region.label}
            {!regionApproved && <button type="button" className="region-retry" aria-describedby="diary-weather-privacy"
              onClick={() => setApprovedPlace(place)}>지역명 조회</button>}
            {region.canRetry && <button type="button" className="region-retry" onClick={region.retry}>다시 조회</button>}
            {region.name && <>지역명 제공 <a href="https://map.kakao.com/">카카오맵</a></>}
          </span>}
        </div>
      )
    }

    return (
      <label key={name}>
        {label}
        {name === 'content' ? (
          <textarea name={name} rows={5} required={required} defaultValue={diary?.content}
            onInput={(event) => event.currentTarget.setCustomValidity('')} />
        ) : name === 'date' ? (
          <input name={name} type="date" required={required} max="9999-12-31" value={lookup.date}
            onChange={(event) => lookup.changeDate(event.currentTarget.value)} />
        ) : (
          <input name={name} type="text" required={required} defaultValue={diary?.title}
            ref={titleInput} pattern={String.raw`.*\S.*`} />
        )}
      </label>
    )
  })
}

function formatDate(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00Z`))
}

export function DiaryDetails({ diary, historicalWeather }: { diary: Diary; historicalWeather?: ReactNode }) {
  const weatherIcon = diaryWeatherOptions.find(([, label]) => label === diary.weather)?.[0]
  const savedWeather = <>{weatherIcon && <span aria-hidden="true">{weatherIcon} </span>}{diary.weather || '—'}</>
  return (
    <dl className="todo-detail-fields">
      {fields.map(({ name, label }) => (
        <div key={name}>
          <dt>{label}</dt>
          <dd>
            {name === 'date' ? <time dateTime={diary.date}>{formatDate(diary.date)}</time>
              : name === 'place' ? <DiaryPlaceName place={diary.place} />
                : name === 'weather' ? historicalWeather ? <p>선택한 날씨 · {savedWeather}</p> : savedWeather
                  : diary[name] || '—'}
            {name === 'place' && parseDiaryCoordinates(diary.place) && <p className="diary-weather-note">
              지역명 조회를 누르면 저장된 위도와 경도를 카카오에 전송합니다. 지역명 제공 <a href="https://map.kakao.com/">카카오맵</a>
            </p>}
            {name === 'weather' && historicalWeather}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function DiaryList({ ownerId }: { ownerId: string }) {
  const { result, setResult, replaceDiary } = useDiaries(ownerId, { withHistory: true })
  const diaries = result?.diaries ?? []
  const [mode, setMode] = useState<DialogMode | null>(() => {
    const id = new URLSearchParams(window.location.search).get('diary')
    return id ? { kind: 'detail', id } : null
  })
  const [saving, setSaving] = useState(false)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [lookupBusy, setLookupBusy] = useState(false)
  const draftHistory = useRef<DiaryHistory>(undefined)
  const saveInFlight = useRef(false)
  const [writeError, setWriteError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const selected = mode && 'id' in mode ? diaries.find(({ id }) => id === mode.id) : undefined
  const activeMode = mode && (mode.kind === 'create' || selected) ? mode : null
  const isDetail = mode?.kind === 'detail'
  const dialogTitle = isDetail ? '일기 상세' : mode?.kind === 'edit' ? '일기 수정' : '일기 작성'
  const sortedDiaries = [...diaries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))

  useEffect(() => {
    if (!activeMode) return
    if (!dialog.current?.open) dialog.current?.showModal()
    if (activeMode.kind === 'detail') detailHeading.current?.focus()
    else titleInput.current?.focus()
  }, [activeMode])

  function closeDialog() {
    dialog.current?.close()
    setMode(null)
    setWriteError('')
    const url = new URL(window.location.href)
    if (url.searchParams.has('diary')) {
      url.searchParams.delete('diary')
      window.history.replaceState(window.history.state, '', url)
    }
  }

  async function saveDiary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saveInFlight.current || historyBusy || lookupBusy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const values = Object.fromEntries(
      fields.map(({ name }) => [name, String(data.get(name) ?? selected?.[name] ?? '').trim()]),
    ) as DiaryFields

    if (!values.content) {
      const content = form.elements.namedItem('content') as HTMLTextAreaElement
      content.setCustomValidity('일기 내용을 입력해 주세요.')
      content.reportValidity()
      return
    }
    if (!values.title || !values.date) {
      setWriteError('일기 제목과 날짜를 입력해 주세요.')
      return
    }

    saveInFlight.current = true
    setSaving(true)
    setWriteError('')
    try {
      const diary = await writeDiary(ownerId, values, selected?.id, { snapshot: draftHistory.current, previous: selected })
      setResult({ diaries: [...diaries.filter(({ id }) => id !== diary.id), diary], error: false })
      if (selected) setMode({ kind: 'detail', id: diary.id })
      else closeDialog()
    } catch (error) {
      setWriteError(error instanceof DiarySessionError
        ? '로그인 상태를 확인할 수 없습니다. 다시 로그인한 뒤 등록해 주세요.'
        : '일기를 저장하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      saveInFlight.current = false
      setSaving(false)
    }
  }

  async function deleteDiary(diary: Diary) {
    if (saving || !window.confirm('이 일기를 삭제하시겠습니까?')) return
    setSaving(true)
    setWriteError('')
    try {
      await deleteDiaryById(ownerId, diary.id)
      setResult({ diaries: diaries.filter(({ id }) => id !== diary.id), error: false })
      closeDialog()
      addButton.current?.focus()
    } catch {
      setWriteError('일기를 삭제하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="dashboard diary-list-page">
      <h1>일기 목록</h1>
      <button ref={addButton} className="todo-add" type="button" aria-haspopup="dialog"
        disabled={!result}
        onClick={() => {
          draftHistory.current = undefined
          setMode({ kind: 'create' })
        }}>
        + 일기 작성
      </button>
      {diaries.some(({ place }) => parseDiaryCoordinates(place)) && <p className="diary-weather-note">
        지역명 조회를 누르면 저장된 위도와 경도를 카카오에 전송합니다. 지역명 제공 <a href="https://map.kakao.com/">카카오맵</a>
      </p>}

      {sortedDiaries.length ? (
        <ul className="diary-cards" aria-label="일기 목록">
          {sortedDiaries.map((diary) => (
            <li key={diary.id} className="diary-card">
              <div>
                <h2>{diary.title}</h2>
                <p className="diary-card-content">{diary.content}</p>
                <dl className="diary-card-meta">
                  <div><dt>기분</dt><dd>{diary.mood || '—'}</dd></div>
                  <div><dt>날씨</dt><dd>{(diary.history && getDiaryWeatherLabel(diary.history.reading.code)) || diary.weather || '—'}
                    {diary.history && ` · 최고 ${diary.history.reading.high}℃ / 최저 ${diary.history.reading.low}℃`}
                  </dd></div>
                  <div><dt>장소</dt><dd><DiaryPlaceName place={diary.place} /></dd></div>
                </dl>
              </div>
              <div className="diary-card-actions">
                <time dateTime={diary.date}>{formatDate(diary.date)}</time>
                <button className="diary-card-open" type="button" aria-label={`${diary.title} 상세`} aria-haspopup="dialog"
                  onClick={() => setMode({ kind: 'detail', id: diary.id })}>
                  상세
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="todo-empty diary-cards" role={result?.error ? 'alert' : 'status'}>
          {!result ? '일기를 불러오는 중입니다.' : result.error ? '일기를 불러오지 못했습니다.' : '작성한 일기가 없습니다.'}
        </p>
      )}

      <dialog ref={dialog} className="todo-add-dialog" aria-labelledby="diary-dialog-title"
        onCancel={(event) => {
          event.preventDefault()
          if (!saving) closeDialog()
        }}>
        {activeMode && (
          <form key={activeMode.kind} className="todo-add-form" onSubmit={isDetail ? undefined : saveDiary}>
            <h2 ref={detailHeading} id="diary-dialog-title" tabIndex={-1}>{dialogTitle}</h2>
            {isDetail && selected ? (
              <DiaryDetails diary={selected} historicalWeather={
                <DiaryHistoricalWeather key={JSON.stringify([selected.id, selected.date, selected.place])}
                  date={selected.date} today={localDateKey()} place={selected.place} saved={selected.history}
                  storageAvailable={selected.historyStorage}
                  onReading={async (history, signal) => {
                    if (!selected.historyStorage) return
                    const updated = await saveDiaryHistory(ownerId, selected.id, history, signal)
                    if (!signal.aborted) replaceDiary(updated)
                  }} />
              } />
            ) : (
              <DiaryFormFields diary={selected} titleInput={titleInput}
                historyBusy={historyBusy} onLookupBusy={setLookupBusy}
                onHistory={(history) => { draftHistory.current = history }} onHistoryBusy={setHistoryBusy} />
            )}
            {writeError && <p role="alert">{writeError}</p>}
            <div className="todo-form-actions">
              {isDetail && selected ? (
                <>
                  <button type="button" disabled={saving} onClick={() => deleteDiary(selected)}>삭제</button>
                  <button type="button" disabled={saving} onClick={closeDialog}>닫기</button>
                  <button className="todo-add" type="button" disabled={saving} onClick={() => {
                    setWriteError('')
                    draftHistory.current = undefined
                    setMode({ kind: 'edit', id: selected.id })
                  }}>수정</button>
                </>
              ) : (
                <>
                  <button type="button" disabled={saving} onClick={() => {
                    setWriteError('')
                    if (selected) setMode({ kind: 'detail', id: selected.id })
                    else closeDialog()
                  }}>취소</button>
                  <button className="todo-add" type="submit" disabled={saving || historyBusy || lookupBusy}>{saving ? '저장 중…' : selected ? '저장' : '등록하기'}</button>
                </>
              )}
            </div>
            <button className="todo-dialog-close" type="button" aria-label="팝업 닫기" disabled={saving} onClick={closeDialog}>×</button>
          </form>
        )}
      </dialog>
    </main>
  )
}
