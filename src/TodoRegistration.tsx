import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { TodoFields } from './TodoDetailDialog'
import CurrentAdministrativeRegion from './CurrentAdministrativeRegion'
import { supabase } from './supabase'
import { notifyTodoChanged, readTodoFields } from './todos'

type Props = {
  ownerId: string
  defaultDate?: string
  onOpen: () => void
  onRegistered: (id: string, date: string) => void
}

export default function TodoRegistration({ ownerId, defaultDate, onOpen, onRegistered }: Props) {
  const addDialog = useRef<HTMLDialogElement>(null)
  const addForm = useRef<HTMLFormElement>(null)
  const saveInFlight = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [addError, setAddError] = useState('')
  const [locationSession, setLocationSession] = useState(0)
  const titleInput = useRef<HTMLInputElement>(null)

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
        user_id: ownerId,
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

    onRegistered(registeredId, fields.date)
    notifyTodoChanged()
    form.reset()
    closeAddForm()
  }

  return (
    <>
      <button
        className="todo-add"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setAddError('')
          setLocationSession((session) => session + 1)
          onOpen()
          addForm.current?.reset()
          addDialog.current?.showModal()
          titleInput.current?.focus()
        }}
      >
        + 할 일 등록
      </button>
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
          <TodoFields titleInput={titleInput} saving={isSaving} defaultDate={defaultDate} />
          <CurrentAdministrativeRegion key={locationSession} />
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
    </>
  )
}
