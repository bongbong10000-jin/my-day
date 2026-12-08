type Region = {
  region_type: string
  region_1depth_name: string
  region_2depth_name: string
  region_3depth_name: string
}

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin')
  const allowed = Deno.env.get('REGION_ALLOWED_ORIGINS')?.split(',').map((entry) => entry.trim())
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' }
  if (!origin || !allowed?.includes(origin)) {
    return Response.json({ error: 'ORIGIN_DENIED' }, { status: 403, headers })
  }
  const cors = {
    ...headers,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-region-guest',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
  const reply = (body: object, status = 200) => Response.json(body, { status, headers: cors })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return reply({ error: 'INVALID_METHOD' }, 405)

  const body = await request.json().catch(() => null)
  const { latitude, longitude, context } = body ?? {}
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
    || (context !== 'home' && context !== 'diary')) {
    return reply({ error: 'INVALID_COORDINATES' }, 400)
  }

  const key = Deno.env.get('KAKAO_REST_API_KEY')?.trim()
  if (!key) return reply({ error: 'KAKAO_KEY_NOT_CONFIGURED' }, 503)
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceKey) return reply({ error: 'SERVICE_UNAVAILABLE' }, 503)

  const authorization = request.headers.get('Authorization')
  const guest = context === 'home' && request.headers.get('x-region-guest') === '1'
  if (!guest && !authorization?.startsWith('Bearer ')) return reply({ error: 'AUTH_REQUIRED' }, 401)

  async function reserve(userId: string | null, block = false) {
    const response = await fetch(new URL('/rest/v1/rpc/region_lookup_limit', supabaseUrl), {
      method: 'POST',
      headers: { apikey: serviceKey!, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: userId, p_block: block }),
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) throw new Error('Quota storage unavailable')
    return await response.json() === true
  }

  try {
    let userId: string | null = null
    if (!guest) {
      const user = await fetch(new URL('/auth/v1/user', supabaseUrl), {
        headers: { Authorization: authorization!, apikey: anonKey },
        signal: AbortSignal.timeout(3000),
      })
      if (!user.ok) return reply({ error: user.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'AUTH_REQUIRED' }, user.status >= 500 ? 503 : 401)
      const { id, is_anonymous } = await user.json()
      if (typeof id !== 'string' || is_anonymous) return reply({ error: 'AUTH_REQUIRED' }, 401)
      userId = id
    }
    if (!await reserve(userId)) return reply({ error: 'REGION_QUOTA_EXCEEDED' }, 429)

    const url = new URL('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json')
    url.search = new URLSearchParams({ x: String(longitude), y: String(latitude), input_coord: 'WGS84' }).toString()
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `KakaoAK ${key}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) {
      const problem = await response.json().catch(() => null)
      if (response.status === 429 || problem?.code === -10) {
        await reserve(userId, true)
        return reply({ error: 'REGION_QUOTA_EXCEEDED' }, 429)
      }
      if (response.status === 401) return reply({ error: 'KAKAO_AUTH_FAILED' }, 502)
      if (response.status === 403) return reply({ error: 'KAKAO_MAP_UNAVAILABLE' }, 502)
      return reply({ error: 'REGION_LOOKUP_FAILED' }, 502)
    }
    const { documents } = await response.json() as { documents: Region[] }
    const region = documents.find((entry) => entry.region_type === 'B' && entry.region_3depth_name?.trim())
    return reply({ region: region ? {
      province: region.region_1depth_name?.trim() ?? '',
      district: region.region_2depth_name?.trim() ?? '',
      name: region.region_3depth_name.trim(),
    } : null })
  } catch {
    return reply({ error: 'SERVICE_UNAVAILABLE' }, 503)
  }
})
