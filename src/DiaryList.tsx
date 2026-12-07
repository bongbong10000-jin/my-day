import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { deleteDiaryById, DiarySessionError, useDiaries, writeDiary } from './diaries'
import type { Diary, DiaryFields } from './diaries'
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
  weather: [
    ['☀️', '맑음'], ['🌤️', '구름 조금'], ['☁️', '흐림'], ['🌧️', '비'],
    ['⛈️', '뇌우'], ['🌨️', '눈'], ['🌫️', '안개'], ['💨', '강풍'],
  ],
} as const

function PictureChoices({ name, label, value }: { name: 'mood' | 'weather'; label: string; value?: string }) {
  const options: readonly (readonly [string, string])[] = pictureOptions[name]

  return (
    <fieldset className="diary-picture-field">
      <legend>{label}</legend>
      {value && !options.some(([, text]) => text === value) && <p>기존 값: {value}</p>}
      <div className={`diary-picture-options diary-picture-options--${name}`}>
        {options.map(([picture, text]) => (
          <label key={text}>
            <input type="radio" name={name} value={text} defaultChecked={value === text} />
            <span><span aria-hidden="true">{picture}</span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function PlaceField({ value }: { value?: string }) {
  const [place, setPlace] = useState(value ?? '')
  const [status, setStatus] = useState('')
  const [locating, setLocating] = useState(false)
  const request = useRef(0)

  useEffect(() => () => { request.current += 1 }, [])

  function locate() {
    if (!navigator.geolocation) {
      setStatus('이 환경에서는 현재 위치를 확인할 수 없습니다.')
      return
    }

    const id = ++request.current
    setLocating(true)
    setStatus('현재 위치를 확인하는 중입니다.')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== request.current) return
        setPlace(`위도 ${coords.latitude.toFixed(5)}, 경도 ${coords.longitude.toFixed(5)}`)
        setStatus('현재 위치를 입력했습니다.')
        setLocating(false)
      },
      ({ code }) => {
        if (id !== request.current) return
        setStatus(code === 1
          ? '위치 접근이 허용되지 않았습니다. 장소를 직접 입력할 수 있습니다.'
          : '현재 위치를 확인하지 못했습니다. 다시 시도하거나 장소를 직접 입력해 주세요.')
        setLocating(false)
      },
      { timeout: 10000 },
    )
  }

  return (
    <div className="diary-place-field">
      <label>
        장소
        <input name="place" value={place} onChange={(event) => {
          request.current += 1
          setLocating(false)
          setStatus('')
          setPlace(event.currentTarget.value)
        }} />
      </label>
      <button type="button" onClick={locate} disabled={locating}>현재 위치 확인</button>
      {status && <p role="status">{status}</p>}
    </div>
  )
}

function formatDate(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00Z`))
}

export function DiaryDetails({ diary }: { diary: Diary }) {
  return (
    <dl className="todo-detail-fields">
      {fields.map(({ name, label }) => (
        <div key={name}>
          <dt>{label}</dt>
          <dd>{name === 'date' ? <time dateTime={diary.date}>{formatDate(diary.date)}</time> : diary[name] || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function DiaryList({ ownerId }: { ownerId: string }) {
  const { result, setResult } = useDiaries(ownerId)
  const diaries = result?.diaries ?? []
  const [mode, setMode] = useState<DialogMode | null>(() => {
    const id = new URLSearchParams(window.location.search).get('diary')
    return id ? { kind: 'detail', id } : null
  })
  const [saving, setSaving] = useState(false)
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
    if (saveInFlight.current) return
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
      const diary = await writeDiary(ownerId, values, selected?.id)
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
        onClick={() => setMode({ kind: 'create' })}>
        + 일기 작성
      </button>

      {sortedDiaries.length ? (
        <ul className="diary-cards" aria-label="일기 목록">
          {sortedDiaries.map((diary) => (
            <li key={diary.id} className="diary-card">
              <div>
                <h2>{diary.title}</h2>
                <p>{diary.content}</p>
              </div>
              <div className="diary-card-actions">
                <time dateTime={diary.date}>{formatDate(diary.date)}</time>
                <button type="button" aria-label={`${diary.title} 상세`} aria-haspopup="dialog"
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
              <DiaryDetails diary={selected} />
            ) : (
              fields.map(({ name, label, required }) => {
                if (name === 'mood' || name === 'weather') {
                  return <PictureChoices key={name} name={name} label={label} value={selected?.[name]} />
                }
                if (name === 'place') return <PlaceField key={name} value={selected?.place} />

                return (
                  <label key={name}>
                    {label}
                    {name === 'content' ? (
                      <textarea name={name} rows={5} required={required} defaultValue={selected?.content}
                        onInput={(event) => event.currentTarget.setCustomValidity('')} />
                    ) : (
                      <input name={name} required={required} defaultValue={selected?.[name]}
                        ref={name === 'title' ? titleInput : undefined}
                        type={name === 'date' ? 'date' : 'text'}
                        max={name === 'date' ? '9999-12-31' : undefined}
                        pattern={name === 'title' ? String.raw`.*\S.*` : undefined} />
                    )}
                  </label>
                )
              })
            )}
            {writeError && <p role="alert">{writeError}</p>}
            <div className="todo-form-actions">
              {isDetail && selected ? (
                <>
                  <button type="button" disabled={saving} onClick={() => deleteDiary(selected)}>삭제</button>
                  <button type="button" disabled={saving} onClick={closeDialog}>닫기</button>
                  <button className="todo-add" type="button" disabled={saving} onClick={() => {
                    setWriteError('')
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
                  <button className="todo-add" type="submit" disabled={saving}>{saving ? '저장 중…' : selected ? '저장' : '등록하기'}</button>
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
