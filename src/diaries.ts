import { useEffect, useState } from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Coordinates, HistoricalDiaryWeather } from './weather'

export type DiaryFields = {
  title: string
  date: string
  content: string
  mood: string
  weather: string
  place: string
  kakaoPlaceId?: string
}

export type DiaryHistory = HistoricalDiaryWeather & {
  coordinates: Coordinates
  fetchedAt: string
  date: string
  place: string
}

export type Diary = DiaryFields & { id: string; createdAt: string; history?: DiaryHistory; historyStorage: boolean }

export class DiarySessionError extends Error {}

const columns = 'id,title,diary_date,content,mood,weather,location,created_at'
const historyColumns = 'historical_weather_code,historical_temperature_max,historical_temperature_min,historical_latitude,historical_longitude,historical_weather_fetched_at,historical_weather_source'
const fullColumns = `${columns},${historyColumns}` as const
const historicalFields = historyColumns.split(',')
const diaryChangeKey = 'my-day:diary-change'

function announceDiaryChange() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(diaryChangeKey, crypto.randomUUID())
  } catch {
    // Navigation still reloads the diaries when storage is unavailable.
  }
}

function historyValues(history?: DiaryHistory) {
  return {
    historical_weather_code: history?.reading.code ?? null,
    historical_temperature_max: history?.reading.high ?? null,
    historical_temperature_min: history?.reading.low ?? null,
    historical_latitude: history?.coordinates.latitude ?? null,
    historical_longitude: history?.coordinates.longitude ?? null,
    historical_weather_fetched_at: history?.fetchedAt ?? null,
    historical_weather_source: history?.source ?? null,
  }
}

type DiaryRow = {
  id: string; title: string; diary_date: string; content: string
  mood: string | null; weather: string | null; location: string | null; created_at: string
} & Partial<ReturnType<typeof historyValues>>

function toDiary(row: DiaryRow): Diary {
  const { historical_weather_code: code, historical_temperature_max: high, historical_temperature_min: low,
    historical_latitude: latitude, historical_longitude: longitude,
    historical_weather_fetched_at: fetchedAt, historical_weather_source: source } = row
  const historyStorage = historicalFields.every((field) => Object.hasOwn(row, field))
  const history: DiaryHistory | undefined = code != null && Number.isInteger(code)
    && high != null && Number.isFinite(high) && low != null && Number.isFinite(low) && high >= low
    && latitude != null && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && longitude != null && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    && fetchedAt && (source === 'open-meteo-archive' || source === 'open-meteo-forecast') && row.location
    ? { reading: { kind: 'historical', code, high, low }, coordinates: { latitude, longitude },
      fetchedAt, source, date: row.diary_date, place: row.location }
    : undefined
  return {
    id: row.id, title: row.title, date: row.diary_date, content: row.content, createdAt: row.created_at,
    mood: row.mood ?? '', weather: row.weather === '구름조금' ? '구름 조금' : row.weather ?? '', place: row.location ?? '',
    history, historyStorage,
  }
}

type DiaryResult = { diaries: Diary[]; error: boolean }
type DiaryQuery = { limit?: number; start?: string; end?: string; withHistory?: boolean }

