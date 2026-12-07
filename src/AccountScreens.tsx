import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AuthError } from '@supabase/supabase-js'
import Brand from './Brand'
import { findIdHref, homeHref, logoutWarning, resetPasswordHref } from './accountRoutes'
import './App.css'
import './Login.css'

const homeIcon = (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="m2 11 10-9 10 9M4 9v13h16V9M10 22v-7h4v7" />
  </svg>
)

const signupMessages = {
  complete: '회원가입이 완료되었습니다.',
  confirm: '받은편지함에서 회원가입 확인 메일을 확인해 주세요.',
} as const

function signupError(error?: AuthError | null) {
  switch (error?.code) {
    case 'user_already_exists':
    case 'email_exists': return '이미 가입된 이메일입니다.'
    case 'email_address_invalid':
    case 'validation_failed': return '이메일 주소와 입력값을 확인해 주세요.'
    case 'weak_password': return '비밀번호가 서비스의 보안 조건을 충족하지 않습니다.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
    default: return '회원가입을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  }
}

export default function AccountScreens({ signup, loginHref, signupHref }: { signup: boolean; loginHref: string; signupHref: string }) {
  const title = signup ? '회원가입' : '로그인'
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState<keyof typeof signupMessages>()
  const inFlight = useRef(false)
  const params = new URLSearchParams(window.location.search)
  const loginStatus = params.get('signup')

  useEffect(() => {
    if (!success) return
    const destination = new URL(loginHref, window.location.href)
    destination.searchParams.set('signup', success)
    const timer = window.setTimeout(() => window.location.replace(destination), 1500)
    return () => window.clearTimeout(timer)
  }, [loginHref, success])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return

    const form = event.currentTarget
    const fields = new FormData(form)
    const email = String(fields.get('email') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    if (!email || !password) {
      setError('이메일과 비밀번호를 입력해 주세요.')
      return
    }
    if ((form.elements.namedItem('email') as HTMLInputElement).validity.typeMismatch) {
      setError('올바른 이메일 주소를 입력해 주세요.')
      return
    }

    inFlight.current = true
    setPending(true)
    setError('')
    try {
      const { supabase } = await import('./supabase')
      if (!supabase) {
        setError('로그인 서비스를 사용할 수 없습니다.')
        return
      }
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password })
      if (authError || !data.session) {
        setError(authError?.code === 'invalid_credentials' ? '이메일 또는 비밀번호를 확인해 주세요.'
          : authError?.code === 'email_not_confirmed' ? '이메일 확인을 완료한 뒤 로그인해 주세요.'
          : '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.')
        return
      }
      form.reset()
      window.location.replace(homeHref)
    } catch {
      setError('로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current || success) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const email = String(fields.get('email') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    const phone = String(fields.get('phone') ?? '').trim()
    const nickname = String(fields.get('nickname') ?? '').trim()

    if (!email || !password || !phone || !nickname) {
      setError('이메일, 비밀번호, 전화번호, 닉네임을 모두 입력해 주세요.')
      return
    }
    const emailInput = form.elements.namedItem('email') as HTMLInputElement
    if (emailInput.validity.typeMismatch) {
      setError('올바른 이메일 주소를 입력해 주세요.')
      return
    }
    if (Array.from(password).length < 6) {
      setError('비밀번호를 6자 이상 입력해 주세요.')
      return
    }
    if (!/^\+?[\d()\s-]+$/.test(phone) || !/^\d{1,15}$/.test(phone.replace(/\D/g, ''))) {
      setError('올바른 전화번호를 입력해 주세요.')
      return
    }

    inFlight.current = true
    setPending(true)
    setError('')
    let client: ReturnType<typeof import('./supabase').createSignupClient> = null
    try {
      const { createSignupClient } = await import('./supabase')
      client = createSignupClient()
      const readiness = await client?.rpc('signup_profiles_ready')
      if (!client || readiness?.error || readiness?.data !== true) {
        setError('회원가입 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.')
        return
      }

      const { data, error: authError } = await client.auth.signUp({
        email,
        password,
        options: { data: { display_name: nickname, signup_phone: phone } },
      })
      if (authError || !data.user) {
        setError(signupError(authError))
        return
      }

      form.reset()
      setSuccess(data.session ? 'complete' : 'confirm')
    } catch {
      setError(signupError())
    } finally {
      if (client) void client.auth.dispose()
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card account-card" aria-labelledby="account-title">
        <Brand />
        <h1 id="account-title">{title}</h1>
        {!signup && (loginStatus === 'complete' || loginStatus === 'confirm') && (
          <p className="account-notice" role="status">{signupMessages[loginStatus]}</p>
        )}
        {!signup && params.get('logout') === 'warning' && <p className="account-error" role="alert">{logoutWarning}</p>}
        {!signup && params.get('password') === 'changed' && <p className="account-notice" role="status">비밀번호가 변경되었습니다.</p>}
        <form className="login-form" method="post" noValidate autoComplete="off"
          onSubmit={signup ? register : login}>
          <div className="account-field">
            <label htmlFor="email">이메일{signup && ' (필수)'}</label>
            <input id="email" name="email" type="email" required autoComplete={signup ? 'email' : 'username'} autoCapitalize="none" spellCheck={false}
              placeholder={signup ? 'qaz@daum.net' : undefined} />
          </div>
          <div className="account-field">
            <label htmlFor="password">비밀번호{signup && ' (필수)'}</label>
            <input id="password" name="password" type="password" required minLength={signup ? 6 : undefined}
              autoComplete={signup ? 'new-password' : 'current-password'} aria-describedby={signup ? 'password-hint' : undefined} />
            {signup && <p id="password-hint" className="account-hint">6자 이상</p>}
          </div>
          {signup && (
            <>
              <div className="account-field">
                <label htmlFor="phone">전화번호 (필수)</label>
                <input id="phone" name="phone" type="tel" autoComplete="tel" required placeholder="010-2345-6789" />
              </div>
              <div className="account-field">
                <label htmlFor="nickname">닉네임 (필수)</label>
                <input id="nickname" name="nickname" autoComplete="nickname" required />
              </div>
              {success && <p className="account-notice" role="status">{signupMessages[success]} 로그인 화면으로 이동합니다.</p>}
            </>
          )}
          {error && <p className="account-error" role="alert">{error}</p>}
          <button className="login-submit" type="submit" disabled={pending || !!success}>
            {pending ? `${title} 처리 중…` : title}
          </button>
        </form>
        <div className={signup ? 'login-links signup-links' : 'login-links'}>
          {signup ? (
            <>
              <a href={loginHref}>로그인</a>
              <a className="signup-dashboard-link" href={homeHref}>{homeIcon}메인 화면</a>
            </>
          ) : (
            <>
              <a href={findIdHref}>아이디 찾기</a>
              <a href={resetPasswordHref}>비밀번호 찾기</a>
              <a href={signupHref}>회원가입</a>
            </>
          )}
        </div>
        {!signup && (
          <a className="login-submit login-home" href={homeHref}>
            {homeIcon}
            메인 화면으로 돌아가기
          </a>
        )}
      </section>
    </main>
  )
}
