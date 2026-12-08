import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Coordinates } from './weather'

type CacheEntry = { name: string | null; expiresAt: number }

const names = new Map<string, CacheEntry>()
const pending = new Map<string, Promise<string | null>>()
const cacheSize = 500
const nameLifetime = 24 * 60 * 60_000
const failureLifetime = 60_000

export function regionKey({ latitude, longitude }: Coordinates) {
  return `${latitude}:${longitude}`
}

export function cachedRegionName(key: string) {
  const entry = names.get(key)
  return entry && entry.expiresAt > Date.now() ? entry.name : undefined
}

async function requestRegionName(coordinates: Coordinates) {
  if (!supabase) return null
  const { data, error } = await supabase.functions.invoke<{ name: string | null }>('region-name', {
    body: coordinates,
    signal: AbortSignal.timeout(10_000),
  })
  return !error && typeof data?.name === 'string' ? data.name.trim() || null : null
}

export function resolveRegionName(coordinates: Coordinates, retry = false): Promise<string | null> {
  const key = regionKey(coordinates)
  const existing = pending.get(key)
  if (existing) return existing

  const name = cachedRegionName(key)
  if (name !== undefined && (name !== null || !retry)) return Promise.resolve(name)

  const request = requestRegionName(coordinates).catch(() => null).then((result) => {
    pending.delete(key)
    names.delete(key)
    names.set(key, { name: result, expiresAt: Date.now() + (result ? nameLifetime : failureLifetime) })
    if (names.size > cacheSize) {
      const oldest = names.keys().next()
      if (!oldest.done) names.delete(oldest.value)
    }
    return result
  })
  pending.set(key, request)
  return request
}

export function useRegionName(coordinates?: Coordinates | null) {
  const latitude = coordinates?.latitude
  const longitude = coordinates?.longitude
  const key = coordinates ? regionKey(coordinates) : ''
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; name: string | null }>()
  const settled = result?.key === key && result.attempt === attempt
  const cached = attempt === 0 && key ? cachedRegionName(key) : undefined
  const name = settled ? result.name : cached

  useEffect(() => {
    if (latitude === undefined || longitude === undefined) return
    let active = true
    void resolveRegionName({ latitude, longitude }, attempt > 0).then((resolved) => {
      if (active) setResult({ key, attempt, name: resolved })
    })
    return () => { active = false }
  }, [latitude, longitude, key, attempt])

  const label = name === undefined ? '지역 확인 중' : name ?? '지역 확인 불가'
  return { name, label, failed: name === null, retry: () => setAttempt((value) => value + 1) }
}
