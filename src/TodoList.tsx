import { useEffect, useRef, useState } from 'react'
import type { FormEvent, Ref } from 'react'
import './TodoList.css'

type Todo = { id: number; title: string; date: string; details?: string; completed: boolean }

const storageKey = 'my-day.todos'
const initialTodos: Todo[] = [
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
const maxPageSize = 5

function loadTodos(): Todo[] {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored) {
      const parsed: unknown = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    // Keep the list usable if browser storage is unavailable.
  }
  return initialTodos
}

function formatDate(date: string) {
  const [month, day] = date.split('-').slice(-2)
  return `${Number(month)}월 ${Number(day)}일`
}

function TodoFields({ todo, titleInput }: { todo?: Todo; titleInput?: Ref<HTMLInputElement> }) {
  const legacyDate = todo && /^\d{2}-\d{2}$/.test(todo.date) ? todo.date : undefined

  return (
    <>
      <label>
        할 일 제목
        <input
          ref={titleInput}
          name="title"
          defaultValue={todo?.title}
          required
          pattern={String.raw`.*\S.*`}
          title="공백 이외의 문자를 입력해 주세요."
        />
      </label>
      <label>
        {legacyDate ? `날짜 (기존 날짜 ${formatDate(legacyDate)}, 비워 두면 유지)` : '날짜'}
        <input
          type="date"
          name="date"
          defaultValue={legacyDate ? undefined : todo?.date}
          max="9999-12-31"
          required={!legacyDate}
          onInput={({ currentTarget }) => {
            const date = currentTarget.value
            const limitedDate = date.replace(/^(\d{4})\d+(?=-)/, '$1')
            if (limitedDate !== date) currentTarget.value = limitedDate
          }}
        />
      </label>
      <label>
        세부 내용
        <textarea name="details" rows={4} defaultValue={todo?.details} />
      </label>
    </>
  )
}

function readTodoFields(form: HTMLFormElement, fallbackDate = '') {
  const data = new FormData(form)
  const title = String(data.get('title') ?? '').trim()
  const date = String(data.get('date') || fallbackDate)
  const details = String(data.get('details') ?? '').trim()
  return title && date ? { title, date, details } : null
}

