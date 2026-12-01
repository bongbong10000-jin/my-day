import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import './TodoList.css'

const initialTodos = [
  { id: 1, title: '주간일정', date: '12-01', completed: false },
  { id: 2, title: '도서관 책 반납하기', date: '12-02', completed: false },
  { id: 3, title: '아침산책', date: '12-01', completed: true },
  { id: 4, title: '다음 주 장보기 목록', date: '12-06', completed: false },
  { id: 5, title: '11월 지출 정리 하기', date: '12-01', completed: true },
]

const filters = [
  { id: 'all', label: '전체', summary: '전체 할 일' },
  { id: 'pending', label: '진행 중', summary: '진행 중' },
  { id: 'completed', label: '완료', summary: '완료' },
] as const

type Filter = (typeof filters)[number]['id']

function formatDate(date: string) {
  const [month, day] = date.split('-').slice(-2)
  return `${Number(month)}월 ${Number(day)}일`
}

export default function TodoList() {
  const [todos, setTodos] = useState(initialTodos)
  const [filter, setFilter] = useState<Filter>('all')
  const [isAdding, setIsAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const nextId = useRef(initialTodos.length + 1)
  const completed = todos.filter((todo) => todo.completed).length
  const counts = { all: todos.length, pending: todos.length - completed, completed }
  const percent = counts.all === 0 ? 0 : Math.round((completed / counts.all) * 100)
  const visibleTodos = todos.filter((todo) => filter === 'all' || todo.completed === (filter === 'completed'))

  function setCompleted(id: number, checked: boolean) {
    setTodos((current) => current.map((todo) => todo.id === id ? { ...todo, completed: checked } : todo))
  }

  function closeAddForm() {
    setIsAdding(false)
    addButton.current?.focus()
  }

  function addTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title') ?? '').trim()
    const date = String(data.get('date') ?? '')
    if (!title || !date) return

    const todo = { id: nextId.current++, title, date, completed: false }
    setTodos((current) => [...current, todo])
    if (filter === 'completed') setFilter('all')
    closeAddForm()
  }

  function deleteTodo(id: number) {
    setTodos((current) => current.filter((todo) => todo.id !== id))
  }

  return (
    <main className="dashboard todo-list-page">
      <h1>할 일 목 록</h1>
      <button
        ref={addButton}
        className="todo-add"
        type="button"
        aria-expanded={isAdding}
        aria-controls="todo-add-form"
        onClick={() => setIsAdding((open) => !open)}
      >
        + 할 일 등록
      </button>
      <div id="todo-add-form" hidden={!isAdding}>
        {isAdding && (
          <form className="todo-add-form" onSubmit={addTodo}>
            <label>
              할 일 제목
              <input name="title" required pattern={String.raw`.*\S.*`} title="공백 이외의 문자를 입력해 주세요." autoFocus />
            </label>
            <label>
              날짜
              <input type="date" name="date" required />
            </label>
            <div className="todo-form-actions">
              <button className="todo-add" type="submit">등록</button>
              <button type="button" onClick={closeAddForm}>취소</button>
            </div>
          </form>
        )}
      </div>

      <div className="todo-filters" role="group" aria-label="할 일 필터">
        {filters.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {label} <span>{counts[id]}</span>
          </button>
        ))}
      </div>

      {visibleTodos.length > 0 ? (
        <ul className="todo-list" aria-label="할 일 목록">
          {visibleTodos.map(({ id, title, date, completed }) => (
              <li className="todo-item" key={id}>
                <label>
                  <input type="checkbox" checked={completed} onChange={(event) => setCompleted(id, event.target.checked)} />
                  <span className="todo-item-title">{title}</span>
                </label>
                <time dateTime={date}>{formatDate(date)}</time>
                <button type="button" aria-label={`${title} 삭제`} onClick={() => deleteTodo(id)}>삭제</button>
              </li>
          ))}
        </ul>
      ) : (
        <p className="todo-empty" role="status">해당하는 할 일이 없습니다.</p>
      )}

      <dl className="todo-summary">
        {filters.map(({ id, summary }) => (
          <div key={id}>
            <dt>{summary}</dt>
            <dd>{counts[id]}개</dd>
          </div>
        ))}
      </dl>

      <section className="todo-progress" aria-labelledby="todo-progress-title">
        <h2 id="todo-progress-title">할 일 완료율 <span>{percent}%</span></h2>
        <progress aria-labelledby="todo-progress-title" value={percent} max={100} />
        <p aria-live="polite">전체 {counts.all}개 중 {completed}개 완료</p>
      </section>
    </main>
  )
}
