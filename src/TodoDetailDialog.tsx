import { useEffect, useRef, useState } from 'react'
import type { FormEvent, Ref } from 'react'
import { fetchTodo, formatDate, readTodoFields } from './todos'
import type { Todo } from './todos'
import './TodoList.css'

export function TodoFields({ todo, titleInput, saving }: { todo?: Todo; titleInput?: Ref<HTMLInputElement>; saving?: boolean }) {
  const legacyDate = todo && /^\d{2}-\d{2}$/.test(todo.date) ? todo.date : undefined

  return (
    <>
      <label>
        할 일 제목
        <input
          ref={titleInput}
          name="title"
          defaultValue={todo?.title}
          readOnly={saving}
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
          required={Boolean(todo?.date && !legacyDate)}
          readOnly={saving}
          onInput={({ currentTarget }) => {
            const date = currentTarget.value
            const limitedDate = date.replace(/^(\d{4})\d+(?=-)/, '$1')
            if (limitedDate !== date) currentTarget.value = limitedDate
          }}
        />
      </label>
      <label>
        세부 내용
        <textarea name="details" rows={4} defaultValue={todo?.details} readOnly={saving} />
      </label>
    </>
  )
}

type Props = {
  todoId: string
  onClose: () => void
  onEdit?: (id: string, fields: Pick<Todo, 'title' | 'date' | 'details'>) => void
}

export default function TodoDetailDialog({ todoId, onClose, onEdit }: Props) {
  const detailDialog = useRef<HTMLDialogElement>(null)
  const [selectedTodo, setSelectedTodo] = useState<Todo | null>(null)
  const [detailError, setDetailError] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const editTitleInput = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = detailDialog.current
    dialog?.showModal()
    const controller = new AbortController()
    const { signal } = controller
    fetchTodo(todoId, signal).then((todo) => {
      if (signal.aborted) return
      if (todo) setSelectedTodo(todo)
      else setDetailError('선택한 할 일을 찾을 수 없습니다.')
    }).catch(() => {
      if (!signal.aborted) setDetailError('할 일 상세 정보를 불러오지 못했습니다.')
    })
    return () => {
      controller.abort()
      dialog?.close()
    }
  }, [todoId])

  useEffect(() => {
    if (isEditing) editTitleInput.current?.focus()
    else if (selectedTodo) editButton.current?.focus()
  }, [isEditing, selectedTodo])

  function editTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTodo || !isEditing || !onEdit) return

    const fields = readTodoFields(event.currentTarget, selectedTodo.date)
    if (!fields) return

    onEdit(todoId, fields)
    setSelectedTodo({ ...selectedTodo, ...fields })
    setIsEditing(false)
  }

  function closeDetails() {
    detailDialog.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={detailDialog}
      className="todo-add-dialog todo-detail-dialog"
      aria-labelledby="todo-detail-title"
      onCancel={(event) => {
        event.preventDefault()
        closeDetails()
      }}
    >
      <form className="todo-add-form" onSubmit={editTodo}>
        <h2 id="todo-detail-title">할 일 상세</h2>
        {detailError && <p role="alert">{detailError}</p>}
        {!selectedTodo && !detailError && <p role="status">할 일 상세 정보를 불러오는 중입니다.</p>}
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
              <dd>{selectedTodo.date ? <time dateTime={selectedTodo.date}>{selectedTodo.date}</time> : '—'}</dd>
            </div>
            <div>
              <dt>세부 내용</dt>
              <dd>{selectedTodo.details || '—'}</dd>
            </div>
            <div>
              <dt>완료 여부</dt>
              <dd>{selectedTodo.completed ? '완료' : '진행 중'}</dd>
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
              {onEdit && <button key="edit" ref={editButton} className="todo-add" type="button" disabled={!selectedTodo} onClick={() => setIsEditing(true)}>수정</button>}
            </>
          )}
        </div>
        <button className="todo-dialog-close" type="button" aria-label="닫기" onClick={closeDetails}>×</button>
      </form>
    </dialog>
  )
}
