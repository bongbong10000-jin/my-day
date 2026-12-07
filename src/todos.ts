import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Todo = { id: string; title: string; date: string; details?: string; completed: boolean }

export function formatDate(date: string) {
  const [month, day] = date.split('-').slice(-2)
  return `${Number(month)}월 ${Number(day)}일`
}

export function readTodoFields(form: HTMLFormElement, fallbackDate = '') {
  const data = new FormData(form)
  const title = String(data.get('title') ?? '').trim()
  const date = String(data.get('date') || fallbackDate)
  const details = String(data.get('details') ?? '').trim()
  return title ? { title, date, details } : null
}

type TodoRow = {
  id: string
  title: string
  due_date: string | null
  is_completed: boolean
  description?: string | null
}

const listColumns = 'id,title,due_date,is_completed'

function toTodo(row: TodoRow): Todo {
  return {
    id: row.id,
    title: row.title,
    date: row.due_date ?? '',
    details: row.description ?? undefined,
    completed: row.is_completed,
  }
}

export async function fetchTodos(ownerId: string, signal: AbortSignal, start?: string, end?: string) {
  if (!supabase) throw new Error('Supabase is not configured')

  const todos: Todo[] = []
  const batchSize = 500
  let cursor: { id: string; created_at: string | null } | undefined
  while (!signal.aborted) {
    const query = supabase.from('todos')
      .select(`${listColumns},created_at`)
      .eq('user_id', ownerId)
      .order('created_at', { ascending: true, nullsFirst: true })
      .order('id')
      .limit(batchSize)
    if (start) query.gte('due_date', start)
    if (end) query.lt('due_date', end)
    if (cursor) {
      const { id, created_at } = cursor
      if (created_at === null) {
        query.or(`created_at.not.is.null,and(created_at.is.null,id.gt.${id})`)
      } else {
        query.or(`created_at.gt."${created_at}",and(created_at.eq."${created_at}",id.gt.${id})`)
      }
    }
    const { data, error } = await query.abortSignal(signal)
    if (error) throw error
    if (data.length === 0) break
    todos.push(...data.map(toTodo))
    cursor = data[data.length - 1]
  }
  return todos
}

export async function fetchTodo(ownerId: string, id: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured')

  const { data, error } = await supabase.from('todos')
    .select(`${listColumns},description`)
    .eq('user_id', ownerId)
    .eq('id', id)
    .abortSignal(signal)
    .maybeSingle()
  if (error) throw error
  return data ? toTodo(data) : null
}

export async function deleteTodo(ownerId: string, id: string) {
  if (!supabase) throw new Error('Supabase is not configured')

  const { data, error } = await supabase.from('todos')
    .delete()
    .eq('user_id', ownerId)
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('The todo was not deleted')
}

export async function updateTodo(ownerId: string, id: string, values: Partial<{
  title: string
  due_date: string | null
  description: string | null
  is_completed: boolean
  completed_at: string | null
}>) {
  if (!supabase) throw new Error('Supabase is not configured')

  const { data, error } = await supabase.from('todos').update(values)
    .eq('user_id', ownerId).eq('id', id).select(`${listColumns},description`).single()
  if (error) throw error
  return toTodo(data)
}

const changeKey = 'my-day.todo-change'

export function clearTodoChangeMarker() {
  try { localStorage.removeItem(changeKey) } catch { /* Storage may be unavailable. */ }
}

export function notifyTodoChanged() {
  window.dispatchEvent(new Event(changeKey))
  try {
    localStorage.setItem(changeKey, String(Date.now()))
    clearTodoChangeMarker()
  } catch {
    // Screen navigation still loads current data if browser storage is unavailable.
  }
}

export function useTodoRefresh() {
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const refresh = () => setRevision((current) => current + 1)
    const onStorage = (event: StorageEvent) => {
      if (event.key === changeKey && event.newValue !== null) refresh()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh()
    }
    window.addEventListener(changeKey, refresh)
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener(changeKey, refresh)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  return revision
}

export function useTodos(ownerId: string, start?: string, end?: string) {
  const revision = useTodoRefresh()
  const [result, setResult] = useState<{
    ownerId: string
    start?: string
    end?: string
    revision: number
    todos: Todo[]
    error: boolean
  }>()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetchTodos(ownerId, signal, start, end).then((todos) => {
      if (!signal.aborted) setResult({ ownerId, start, end, revision, todos, error: false })
    }).catch(() => {
      if (!signal.aborted) setResult({ ownerId, start, end, revision, todos: [], error: true })
    })
    return () => controller.abort()
  }, [ownerId, start, end, revision])

  if (result && result.ownerId === ownerId && result.start === start && result.end === end && result.revision === revision) {
    return { todos: result.todos, isLoading: false, error: result.error }
  }
  return { todos: [], isLoading: true, error: false }
}
