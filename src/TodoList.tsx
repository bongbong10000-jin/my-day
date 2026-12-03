import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import TodoDetailDialog, { TodoFields } from './TodoDetailDialog'
import { fetchTodos, formatDate, notifyTodoRegistered, readTodoFields, useTodoRefresh } from './todos'
import type { Todo } from './todos'
import { supabase } from './supabase'
import './TodoList.css'

const filters = [
  { id: 'all', label: '전체', summary: '전체 할 일' },
  { id: 'pending', label: '진행 중', summary: '진행 중' },
  { id: 'completed', label: '완료', summary: '완료' },
] as const

type Filter = (typeof filters)[number]['id']
const maxPageSize = 5

export default function TodoList() {
  const [todos, setTodos] = useState<Todo[]>([])
  const [registration, setRegistration] = useState<string | null>(null)
  const [listResult, setListResult] = useState<{ registration: string | null; revision: number; error: string }>()
  const newTodoId = useRef<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [isExpanded, setIsExpanded] = useState(true)
  const [rowLimit, setRowLimit] = useState(3)
  const [page, setPage] = useState(1)
  const addDialog = useRef<HTMLDialogElement>(null)
  const addForm = useRef<HTMLFormElement>(null)
  const saveInFlight = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [addError, setAddError] = useState('')
  const [addStatus, setAddStatus] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)
  const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null)
  const revision = useTodoRefresh()
  const isListLoading = !listResult || listResult.registration !== registration || listResult.revision !== revision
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
    fetchTodos(signal).then((loaded) => {
      if (signal.aborted) return
      setTodos(loaded)
      setListResult({ registration, revision, error: '' })
      if (newTodoId.current) {
        const index = loaded.findIndex(({ id }) => id === newTodoId.current)
        newTodoId.current = null
        if (index >= 0) {
          setIsExpanded(true)
          setPage(Math.floor(index / maxPageSize) + 1)
        }
      }
    }).catch(() => {
      if (!signal.aborted) setListResult({ registration, revision, error: '할 일 목록을 불러오지 못했습니다.' })
    })
    return () => controller.abort()
  }, [registration, revision])

  function setCompleted(id: string, checked: boolean) {
    setTodos((current) => current.map((todo) => todo.id === id ? { ...todo, completed: checked } : todo))
  }

  function closeAddForm() {
    if (!saveInFlight.current) addDialog.current?.close()
  }

  async function addTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saveInFlight.current) return
    const form = event.currentTarget
    const fields = readTodoFields(form)
    if (!fields) {
      setAddError('할 일 제목을 입력해 주세요.')
      titleInput.current?.focus()
      return
    }
    if (!supabase) {
      setAddError('저장 서비스가 설정되지 않았습니다.')
      return
    }

    saveInFlight.current = true
    setIsSaving(true)
    setAddError('')
    let registeredId: string
    try {
      const { data, error } = await supabase.from('todos').insert({
        title: fields.title,
        due_date: fields.date || null,
        description: fields.details || null,
        is_completed: false,
      }).select('id').single()
      if (error) throw error
      registeredId = data.id
    } catch {
      setAddError('할 일을 저장하지 못했습니다. 다시 시도해 주세요.')
      return
    } finally {
      saveInFlight.current = false
      setIsSaving(false)
    }

    if (filter === 'completed') setFilter('all')
    newTodoId.current = registeredId
    setRegistration(registeredId)
    notifyTodoRegistered(registeredId)
    form.reset()
    closeAddForm()
    setAddStatus('할 일이 등록되었습니다.')
  }

  function deleteTodo(id: string) {
    const updated = todos.filter((todo) => todo.id !== id)
    setTodos(updated)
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
          setAddError('')
          setAddStatus('')
          addForm.current?.reset()
          addDialog.current?.showModal()
          titleInput.current?.focus()
        }}
      >
        + 할 일 등록
      </button>
      <div role="status">{addStatus}</div>
      <dialog
        ref={addDialog}
        className="todo-add-dialog"
        aria-labelledby="todo-add-title"
        onCancel={(event) => {
          if (saveInFlight.current) event.preventDefault()
        }}
      >
        <form
          ref={addForm}
          className="todo-add-form"
          onSubmit={addTodo}
          onInvalid={(event) => {
            if (event.target === titleInput.current) setAddError('할 일 제목을 입력해 주세요.')
          }}
        >
          <h2 id="todo-add-title">할 일 등록</h2>
          <TodoFields titleInput={titleInput} saving={isSaving} />
          {addError && <p role="alert">{addError}</p>}
          <div className="todo-form-actions">
            <button type="button" onClick={closeAddForm} disabled={isSaving}>취소</button>
            <button className="todo-add" type="submit" disabled={isSaving}>
              {isSaving ? '저장 중…' : '등록하기'}
            </button>
          </div>
          <button className="todo-dialog-close" type="button" aria-label="닫기" onClick={closeAddForm} disabled={isSaving}>×</button>
        </form>
      </dialog>
      {selectedTodoId && (
        <TodoDetailDialog
          key={selectedTodoId}
          todoId={selectedTodoId}
          onClose={() => setSelectedTodoId(null)}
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
                  <input type="checkbox" aria-label={title} checked={completed} onChange={(event) => setCompleted(id, event.target.checked)} />
                  <button className="todo-item-title" type="button" aria-haspopup="dialog" onClick={() => setSelectedTodoId(id)}>
                    {title}
                  </button>
                </div>
                {date ? <time dateTime={date}>{formatDate(date)}</time> : <span>—</span>}
                <button type="button" aria-label={`${title} 삭제`} onClick={() => deleteTodo(id)}>삭제</button>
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
