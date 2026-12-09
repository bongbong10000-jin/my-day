import { useEffect, useRef, useState } from 'react'
import type { FormEvent, Ref } from 'react'
import CurrentAdministrativeRegion from './CurrentAdministrativeRegion'
import { deleteTodo, fetchTodo, formatDate, notifyTodoChanged, readTodoFields, updateTodo } from './todos'
import type { Todo } from './todos'
import './TodoList.css'

export function TodoFields({ todo, titleInput, saving, defaultDate }: {
  todo?: Todo
  titleInput?: Ref<HTMLInputElement>
  saving?: boolean
  defaultDate?: string
}) {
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
          defaultValue={legacyDate ? undefined : todo?.date ?? defaultDate}
          max="9999-12-31"
          required={Boolean(defaultDate || (todo?.date && !legacyDate))}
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
  ownerId: string
  todoId: string
  onClose: () => void
  onDeleted: (id: string) => void
  confirmDelete?: boolean
  onEdit?: (id: string, fields: Pick<Todo, 'title' | 'date' | 'details'>) => void
}

export default function TodoDetailDialog({ ownerId, todoId, onClose, onDeleted, onEdit, confirmDelete = false }: Props) {
  const detailDialog = useRef<HTMLDialogElement>(null)
  const [selectedTodo, setSelectedTodo] = useState<Todo | null>(null)
  const [detailError, setDetailError] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const editInFlight = useRef(false)
  const [isConfirming, setIsConfirming] = useState(confirmDelete)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteInFlight = useRef(false)
  const cancelDeleteButton = useRef<HTMLButtonElement>(null)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const editTitleInput = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = detailDialog.current
    dialog?.showModal()
    const controller = new AbortController()
    const { signal } = controller
    fetchTodo(ownerId, todoId, signal).then((todo) => {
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
  }, [ownerId, todoId])

  useEffect(() => {
    if (isConfirming) cancelDeleteButton.current?.focus()
    else if (isEditing) editTitleInput.current?.focus()
    else if (selectedTodo) (editButton.current ?? deleteButton.current)?.focus()
  }, [isConfirming, isEditing, selectedTodo])

  async function editTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTodo || !isEditing || !onEdit || editInFlight.current) return

    const fields = readTodoFields(event.currentTarget, selectedTodo.date)
    if (!fields) return

    editInFlight.current = true
    setIsSaving(true)
    setEditError('')
    try {
      const updated = await updateTodo(ownerId, todoId, {
        title: fields.title,
        due_date: fields.date || null,
        description: fields.details || null,
      })
      onEdit(todoId, updated)
      setSelectedTodo(updated)
      setIsEditing(false)
      notifyTodoChanged()
    } catch {
      setEditError('할 일을 수정하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      editInFlight.current = false
      setIsSaving(false)
    }
  }

  function closeDetails() {
    if (editInFlight.current || deleteInFlight.current) return
    detailDialog.current?.close()
    onClose()
  }

  function cancelDelete() {
    if (deleteInFlight.current) return
    if (confirmDelete) closeDetails()
    else {
      setIsConfirming(false)
      setDeleteError('')
    }
  }

  async function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (deleteInFlight.current || !selectedTodo) return

    deleteInFlight.current = true
    setIsDeleting(true)
    setDeleteError('')
    try {
      await deleteTodo(ownerId, todoId)
    } catch {
      setDeleteError('할 일을 삭제하지 못했습니다. 삭제 권한을 확인하거나 다시 시도해 주세요.')
      return
    } finally {
      deleteInFlight.current = false
      setIsDeleting(false)
    }

    closeDetails()
    onDeleted(todoId)
    notifyTodoChanged()
  }

  return (
    <dialog
      ref={detailDialog}
      className={`todo-add-dialog todo-detail-dialog${isConfirming ? ' todo-delete-dialog' : ''}`}
      aria-labelledby="todo-detail-title"
      aria-describedby={isConfirming ? 'todo-delete-prompt' : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (isConfirming) cancelDelete()
        else closeDetails()
      }}
    >
      {isConfirming ? (
        <form className="todo-add-form" onSubmit={confirmDeletion}>
          <h2 id="todo-detail-title">할 일 삭제</h2>
          <p id="todo-delete-prompt">해당 할 일을 삭제하시겠습니까?</p>
          {selectedTodo && <p className="todo-delete-name">{selectedTodo.title}</p>}
          {detailError && <p role="alert">{detailError}</p>}
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="todo-form-actions">
            <button ref={cancelDeleteButton} type="button" onClick={cancelDelete} disabled={isDeleting}>취소</button>
            <button className="todo-delete-confirm" type="submit" disabled={isDeleting || !selectedTodo}>
              {isDeleting ? '삭제 중…' : '삭제'}
            </button>
          </div>
        </form>
      ) : (
        <form className="todo-add-form" onSubmit={editTodo}>
          <h2 id="todo-detail-title">할 일 상세</h2>
          <CurrentAdministrativeRegion />
          {detailError && <p role="alert">{detailError}</p>}
          {!selectedTodo && !detailError && <p role="status">할 일 상세 정보를 불러오는 중입니다.</p>}
          {selectedTodo && (isEditing ? (
            <TodoFields todo={selectedTodo} titleInput={editTitleInput} saving={isSaving} />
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
          {editError && <p role="alert">{editError}</p>}
          <div className="todo-form-actions">
            {isEditing ? (
              <>
                <button key="cancel" type="button" disabled={isSaving} onClick={() => { setEditError(''); setIsEditing(false) }}>취소</button>
                <button key="save" className="todo-add" type="submit" disabled={isSaving}>{isSaving ? '저장 중…' : '저장'}</button>
              </>
            ) : (
              <>
                <button key="close" type="button" onClick={closeDetails}>닫기</button>
                {onEdit && <button key="edit" ref={editButton} className="todo-add" type="button" disabled={!selectedTodo} onClick={() => setIsEditing(true)}>수정</button>}
                <button ref={deleteButton} type="button" disabled={!selectedTodo} onClick={() => setIsConfirming(true)}>삭제</button>
              </>
            )}
          </div>
          <button className="todo-dialog-close" type="button" aria-label="닫기" onClick={closeDetails}>×</button>
        </form>
      )}
    </dialog>
  )
}
