import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabase = url && key ? createClient(url, key, {
  auth: { detectSessionInUrl: false },
}) : null

export function createSignupClient() {
  return url && key ? createClient(url, key, {
    auth: { storageKey: 'my-day-signup', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) : null
}

export function createVerificationClient() {
  return url && key ? createClient(url, key, {
    auth: { storageKey: 'my-day-profile-verification', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) : null
}

export async function isPhoneVerificationEnabled() {
  if (!url || !key) return false
  const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Auth settings unavailable')
  const settings = await response.json()
  return settings.external?.phone === true && settings.phone_autoconfirm === false
}

export function createRecoveryClient() {
  if (!url || !key) return null
  const sessionStorage = new Map<string, string>()
  const verifierSuffix = '-code-verifier'
  return createClient(url, key, {
    auth: {
      flowType: 'pkce',
      storageKey: 'my-day-recovery',
      detectSessionInUrl: false,
      autoRefreshToken: false,
      storage: {
        getItem: (name) => name.endsWith(verifierSuffix) ? localStorage.getItem(name) : sessionStorage.get(name) ?? null,
        setItem: (name, value) => {
          if (name.endsWith(verifierSuffix)) localStorage.setItem(name, value)
          else sessionStorage.set(name, value)
        },
        removeItem: (name) => {
          if (name.endsWith(verifierSuffix)) localStorage.removeItem(name)
          else sessionStorage.delete(name)
        },
      },
    },
  })
}
