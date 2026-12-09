import { useEffect, useState } from 'react'
import { lookupAdministrativeRegion } from './kakaoAdministrativeRegion.ts'
import { supabase } from './supabase'
import type { Coordinates } from './weather'

type Context = 'home' | 'diary'
type Lookup = { name?: string; error?: string }

const pending = new Map<string, Promise<Lookup>>()
const messages: Record<string, string> = {
  KAKAO_KEY_NOT_CONFIGURED: '지역명 조회용 카카오 키가 설정되지 않았습니다.',
  KAKAO_AUTH_FAILED: '카카오 인증에 실패했습니다.',
  KAKAO_MAP_UNAVAILABLE: '카카오맵 API 활성화 또는 사용 권한을 확인해 주세요.',
  REGION_QUOTA_EXCEEDED: '지역명 조회 한도에 도달했습니다. 나중에 다시 시도해 주세요.',
  AUTH_REQUIRED: '다시 로그인한 후 지역명을 조회해 주세요.',
  ORIGIN_DENIED: '이 주소에서는 지역명을 조회할 수 없습니다.',
  SERVICE_UNAVAILABLE: '지역명 조회 서비스에 연결할 수 없습니다.',
  NETWORK: '지역명 조회 중 네트워크 연결에 실패했습니다.',
}

export function resolveRegionName(coordinates: Coordinates, context: Context = 'diary', guest = false) {
  const key = JSON.stringify([context, guest, coordinates.latitude, coordinates.longitude])
  const existing = pending.get(key)
  if (existing) return existing

  const request = (async (): Promise<Lookup> => {
    if (!supabase) return { error: 'SERVICE_UNAVAILABLE' }
    const { data, error } = await supabase.functions.invoke<{ region: { name: string } | null }>('region-name', {
      body: { ...coordinates, context },
      headers: guest ? { 'x-region-guest': '1' } : undefined,
      signal: AbortSignal.timeout(12_000),
    })
    if (error) {
      const response = error.context
      if (!(response instanceof Response)) return { error: 'NETWORK' }
      if (response.status === 404) return { error: 'SERVICE_UNAVAILABLE' }
      const problem = await response.json().catch(() => null)
      return { error: problem?.error ?? 'REGION_LOOKUP_FAILED' }
    }
    const name = data?.region?.name?.trim()
    return name ? { name } : { error: 'REGION_LOOKUP_FAILED' }
  })().catch((): Lookup => ({ error: 'NETWORK' })).then(async (result): Promise<Lookup> => {
    const sdkKey = import.meta.env?.VITE_KAKAO_MAP_API_KEY?.trim()
    if (!sdkKey || (result.error !== 'NETWORK' && result.error !== 'SERVICE_UNAVAILABLE')) return result

    try {
      const name = await lookupAdministrativeRegion(coordinates, sdkKey)
      return { name }
    } catch {
      return { error: 'REGION_LOOKUP_FAILED' }
    }
  }).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}

export function useRegionName(coordinates?: Coordinates | null, context: Context = 'diary', guest = false) {
  const latitude = coordinates?.latitude
  const longitude = coordinates?.longitude
  const key = JSON.stringify([context, guest, latitude, longitude])
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; lookup: Lookup }>()
  const lookup = coordinates && result?.key === key && result.attempt === attempt ? result.lookup : undefined

  useEffect(() => {
    if (latitude === undefined || longitude === undefined) return
    let active = true
    void resolveRegionName({ latitude, longitude }, context, guest).then((lookup) => {
      if (active) setResult({ key, attempt, lookup })
    })
    return () => { active = false }
  }, [latitude, longitude, key, attempt, context, guest])

  const error = lookup?.error
  const label = lookup?.name ?? (error ? messages[error] ?? '지역명을 확인할 수 없습니다.' : '지역명 확인 중')
  const canRetry = Boolean(error && ['NETWORK', 'REGION_LOOKUP_FAILED', 'SERVICE_UNAVAILABLE'].includes(error))
  return { name: lookup?.name, label, canRetry, retry: () => setAttempt((value) => value + 1) }
}
