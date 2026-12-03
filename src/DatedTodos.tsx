import { useState } from 'react'
import TodoDetailDialog from './TodoDetailDialog'
import TodoRegistration from './TodoRegistration'
import { useTodos } from './todos'
import type { Todo } from './todos'

const weekdays = ['일', '월', '화', '수', '목', '금', '토']
const fullDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full' })

function dateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function DatedTodoList({ todos }: { todos: Todo[] }) {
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
          todoId={selectedId}
          onClose={() => setSelectedId(null)}
          onDeleted={() => setStatus('할 일이 삭제되었습니다.')}
        />
      )}
    </>
  )
}

export function DashboardTodos() {
  const { todos, isLoading, error } = useTodos()
  const completed = todos.filter((todo) => todo.completed).length

  return (
    <>
      {isLoading ? <p role="status">할 일을 불러오는 중입니다.</p>
        : error ? <p role="alert">할 일을 불러오지 못했습니다.</p>
        : (
          <>
            <p className="todo-count">전체 {todos.length}개 · 진행 중 {todos.length - completed}개 · 완료 {completed}개</p>
            {todos.length === 0 && <p role="status">등록된 할 일이 없습니다.</p>}
          </>
        )}
      <DatedTodoList todos={todos} />
    </>
  )
}

export function CalendarTodos({ today }: { today: Date }) {
  const [selectedDate, setSelectedDate] = useState(today)
  const [registrationStatus, setRegistrationStatus] = useState('')
  const year = selectedDate.getFullYear()
  const month = selectedDate.getMonth()
  const first = new Date(year, month, 1)
  const next = new Date(year, month + 1, 1)
  const lastDay = new Date(year, month + 1, 0).getDate()
  const { todos, isLoading, error } = useTodos(dateKey(first), dateKey(next))
  const byDate = new Map<string, Todo[]>()
  for (const todo of todos) {
    const sameDay = byDate.get(todo.date)
    if (sameDay) sameDay.push(todo)
    else byDate.set(todo.date, [todo])
  }
  const selectedKey = dateKey(selectedDate)
  const selectedTodos = byDate.get(selectedKey) ?? []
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
            const dayTodos = byDate.get(key) ?? []
            return (
              <button
                key={key}
                type="button"
                className="calendar-day"
                aria-label={`${fullDate.format(date)}${dayTodos.length ? `, 할 일 ${dayTodos.length}개` : ''}`}
                aria-pressed={key === selectedKey}
                aria-current={key === todayKey ? 'date' : undefined}
                onClick={() => setSelectedDate(date)}
              >
                <span>{index + 1}</span>
                {dayTodos.length > 0 && (
                  <span className="calendar-preview" aria-hidden="true">
                    <span>{dayTodos[0].title}</span>
                    {dayTodos.length > 1 && <span>+{dayTodos.length - 1}</span>}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>
      <section className="card calendar-card" aria-labelledby="calendar-date">
        <div className="calendar-date-actions">
          <h2 id="calendar-date">{fullDate.format(selectedDate)}</h2>
          <TodoRegistration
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
        <DatedTodoList key={selectedKey} todos={selectedTodos} />
      </section>
    </main>
  )
}
