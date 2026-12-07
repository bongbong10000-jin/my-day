const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  const respond = (available: boolean, status = 200) => Response.json({ available }, {
    status,
    headers: { ...cors, 'Cache-Control': 'no-store' },
  })
  if (request.method !== 'POST') return respond(false, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_ANON_KEY')
  if (!url || !key) return respond(false, 503)

  try {
    const { method, destination, check } = await request.json()
    if (method !== 'email' && method !== 'phone') return respond(false, 400)
    if (check !== true) {
      if (typeof destination !== 'string' || destination.length > 254) return respond(false, 400)
      const valid = method === 'phone' ? /^\+[1-9]\d{7,14}$/.test(destination) : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destination)
      if (!valid) return respond(false, 400)
    }

    const headers = { apikey: key, 'Content-Type': 'application/json' }
    const settings = await fetch(new URL('/auth/v1/settings', url), { headers, signal: AbortSignal.timeout(5000) })
    if (!settings.ok) {
      console.error('Auth settings request failed', { status: settings.status })
      return respond(false, 503)
    }
    const { external, phone_autoconfirm } = await settings.json()
    if (external?.[method] !== true) return respond(false)
    if (method === 'phone' && phone_autoconfirm !== false) return respond(false)
    if (check === true) return respond(true)

    // Auth enforces its resend limits. Public responses cannot reveal whether a
    // delivery was attempted for a destination, including through a cooldown.
    EdgeRuntime.waitUntil(fetch(new URL('/auth/v1/otp', url), {
      method: 'POST',
      headers,
      body: JSON.stringify({ [method]: destination, create_user: false }),
      signal: AbortSignal.timeout(10000),
    }).then(async (response) => {
      if (response.ok) {
        await response.body?.cancel()
        return
      }
      const { error_code, code } = await response.json().catch(() => ({}))
      const authCode = error_code ?? code
      console.error('Auth OTP request rejected', {
        method,
        status: response.status,
        code: typeof authCode === 'string' && /^[a-z_]{1,80}$/.test(authCode) ? authCode : undefined,
        requestId: response.headers.get('sb-request-id'),
      })
    }).catch(() => console.error('Auth OTP request failed to reach Auth', { method })))
    return respond(true)
  } catch {
    console.error('Account recovery request could not reach or process Auth')
    return respond(false, 503)
  }
})
