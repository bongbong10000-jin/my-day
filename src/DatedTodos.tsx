import { useEffect, useRef, useState } from 'react'
import { DiaryDetails } from './DiaryList'
import { useDiaries } from './diaries'
import type { Diary } from './diaries'
import { useRegionName } from './regions'
import TodoDetailDialog from './TodoDetailDialog'
import TodoRegistration from './TodoRegistration'
import { useCalendarHolidays } from './useCalendarHolidays'
import { useCalendarWeather } from './useCalendarWeather'
import { useTodos } from './todos'
import type { Todo } from './todos'
import { getWeatherCondition } from './weather'

const weekdays = ['일', '월', '화', '수', '목', '금', '토']
const fullDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full' })

function dateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function DatedTodoList({ ownerId, todos }: { ownerId: string; todos: Todo[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  return (
    <>
      <ul className="dated-todos" hidden={todos.length === 0}>
        {todos.map(({ id, title, completed }) => (
          <li key={id}>
            <button type="button" aria-haspopup="dialog" onClick={() => {
              setStatus('')
              setSelectedId(id)
            }}>
              {completed ? <><span aria-label="완료">✓</span> <s>{title}</s></> : title}
            </button>
          </li>
        ))}
      </ul>
      <div className="dated-todo-status" role="status">{status}</div>
      {selectedId && (
        <TodoDetailDialog
          key={selectedId}
          ownerId={ownerId}
          todoId={selectedId}
          onClose={() => setSelectedId(null)}
          onDeleted={() => setStatus('할 일이 삭제되었습니다.')}
        />
      )}
    </>
  )
}

export function DashboardTodos({ ownerId }: { ownerId: string }) {
  const [today, setToday] = useState(() => new Date())
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const todayKey = dateKey(today)
  const nextDayAt = tomorrow.getTime()
  const { todos, isLoading, error } = useTodos(ownerId)
  const todaysTodos = todos.filter((todo) => todo.date === todayKey)
  const completed = todos.filter((todo) => todo.completed === true).length
  const inProgress = todos.length - completed

  useEffect(() => {
    const refreshDate = () => setToday(new Date())
    const timer = window.setTimeout(refreshDate, Math.max(0, nextDayAt - Date.now()))
    window.addEventListener('pageshow', refreshDate)
    window.addEventListener('focus', refreshDate)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', refreshDate)
      window.removeEventListener('focus', refreshDate)
    }
  }, [nextDayAt])

  return (
    <>
      {isLoading ? <p role="status">할 일을 불러오는 중입니다.</p>
        : error ? <p role="alert">할 일을 불러오지 못했습니다.</p>
        : (
          <>
            <p className="todo-count">전체 {todos.length}개 · 진행 중 {inProgress}개 · 완료 {completed}개</p>
            {todaysTodos.length === 0 && <p role="status">오늘 등록된 할 일이 없습니다.</p>}
          </>
        )}
      <ul className="dated-todos" hidden={todaysTodos.length === 0}>
        {todaysTodos.map(({ id, title, completed }) => (
          <li key={id}>
            <span className="dashboard-todo-title">
              {completed ? <><span aria-label="완료">✓</span> <s>{title}</s></> : title}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

export function CalendarTodos({ ownerId, today }: { ownerId: string; today: Date }) {
  const [selectedDate, setSelectedDate] = useState(today)
  const [registrationStatus, setRegistrationStatus] = useState('')
  const year = selectedDate.getFullYear()
  const holidays = useCalendarHolidays(year)
  const month = selectedDate.getMonth()
  const first = new Date(year, month, 1)
  const next = new Date(year, month + 1, 1)
  const lastDay = new Date(year, month + 1, 0).getDate()
  const start = dateKey(first)
  const end = dateKey(next)
  const weather = useCalendarWeather(start, dateKey(new Date(year, month, lastDay)))
  const region = useRegionName(weather.coordinates)
  const { todos, isLoading, error } = useTodos(ownerId, start, end)
  const { result: diaryResult } = useDiaries(ownerId, { start, end })
  const byDate = new Map<string, Todo[]>()
  for (const todo of todos) {
    const sameDay = byDate.get(todo.date)
    if (sameDay) sameDay.push(todo)
    else byDate.set(todo.date, [todo])
  }
  const selectedKey = dateKey(selectedDate)
  const selectedTodos = byDate.get(selectedKey) ?? []
  const diariesByDate = new Map<string, Diary[]>()
  for (const diary of diaryResult?.diaries ?? []) {
    const sameDay = diariesByDate.get(diary.date)
    if (sameDay) sameDay.push(diary)
    else diariesByDate.set(diary.date, [diary])
  }
  const selectedDiaries = diariesByDate.get(selectedKey) ?? []
  const todayKey = dateKey(today)

  return (
    <main className="dashboard todo-list-page calendar-page">
      <h1>캘린더</h1>
      <section className="card calendar-card" aria-labelledby="calendar-month">
        <div className="calendar-month-nav">
          <button type="button" aria-label="이전 달" onClick={() => setSelectedDate(new Date(year, month - 1, 1))}>‹</button>
          <h2 id="calendar-month" aria-live="polite">{year}년 {month + 1}월</h2>
          <button type="button" aria-label="다음 달" onClick={() => setSelectedDate(next)}>›</button>
        </div>
        <div className="calendar-grid">
          {weekdays.map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
          {Array.from({ length: first.getDay() }, (_, index) => <span key={index} aria-hidden="true" />)}
          {Array.from({ length: lastDay }, (_, index) => {
            const date = new Date(year, month, index + 1)
            const key = dateKey(date)
            const holiday = holidays?.get(key)
            const dayTodos = byDate.get(key) ?? []
            const diaryCount = diariesByDate.get(key)?.length ?? 0
            const code = key === weather.today ? weather.current?.code : weather.history?.get(key)
            const condition = code === undefined ? undefined : getWeatherCondition(code, key === weather.today ? weather.current?.isDay : true)
            return (
              <button
                key={key}
                type="button"
                className="calendar-day"
                aria-label={`${fullDate.format(date)}${holiday ? `, ${holiday}` : ''}${dayTodos.length ? `, 할 일 ${dayTodos.length}개` : ''}${diaryCount ? `, 일기 ${diaryCount}개` : ''}${condition ? `, 날씨 ${condition.label}` : ''}`}
                aria-pressed={key === selectedKey}
                aria-current={key === todayKey ? 'date' : undefined}
                onClick={() => setSelectedDate(date)}
              >
                <span className="calendar-day-heading">
                  <span className={holiday ? 'calendar-holiday-date' : undefined}>{index + 1}</span>
                  {condition && <span className="calendar-day-weather" title={condition.label} aria-hidden="true">{condition.icon}</span>}
                </span>
                {holiday && <span className="calendar-holiday-name" aria-hidden="true">{holiday}</span>}
                {dayTodos.length > 0 && (
                  <span className="calendar-preview" aria-hidden="true">
                    <span>{dayTodos[0].title}</span>
                    {dayTodos.length > 1 && <span>+{dayTodos.length - 1}</span>}
                  </span>
                )}
                {diaryCount > 0 && <span className="calendar-preview" aria-hidden="true"><span>일기 {diaryCount}개</span></span>}
              </button>
            )
          })}
        </div>
        <div className="calendar-weather-controls">
          <div className="calendar-weather-actions">
            <button type="button" disabled={weather.locating} aria-describedby="calendar-weather-location" onClick={weather.useLocation}>
              {weather.coordinates ? '위치 다시 확인' : '위치 사용'}
            </button>
            <p className="weather-note" id="calendar-weather-location">
              날짜별 날씨와 지역명을 표시하기 위해 현재 위치의 위도와 경도를 Open-Meteo와 카카오에 전송합니다.
            </p>
            {weather.coordinates && <>
              {region.canRetry && <button type="button" className="region-retry" aria-describedby="calendar-weather-region"
                onClick={region.retry}>다시 조회</button>}
              <p id="calendar-weather-region">날씨 조회 기준 지역 · <span aria-live="polite">{region.label}</span></p>
            </>}
          </div>
          {(weather.locationError || weather.error || weather.loading) && <p role="status">
            {weather.locationError || weather.error || (weather.locating ? '현재 위치를 확인하는 중입니다.' : '날씨를 불러오는 중입니다.')}
          </p>}
          {weather.error && <button type="button" onClick={weather.retry}>날씨 다시 조회</button>}
        </div>
      </section>
      <section className="card calendar-card" aria-labelledby="calendar-date">
        <div className="calendar-date-actions">
          <h2 id="calendar-date">{fullDate.format(selectedDate)}</h2>
          <TodoRegistration
            ownerId={ownerId}
            defaultDate={selectedKey}
            onOpen={() => setRegistrationStatus('')}
            onRegistered={(_id, date) => {
              setSelectedDate(new Date(`${date}T00:00:00`))
              setRegistrationStatus('할 일이 등록되었습니다.')
            }}
          />
        </div>
        <div className="dated-todo-status" role="status">{registrationStatus}</div>
        {isLoading ? <p role="status">할 일을 불러오는 중입니다.</p>
          : error ? <p role="alert">이 달의 할 일을 불러오지 못했습니다.</p>
          : selectedTodos.length === 0 && (
            <p role="status">{todos.length ? '선택한 날짜에 등록된 할 일이 없습니다.' : '이 달에 등록된 할 일이 없습니다.'}</p>
          )}
        <DatedTodoList key={selectedKey} ownerId={ownerId} todos={selectedTodos} />
        <section aria-labelledby="calendar-diaries-title">
          <h3 id="calendar-diaries-title">일기</h3>
          {!diaryResult ? <p role="status">일기를 불러오는 중입니다.</p>
            : diaryResult.error ? <p role="alert">일기를 불러오지 못했습니다.</p>
            : selectedDiaries.length ? <CalendarDiaryList key={selectedKey} diaries={selectedDiaries} />
            : <p>선택한 날짜에 작성한 일기가 없습니다.</p>}
        </section>
      </section>
      <footer className="weather-note">
        날씨 제공 <a href="https://open-meteo.com/">Open-Meteo</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        {' · '}날씨 코드를 아이콘으로 변환했습니다.
        {weather.coordinates && <> · 지역명 제공 <a href="https://map.kakao.com/">카카오맵</a></>}
      </footer>
    </main>
  )
}

function CalendarDiaryList({ diaries }: { diaries: Diary[] }) {
  const [selectedId, setSelectedId] = useState<string>()
  const selected = diaries.find((diary) => diary.id === selectedId)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (selectedId && !dialog.current?.open) dialog.current?.showModal()
  }, [selectedId])

  return (
    <>
      <ul className="dated-todos">
        {diaries.map((diary) => (
          <li key={diary.id}><button type="button" aria-haspopup="dialog" onClick={() => setSelectedId(diary.id)}>{diary.title}</button></li>
        ))}
      </ul>
      {selected && (
        <dialog ref={dialog} className="todo-add-dialog" aria-labelledby="calendar-diary-detail" onClose={() => setSelectedId(undefined)}>
          <div className="todo-add-form">
            <h2 id="calendar-diary-detail">일기 상세</h2>
            <DiaryDetails diary={selected} />
            <div className="todo-form-actions"><button type="button" onClick={() => dialog.current?.close()}>닫기</button></div>
          </div>
        </dialog>
      )}
    </>
  )
}
