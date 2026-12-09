import { useEffect, useRef, useState } from 'react'
import TodoDetailDialog from './TodoDetailDialog'
import TodoRegistration from './TodoRegistration'
import CurrentAdministrativeRegion from './CurrentAdministrativeRegion'
import { fetchTodos, formatDate, notifyTodoChanged, updateTodo, useTodoRefresh } from './todos'
import type { Todo } from './todos'
import './TodoList.css'

const filters = [
  { id: 'all', label: '전체', summary: '전체 할 일' },
  { id: 'pending', label: '진행 중', summary: '진행 중' },
  { id: 'completed', label: '완료', summary: '완료' },
] as const

type Filter = (typeof filters)[number]['id']
const maxPageSize = 5

export default function TodoList({ ownerId }: { ownerId: string }) {
  const [todos, setTodos] = useState<Todo[]>([])
  const [listResult, setListResult] = useState<{ revision: number; error: string }>()
  const newTodoId = useRef<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [isExpanded, setIsExpanded] = useState(true)
  const [rowLimit, setRowLimit] = useState(3)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [completionError, setCompletionError] = useState('')
  const [pendingCompletions, setPendingCompletions] = useState<string[]>([])
  const completionRequests = useRef(new Set<string>())
  const [selection, setSelection] = useState<{ id: string; confirmDelete?: boolean } | null>(null)
  const revision = useTodoRefresh()
  const isListLoading = !listResult || listResult.revision !== revision
  const listError = isListLoading ? '' : listResult.error
  const completed = todos.filter((todo) => todo.completed).length
  const counts = { all: todos.length, pending: todos.length - completed, completed }
  const percent = counts.all === 0 ? 0 : Math.round((completed / counts.all) * 100)
  const visibleTodos = todos.filter((todo) => filter === 'all' || todo.completed === (filter === 'completed'))
  const pageSize = isExpanded ? maxPageSize : rowLimit
  const pageCount = Math.max(1, Math.ceil(todos.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const displayedTodos = filter === 'all'
    ? visibleTodos.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : visibleTodos

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetchTodos(ownerId, signal).then((loaded) => {
      if (signal.aborted) return
      setTodos(loaded)
      setListResult({ revision, error: '' })
      if (newTodoId.current) {
        const index = loaded.findIndex(({ id }) => id === newTodoId.current)
        newTodoId.current = null
        if (index >= 0) {
          setIsExpanded(true)
          setPage(Math.floor(index / maxPageSize) + 1)
        }
      }
    }).catch(() => {
      if (!signal.aborted) setListResult({ revision, error: '할 일 목록을 불러오지 못했습니다.' })
    })
    return () => controller.abort()
  }, [ownerId, revision])

  async function setCompleted(id: string, checked: boolean) {
    const requests = completionRequests.current
    if (requests.has(id)) return
    requests.add(id)
    setPendingCompletions([...requests])
    setCompletionError('')
    try {
      const updated = await updateTodo(ownerId, id, {
        is_completed: checked,
        completed_at: checked ? new Date().toISOString() : null,
      })
      setTodos((current) => current.map((todo) => todo.id === id ? { ...todo, completed: updated.completed } : todo))
      notifyTodoChanged()
    } catch {
      setCompletionError('할 일의 완료 상태를 저장하지 못했습니다.')
    } finally {
      requests.delete(id)
      setPendingCompletions([...requests])
    }
  }

  function handleRegistered(id: string) {
    if (filter === 'completed') setFilter('all')
    newTodoId.current = id
    setStatus('할 일이 등록되었습니다.')
  }

  function handleDeleted(id: string) {
    const updated = todos.filter((todo) => todo.id !== id)
    setTodos(updated)
    setPage((current) => Math.min(current, Math.max(1, Math.ceil(updated.length / pageSize))))
    setStatus('할 일이 삭제되었습니다.')
  }

  return (
    <main className="dashboard todo-list-page">
      <h1>할 일 목 록</h1>
      <TodoRegistration ownerId={ownerId} onOpen={() => setStatus('')} onRegistered={handleRegistered} />
      <CurrentAdministrativeRegion />
      <div role="status">{status}</div>
      {completionError && <p role="alert">{completionError}</p>}
      {selection && (
        <TodoDetailDialog
          key={selection.id}
          ownerId={ownerId}
          todoId={selection.id}
          confirmDelete={selection.confirmDelete}
          onClose={() => setSelection(null)}
          onDeleted={handleDeleted}
          onEdit={(id, fields) => setTodos((current) =>
            current.map((todo) => todo.id === id ? { ...todo, ...fields } : todo))}
        />
      )}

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

      {isListLoading ? (
        <p className="todo-empty" role="status">할 일 목록을 불러오는 중입니다.</p>
      ) : listError ? (
        <p className="todo-empty" role="alert">{listError}</p>
      ) : visibleTodos.length > 0 ? (
        <ul id="todo-list" className="todo-list" aria-label="할 일 목록">
          {displayedTodos.map((todo) => {
            const { id, title, date, completed } = todo
            return (
              <li className="todo-item" key={id}>
                <div className="todo-item-main">
                  <input type="checkbox" aria-label={title} checked={completed} disabled={pendingCompletions.includes(id)}
                    onChange={(event) => { void setCompleted(id, event.target.checked) }} />
                  <button className="todo-item-title" type="button" aria-haspopup="dialog" onClick={() => {
                    setStatus('')
                    setSelection({ id })
                  }}>
                    {title}
                  </button>
                </div>
                {date ? <time dateTime={date}>{formatDate(date)}</time> : <span>—</span>}
                <button type="button" aria-label={`${title} 삭제`} aria-haspopup="dialog" onClick={() => {
                  setStatus('')
                  setSelection({ id, confirmDelete: true })
                }}>삭제</button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="todo-empty" role="status">{todos.length === 0 ? '등록된 할 일이 없습니다.' : '해당하는 할 일이 없습니다.'}</p>
      )}

      {!isListLoading && !listError && filter === 'all' && pageCount > 1 && (
        <nav className="todo-pagination" aria-label="할 일 목록 페이지">
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
            <button
              key={pageNumber}
              type="button"
              aria-label={`${pageNumber}페이지`}
              aria-current={currentPage === pageNumber ? 'page' : undefined}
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
