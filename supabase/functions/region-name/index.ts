const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

type Region = { region_type?: string; region_3depth_name?: string }

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  const respond = (body: object, status = 200) => Response.json(body, { status, headers: cors })
  if (request.method !== 'POST') return respond({}, 405)

  const body = await request.json().catch(() => null)
  const { latitude, longitude } = body ?? {}
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    return respond({}, 400)
  }

  const key = Deno.env.get('KAKAO_REST_API_KEY')
  if (!key) return respond({ error: 'KAKAO_KEY_NOT_CONFIGURED' }, 503)

  try {
    const url = new URL('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json')
    url.search = new URLSearchParams({ x: String(longitude), y: String(latitude), input_coord: 'WGS84' }).toString()
    const response = await fetch(url, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return respond({}, response.status === 429 ? 429 : 502)
    const { documents } = await response.json() as { documents: Region[] }
    const region = documents.find(({ region_type, region_3depth_name }) =>
      region_type === 'B' && typeof region_3depth_name === 'string' && region_3depth_name.trim(),
    )
    return respond({ name: region?.region_3depth_name?.trim() ?? null })
  } catch {
    return respond({}, 503)
  }
})
