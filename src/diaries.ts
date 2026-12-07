import { useEffect, useState } from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type DiaryFields = {
  title: string
  date: string
  content: string
  mood: string
  weather: string
  place: string
}

export type Diary = DiaryFields & { id: string; createdAt: string }

export class DiarySessionError extends Error {}

const columns = 'id,title,diary_date,content,mood,weather,location,created_at'

function toDiary(row: { id: string; title: string; diary_date: string; content: string; mood: string | null; weather: string | null; location: string | null; created_at: string }): Diary {
  return {
    id: row.id, title: row.title, date: row.diary_date, content: row.content, createdAt: row.created_at,
    mood: row.mood ?? '', weather: row.weather === '구름조금' ? '구름 조금' : row.weather ?? '', place: row.location ?? '',
  }
}

type DiaryResult = { diaries: Diary[]; error: boolean }

export function useDiaries(ownerId: string, { limit, start, end }: { limit?: number; start?: string; end?: string } = {}) {
  const scope = `${ownerId}:${limit ?? ''}:${start ?? ''}:${end ?? ''}`
  const [stored, setStored] = useState<{ scope: string; result: DiaryResult }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      if (!supabase) throw new Error('Supabase is not configured')
      const diaries: Diary[] = []
      const pageSize = limit ?? 500
      for (let offset = 0; !signal.aborted; offset += pageSize) {
        const query = supabase.from('diaries').select(columns).eq('user_id', ownerId)
          .order('diary_date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
          .range(offset, offset + pageSize - 1).abortSignal(signal)
        if (start) query.gte('diary_date', start)
        if (end) query.lt('diary_date', end)
        const { data, error } = await query
        if (error) throw error
        diaries.push(...data.map(toDiary))
        if (limit || data.length < pageSize) break
      }
      if (!signal.aborted) setStored({ scope, result: { diaries, error: false } })
    }
    void load().catch(() => {
      if (!signal.aborted) setStored({ scope, result: { diaries: [], error: true } })
    })
    return () => controller.abort()
  }, [ownerId, limit, start, end, scope])

  return {
    result: stored?.scope === scope ? stored.result : undefined,
    setResult: (result: DiaryResult) => setStored({ scope, result }),
  }
}

export async function writeDiary(ownerId: string, fields: DiaryFields, id?: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const values = {
    title: fields.title, diary_date: fields.date, content: fields.content,
    mood: fields.mood || null, weather: fields.weather || null, location: fields.place || null,
  }
  const table = supabase.from('diaries')
  const query = id ? table.update(values).eq('user_id', ownerId).eq('id', id)
    : table.insert({ ...values, user_id: await getDiaryAuthorId(supabase, ownerId) })
  const { data, error } = await query.select(columns).single()
  if (error) throw error
  return toDiary(data)
}

async function getDiaryAuthorId(client: NonNullable<typeof supabase>, ownerId: string) {
  const { data, error } = await client.auth.getUser()
  if (isAuthSessionMissingError(error) || error?.status === 401 || error?.status === 403) throw new DiarySessionError()
  if (error) throw error
  if (data.user?.id !== ownerId) throw new DiarySessionError()
  return data.user.id
}

export async function deleteDiaryById(ownerId: string, id: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { error } = await supabase.from('diaries').delete().eq('user_id', ownerId).eq('id', id).select('id').single()
  if (error) throw error
}
