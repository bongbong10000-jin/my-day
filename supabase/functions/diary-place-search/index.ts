const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

type KakaoPlace = {
  id: string
  place_name: string
  road_address_name: string
  address_name: string
  x: string
  y: string
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  const respond = (body: object, status = 200) => Response.json(body, { status, headers: cors })
  if (request.method !== 'POST') return respond({}, 405)
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return respond({}, 401)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const kakaoKey = Deno.env.get('KAKAO_REST_API_KEY')
  if (!url || !anonKey || !kakaoKey) return respond({}, 503)

  try {
    const user = await fetch(new URL('/auth/v1/user', url), {
      headers: { Authorization: authorization, apikey: anonKey },
      signal: AbortSignal.timeout(5000),
    })
    if (!user.ok) return respond({}, user.status >= 500 ? 503 : 401)
    const body = await request.json().catch(() => null)
    const query = typeof body?.query === 'string' ? body.query.trim() : ''
    if (!query || query.length > 200) return respond({}, 400)

    const endpoint = new URL('https://dapi.kakao.com/v2/local/search/keyword.json')
    endpoint.search = new URLSearchParams({ query, size: '5' }).toString()
    const response = await fetch(endpoint, {
      headers: { Authorization: `KakaoAK ${kakaoKey}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return respond({}, response.status === 429 ? 429 : 502)
    const { documents } = await response.json() as { documents: KakaoPlace[] }
    const places = documents.map((place) => ({
      id: place.id,
      name: place.place_name,
      address: place.road_address_name || place.address_name,
      latitude: place.y ? Number(place.y) : NaN,
      longitude: place.x ? Number(place.x) : NaN,
    })).filter(({ latitude, longitude }) => Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)
    return respond({ places })
  } catch {
    return respond({}, 503)
  }
})