export default function TodoList() {
  const [todos, setTodos] = useState(loadTodos)
  const [filter, setFilter] = useState<Filter>('all')
  const [isExpanded, setIsExpanded] = useState(true)
  const [rowLimit, setRowLimit] = useState(3)
  const [page, setPage] = useState(1)
  const addDialog = useRef<HTMLDialogElement>(null)
  const addForm = useRef<HTMLFormElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const detailDialog = useRef<HTMLDialogElement>(null)
  const [selectedTodoId, setSelectedTodoId] = useState<number | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const editTitleInput = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const selectedTodo = todos.find((todo) => todo.id === selectedTodoId)
  const completed = todos.filter((todo) => todo.completed).length
  const counts = { all: todos.length, pending: todos.length - completed, completed }
  const percent = counts.all === 0 ? 0 : Math.round((completed / counts.all) * 100)
  const visibleTodos = todos.filter((todo) => filter === 'all' || todo.completed === (filter === 'completed'))
  const pageSize = isExpanded ? maxPageSize : rowLimit
  const pageCount = Math.max(1, Math.ceil(todos.length / pageSize))
  const displayedTodos = filter === 'all'
    ? visibleTodos.slice((page - 1) * pageSize, page * pageSize)
    : visibleTodos

  useEffect(() => {
    if (selectedTodoId !== null) detailDialog.current?.showModal()
  }, [selectedTodoId])

  useEffect(() => {
    if (isEditing) editTitleInput.current?.focus()
    else if (selectedTodoId !== null) editButton.current?.focus()
  }, [isEditing, selectedTodoId])

  function saveTodos(updated: Todo[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated))
    } catch {
      // Updates remain available on this page if browser storage is unavailable.
    }
    setTodos(updated)
  }

  function setCompleted(id: number, checked: boolean) {
    saveTodos(todos.map((todo) => todo.id === id ? { ...todo, completed: checked } : todo))
  }

  function closeAddForm() {
    addDialog.current?.close()
  }

  function addTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = readTodoFields(event.currentTarget)
    if (!fields) return

    const id = todos.reduce((maxId, todo) => Math.max(maxId, todo.id), 0) + 1
    const todo = { id, ...fields, completed: false }
    saveTodos([...todos, todo])
    if (filter === 'completed') setFilter('all')
    if (filter !== 'pending') {
      setIsExpanded(true)
      setPage(Math.ceil((todos.length + 1) / maxPageSize))
    }
    closeAddForm()
    setSelectedTodoId(id)
  }

  function editTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTodo) return

    const fields = readTodoFields(event.currentTarget, selectedTodo.date)
    if (!fields) return

    saveTodos(todos.map((todo) => todo.id === selectedTodoId ? { ...todo, ...fields } : todo))
    setIsEditing(false)
  }

  function closeDetails() {
    detailDialog.current?.close()
    setSelectedTodoId(null)
    setIsEditing(false)
  }

  function deleteTodo(id: number) {
    const updated = todos.filter((todo) => todo.id !== id)
    saveTodos(updated)
    setPage((current) => Math.min(current, Math.max(1, Math.ceil(updated.length / pageSize))))
  }

  return (
    <main className="dashboard todo-list-page">
      <h1>할 일 목 록</h1>
      <button
        className="todo-add"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          addForm.current?.reset()
          addDialog.current?.showModal()
          titleInput.current?.focus()
        }}
      >
        + 할 일 등록
      </button>
      <dialog ref={addDialog} className="todo-add-dialog" aria-labelledby="todo-add-title">
        <form ref={addForm} className="todo-add-form" onSubmit={addTodo}>
          <h2 id="todo-add-title">할 일 등록</h2>
          <TodoFields titleInput={titleInput} />
          <div className="todo-form-actions">
            <button type="button" onClick={closeAddForm}>취소</button>
            <button className="todo-add" type="submit">등록하기</button>
          </div>
          <button className="todo-dialog-close" type="button" aria-label="닫기" onClick={closeAddForm}>×</button>
        </form>
      </dialog>
      <dialog
        ref={detailDialog}
        className="todo-add-dialog"
        aria-labelledby="todo-detail-title"
        onCancel={(event) => {
          event.preventDefault()
          closeDetails()
        }}
      >
        <form className="todo-add-form" onSubmit={editTodo}>
          <h2 id="todo-detail-title">할 일 상세</h2>
          {selectedTodo && (isEditing ? (
            <TodoFields todo={selectedTodo} titleInput={editTitleInput} />
          ) : (
            <dl className="todo-detail-fields">
              <div>
                <dt>할 일 제목</dt>
                <dd>{selectedTodo.title}</dd>
              </div>
              <div>
                <dt>날짜</dt>
                <dd><time dateTime={selectedTodo.date}>{selectedTodo.date}</time></dd>
              </div>
              <div>
                <dt>세부 내용</dt>
                <dd>{selectedTodo.details || '—'}</dd>
              </div>
            </dl>
          ))}
          <div className="todo-form-actions">
            {isEditing ? (
              <>
                <button key="cancel" type="button" onClick={() => setIsEditing(false)}>취소</button>
                <button key="save" className="todo-add" type="submit">저장</button>
              </>
            ) : (
              <>
                <button key="close" type="button" onClick={closeDetails}>닫기</button>
                <button key="edit" ref={editButton} className="todo-add" type="button" onClick={() => setIsEditing(true)}>수정</button>
              </>
            )}
          </div>
          <button className="todo-dialog-close" type="button" aria-label="닫기" onClick={closeDetails}>×</button>
        </form>
      </dialog>

      <div className="todo-toolbar">
        <div className="todo-filters" role="group" aria-label="할 일 필터">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} <span>{counts[id]}</span>
            </button>
          ))}
        </div>

        {filter === 'all' && visibleTodos.length > 0 && (
          <div className="todo-list-controls">
            <select aria-label="접을 때 표시할 줄 수" value={rowLimit} onChange={(event) => {
              setRowLimit(Number(event.currentTarget.value))
              if (!isExpanded) setPage(1)
            }}>
              <option value={3}>3줄</option>
              <option value={5}>5줄</option>
            </select>
            <button type="button" aria-expanded={isExpanded} aria-controls="todo-list" onClick={() => {
              setIsExpanded((open) => !open)
              setPage(1)
            }}>
              {isExpanded ? '접기' : '펼치기'}
            </button>
          </div>
        )}
      </div>

      {visibleTodos.length > 0 ? (
        <ul id="todo-list" className="todo-list" aria-label="할 일 목록">
          {displayedTodos.map((todo) => {
            const { id, title, date, completed } = todo
            return (
              <li className="todo-item" key={id}>
                <div className="todo-item-main">
                  <input type="checkbox" aria-label={title} checked={completed} onChange={(event) => setCompleted(id, event.target.checked)} />
                  <button className="todo-item-title" type="button" aria-haspopup="dialog" onClick={() => setSelectedTodoId(id)}>
                    {title}
                  </button>
                </div>
                <time dateTime={date}>{formatDate(date)}</time>
                <button type="button" aria-label={`${title} 삭제`} onClick={() => deleteTodo(id)}>삭제</button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="todo-empty" role="status">해당하는 할 일이 없습니다.</p>
      )}

      {filter === 'all' && pageCount > 1 && (
        <nav className="todo-pagination" aria-label="할 일 목록 페이지">
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
            <button
              key={pageNumber}
              type="button"
              aria-label={`${pageNumber}페이지`}
              aria-current={page === pageNumber ? 'page' : undefined}
              onClick={() => setPage(pageNumber)}
            >
              {pageNumber}
            </button>
          ))}
        </nav>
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