export async function loadDiaries(ownerId: string, { limit, start, end, withHistory }: DiaryQuery, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured')
  const diaries: Diary[] = []
  const pageSize = limit ?? 500
  for (let offset = 0; !signal.aborted; offset += pageSize) {
    // Wildcard selection includes optional columns when the database has them.
    const query = supabase.from('diaries').select(withHistory ? '*' : columns).eq('user_id', ownerId)
      .order('diary_date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize - 1).abortSignal(signal)
    if (start) query.gte('diary_date', start)
    if (end) query.lt('diary_date', end)
    const { data, error } = await query.overrideTypes<DiaryRow[], { merge: false }>()
    if (error) throw error
    diaries.push(...data.map(toDiary))
    if (limit || data.length < pageSize) break
  }
  return diaries
}

export function useDiaries(ownerId: string, { limit, start, end, withHistory = false }: DiaryQuery = {}) {
  const scope = `${ownerId}:${limit ?? ''}:${start ?? ''}:${end ?? ''}:${withHistory}`
  const [stored, setStored] = useState<{ scope: string; result: DiaryResult }>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === diaryChangeKey) setRevision((value) => value + 1)
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setRevision((value) => value + 1)
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void loadDiaries(ownerId, { limit, start, end, withHistory }, signal).then((diaries) => {
      if (!signal.aborted) setStored({ scope, result: { diaries, error: false } })
    }).catch((error: unknown) => {
      if (signal.aborted) return
      console.error('일기 목록 조회 실패', error)
      setStored({ scope, result: { diaries: [], error: true } })
    })
    return () => controller.abort()
  }, [ownerId, limit, start, end, scope, withHistory, revision])

  return {
    result: stored?.scope === scope ? stored.result : undefined,
    setResult: (result: DiaryResult) => setStored({ scope, result }),
    replaceDiary: (diary: Diary) => setStored((current) => current?.scope === scope
      ? { scope, result: { ...current.result, diaries: current.result.diaries.map((entry) => entry.id === diary.id ? diary : entry) } }
      : current),
  }
}

export async function writeDiary(ownerId: string, fields: DiaryFields, id?: string, history?: {
  snapshot?: DiaryHistory
  previous?: Pick<Diary, 'date' | 'place' | 'historyStorage'>
}) {
  const client = supabase
  if (!client) throw new Error('Supabase is not configured')
  const snapshot = history?.snapshot?.date === fields.date && history.snapshot.place === fields.place
    ? history.snapshot : undefined
  const changed = history?.previous && (history.previous.date !== fields.date || history.previous.place !== fields.place)
  const values = {
    title: fields.title, diary_date: fields.date, content: fields.content,
    mood: fields.mood || null, weather: fields.weather || null, location: fields.place || null,
  }
  const authorId = id ? ownerId : await getDiaryAuthorId(client, ownerId)
  const writeHistory = Boolean((snapshot || changed) && history?.previous?.historyStorage !== false)
  const write = (includeHistory: boolean) => {
    const table = client.from('diaries')
    const payload = includeHistory ? { ...values, ...historyValues(snapshot) } : values
    let query = id ? table.update(payload).eq('user_id', ownerId).eq('id', id)
      : table.insert({
        ...payload, user_id: authorId,
        ...(fields.kakaoPlaceId ? { kakao_place_id: fields.kakaoPlaceId } : {}),
      })
    if (id && history?.previous) {
      query = query.eq('diary_date', history.previous.date)
      query = history.previous.place ? query.eq('location', history.previous.place) : query.is('location', null)
    }
    return query.select(history ? '*' : columns).single().overrideTypes<DiaryRow, { merge: false }>()
  }
  let response = await write(writeHistory)
  const { error } = response
  if (writeHistory && error && ['PGRST204', '42703'].includes(error.code)
    && historicalFields.some((field) => error.message.includes(field))) {
    // PostgREST rejected the first write before it could mutate the diary.
    response = await write(false)
  }
  if (response.error) throw response.error
  announceDiaryChange()
  return toDiary(response.data)
}

export async function saveDiaryHistory(ownerId: string, id: string, history: DiaryHistory, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.from('diaries').update(historyValues(history))
    .eq('user_id', ownerId).eq('id', id).eq('diary_date', history.date).eq('location', history.place)
    .abortSignal(signal).select(fullColumns).single()
  if (error) throw error
  announceDiaryChange()
  return toDiary(data)
}

export type DiaryPlace = Coordinates & { id: string; name: string; address: string }

export async function searchDiaryPlaces(query: string, signal: AbortSignal) {
  if (!supabase) throw new Error('장소 검색 서비스를 사용할 수 없습니다.')
  const { data, error } = await supabase.functions.invoke<{ places: DiaryPlace[] }>('diary-place-search', {
    body: { query }, signal,
  })
  if (error || !Array.isArray(data?.places)) throw new Error('장소를 검색하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  return data.places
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
  announceDiaryChange()
}
