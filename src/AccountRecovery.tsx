import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import Brand from './Brand'
import { loginHref, resetPasswordHref } from './accountRoutes'
import { createRecoveryClient } from './supabase'
import './App.css'
import './Login.css'

const resendDelay = 60_000
const proofLifetime = 10 * 60_000
const invalidCode = '인증번호가 올바르지 않거나 만료되었습니다.'
const unavailable = '인증 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.'
const smsUnavailable = '휴대폰 인증을 사용할 수 없습니다. 이메일 인증을 이용해 주세요.'

type Method = 'email' | 'phone'
type Challenge = { method: Method; email: string; phone: string; sentAt: number; attempts: number }
type Proof = { user: User; expiresAt: number }
const recoveryClient = createRecoveryClient()

function normalizePhone(value: string) {
  const digits = value.trim().replace(/[()\s-]/g, '')
  if (/^010\d{8}$/.test(digits)) return '+82' + digits.slice(1)
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : ''
}

export default function AccountRecovery({ reset }: { reset: boolean }) {
  const client = recoveryClient
  const [method, setMethod] = useState<Method>('email')
  const [challenge, setChallenge] = useState<Challenge>()
  const [proof, setProof] = useState<Proof>()
  const [linkChallenge, setLinkChallenge] = useState<{ phone: string; sentAt: number; attempts: number }>()
  const [pending, setPending] = useState(() => reset && new URLSearchParams(location.search).has('code'))
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(() => {
    const url = new URL(window.location.href)
    return reset && (url.searchParams.has('error') || url.hash) ? '복구 링크가 올바르지 않거나 만료되었습니다.' : ''
  })
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(Date.now)
  const inFlight = useRef(false)
  const exchange = useRef<Promise<Proof | undefined> | undefined>(undefined)
  const title = reset ? '비밀번호 찾기' : '아이디 찾기'
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000))

  useEffect(() => {
    if (!resendAt || Date.now() >= resendAt) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= resendAt) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendAt])

  useEffect(() => {
    if (!reset || !client) return
    const url = new URL(window.location.href)
    const code = url.searchParams.get('code')
    if (!exchange.current && code) {
      const flowId = url.searchParams.get('sb_flow_id') ?? undefined
      exchange.current = client.auth.exchangeCodeForSession(code, { flowId }).then(({ data, error }) => {
        if (!error && 'redirectType' in data && data.redirectType === 'recovery' && data.session && data.user) {
          return { user: data.user, expiresAt: Date.now() + proofLifetime }
        }
      }).catch(() => undefined)
    }
    if (code || url.searchParams.has('error') || url.hash) {
      window.history.replaceState(window.history.state, '', resetPasswordHref)
    }
    if (!exchange.current) return
    let active = true
    inFlight.current = true
    void exchange.current.then((verified) => {
      if (!active) return
      if (verified) setProof(verified)
      else setError('복구 링크를 요청한 브라우저에서 유효한 링크를 열어 주세요.')
      inFlight.current = false
      setPending(false)
    })
    return () => { active = false }
  }, [client, reset])

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    setNotice('')
    try { await action() }
    catch { setError(unavailable) }
    finally {
      inFlight.current = false
      setPending(false)
    }
  }

  function startCooldown() {
    const timestamp = Date.now()
    setNow(timestamp)
    setResendAt(timestamp + resendDelay)
    return timestamp
  }

  async function send(nextMethod: Method, email: string, phone: string) {
    if (!client || Date.now() < resendAt) return
    await run(async () => {
      if (reset && nextMethod === 'email') {
        const redirectTo = new URL(resetPasswordHref, window.location.href).href
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo })
        if (error) {
          setError(error.status === 429 ? '인증 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' : unavailable)
          return
        }
        startCooldown()
        setNotice('요청을 접수했습니다. 메일을 받으면 이 브라우저에서 복구 링크를 열어 주세요.')
        return
      }
      const { data, error } = await client.functions.invoke('account-recovery', {
        body: { method: nextMethod, destination: nextMethod === 'phone' ? phone : email },
      })
      if (error || !data?.available) {
        if (error instanceof FunctionsHttpError && error.context.status === 404) {
          setError('계정 복구 서비스가 아직 배포되지 않았습니다.')
        } else {
          setError(data?.available === false && nextMethod === 'phone' ? smsUnavailable : unavailable)
        }
        return
      }
      // The public endpoint hides delivery outcomes. Auth enforces the resend window.
      setChallenge({ method: nextMethod, email, phone, sentAt: Date.now(), attempts: 0 })
      setNotice('인증번호를 받을 수 있는 경우 발송됩니다.')
    })
  }

  function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') ?? '').trim().toLowerCase()
    const phone = normalizePhone(String(data.get('phone') ?? ''))
    if (method === 'phone' && !phone) {
      setError('휴대폰 번호를 010 번호 또는 +로 시작하는 국제 형식으로 입력해 주세요.')
      return
    }
    void send(method, email, phone)
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || !challenge) return
    const token = String(new FormData(event.currentTarget).get('code'))
    const { method, phone, email, sentAt, attempts } = challenge
    if (Date.now() - sentAt >= proofLifetime || attempts >= 5) {
      setError('인증번호를 다시 요청해 주세요.')
      return
    }
    void run(async () => {
      setChallenge({ ...challenge, attempts: attempts + 1 })
      const { data, error } = await client.auth.verifyOtp(method === 'phone'
        ? { phone, token, type: 'sms' }
        : { email, token, type: 'email' })
      const user = data.user
      const emailMatches = !!user?.email_confirmed_at && user.email?.toLowerCase() === email
      const phoneMatches = !!user?.phone_confirmed_at &&
        normalizePhone('+' + (user.phone ?? '').replace(/^\+/, '')) === phone
      if (error || !data.session || !user?.email || (method === 'email' ? !emailMatches : !phoneMatches || (reset && !emailMatches))) {
        if (data.session) await client.auth.signOut({ scope: 'local' })
        setError(invalidCode)
        return
      }
      if (method === 'phone') {
        const profile = await client.from('profiles').select('phone').eq('id', user.id).single()
        if (profile.error || normalizePhone(profile.data?.phone ?? '') !== phone) {
          await client.auth.signOut({ scope: 'local' })
          setError(invalidCode)
          return
        }
      }
      setChallenge(undefined)
      setProof({ user, expiresAt: Date.now() + proofLifetime })
    })
  }

  async function verifiedUser() {
    if (!client || !proof || Date.now() >= proof.expiresAt) return
    const { data, error } = await client.auth.getUser()
    if (!error && data.user?.id === proof.user.id) return data.user
  }

  function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client) return
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get('password') ?? '')
    if (Array.from(password).length < 6 || password !== fields.get('confirm')) {
      setError('비밀번호를 6자 이상 입력하고 두 입력값을 일치시켜 주세요.')
      return
    }
    void run(async () => {
      if (!await verifiedUser()) {
        setProof(undefined)
        setError('복구 인증이 만료되었습니다. 다시 인증해 주세요.')
        return
      }
      const { error } = await client.auth.updateUser({ password })
      if (error) {
        setError('비밀번호를 변경하지 못했습니다. 다른 비밀번호로 다시 시도해 주세요.')
        return
      }
      try { await client.auth.signOut({ scope: 'local' }) }
      finally { window.location.replace(loginHref + '&password=changed') }
    })
  }

  function sendLinkCode() {
    if (!client || Date.now() < resendAt) return
    void run(async () => {
      const user = await verifiedUser()
      if (!user?.email_confirmed_at || user.phone_confirmed_at) {
        setError('이메일 인증을 다시 진행해 주세요.')
        return
      }
      const readiness = await client.functions.invoke('account-recovery', { body: { method: 'phone', check: true } })
      if (readiness.error || readiness.data?.available !== true) {
        setError(smsUnavailable)
        return
      }
      const { data, error } = await client.from('profiles').select('phone').eq('id', user.id).single()
      const phone = normalizePhone(data?.phone ?? '')
      if (error || !phone) {
        setError('등록된 휴대폰 번호를 확인할 수 없습니다.')
        return
      }
      const result = await client.auth.updateUser({ phone })
      if (result.error) {
        setError(smsUnavailable)
        return
      }
      setLinkChallenge({ phone, sentAt: startCooldown(), attempts: 0 })
      setNotice('등록된 휴대폰 번호로 인증번호를 요청했습니다.')
    })
  }

  function verifyLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || !linkChallenge || !proof) return
    const token = String(new FormData(event.currentTarget).get('code'))
    const { phone, sentAt, attempts } = linkChallenge
    if (Date.now() - sentAt >= proofLifetime || attempts >= 5) {
      setError('인증번호를 다시 요청해 주세요.')
      return
    }
    void run(async () => {
      const currentUser = await verifiedUser()
      if (!currentUser) {
        setError('이메일 인증을 다시 진행해 주세요.')
        return
      }
      setLinkChallenge({ ...linkChallenge, attempts: attempts + 1 })
      const { data, error } = await client.auth.verifyOtp({ phone, token, type: 'phone_change' })
      const user = data.user
      if (error || !user?.phone_confirmed_at || user.id !== currentUser.id ||
        normalizePhone('+' + (user.phone ?? '').replace(/^\+/, '')) !== phone) {
        setError(invalidCode)
        return
      }
      setProof({ user, expiresAt: proof.expiresAt })
      setLinkChallenge(undefined)
      setNotice('휴대폰 번호가 복구용으로 연결되었습니다.')
    })
  }

  return (
    <main className="login-page">
      <section className="login-card account-card" aria-labelledby="recovery-title">
        <Brand />
        <h1 id="recovery-title">{title}</h1>
        {!client && <p className="account-error" role="alert">{unavailable}</p>}
        {notice && <p className="account-notice" role="status">{notice}</p>}
        {error && <p className="account-error" role="alert">{error}</p>}
        {proof && reset ? (
          <form className="login-form" onSubmit={updatePassword}>
            <label className="account-field">새 비밀번호 (6자 이상)
              <input name="password" type="password" minLength={6} required autoComplete="new-password" />
            </label>
            <label className="account-field">새 비밀번호 확인
              <input name="confirm" type="password" minLength={6} required autoComplete="new-password" />
            </label>
            <button className="login-submit" disabled={pending}>비밀번호 변경</button>
          </form>
        ) : proof ? (
          <div className="login-form">
            <p className="account-notice">확인된 이메일 <strong>{proof.user.email}</strong></p>
            {linkChallenge ? (
              <form className="login-form" onSubmit={verifyLink}>
                <CodeField />
                <button className="login-submit" disabled={pending || linkChallenge.attempts >= 5}>휴대폰 연결 확인</button>
                <button type="button" className="login-submit" onClick={sendLinkCode}
                  disabled={pending || remaining > 0}>다시 발송{remaining > 0 && ` (${remaining}초)`}</button>
              </form>
            ) : !proof.user.phone_confirmed_at && (
              <>
                <p className="account-hint">본인만 사용할 수 있는 휴대폰을 복구용으로 연결할 수 있습니다.</p>
                <button type="button" className="login-submit" onClick={sendLinkCode}
                  disabled={pending || remaining > 0}>등록된 휴대폰에 인증번호 요청{remaining > 0 && ` (${remaining}초)`}</button>
              </>
            )}
          </div>
        ) : challenge ? (
          <form className="login-form" onSubmit={verify}>
            <CodeField />
            <button className="login-submit" disabled={pending || challenge.attempts >= 5}>인증번호 확인</button>
            <button type="button" className="login-submit" disabled={pending || remaining > 0}
              onClick={() => void send(challenge.method, challenge.email, challenge.phone)}>
              다시 발송{remaining > 0 && ` (${remaining}초)`}
            </button>
            <button type="button" className="login-submit" disabled={pending} onClick={() => {
              setChallenge(undefined)
              setError('')
              setNotice('')
            }}>인증 방법 다시 선택</button>
          </form>
        ) : (
          <form className="login-form" onSubmit={request}>
            <div className="login-links" role="group" aria-label="인증 방법">
              <button type="button" aria-pressed={method === 'email'} disabled={pending} onClick={() => setMethod('email')}>이메일 인증</button>
              <button type="button" aria-pressed={method === 'phone'} disabled={pending} onClick={() => setMethod('phone')}>휴대폰 번호 인증</button>
            </div>
            {(reset || method === 'email') && <label className="account-field">가입한 이메일
              <input name="email" type="email" autoComplete="email" required />
            </label>}
            {method === 'phone' && <label className="account-field">복구용으로 연결된 휴대폰 번호
              <input name="phone" type="tel" autoComplete="tel" required />
            </label>}
            <button className="login-submit" disabled={!client || pending || remaining > 0}>
              {reset && method === 'email' ? '복구 링크 요청' : '인증번호 요청'}{remaining > 0 && ` (${remaining}초)`}
            </button>
          </form>
        )}
        <div className="login-links"><a href={loginHref}>로그인 화면으로 돌아가기</a></div>
      </section>
    </main>
  )
}

function CodeField() {
  return <label className="account-field">인증번호
    <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required />
  </label>
}
