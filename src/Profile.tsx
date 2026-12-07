import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { homeHref } from './accountRoutes'
import { createVerificationClient, isPhoneVerificationEnabled, supabase } from './supabase'
import './Login.css'

type VerificationClient = NonNullable<ReturnType<typeof createVerificationClient>>
type PhoneChange = { phone: string; nickname: string }

class ProfileError extends Error {}

function normalizePhone(value: string) {
  const phone = value.trim().replace(/[()\s-]/g, '')
  if (/^010\d{8}$/.test(phone)) return '+82' + phone.slice(1)
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : ''
}

async function withVerificationClient<T>(action: (client: VerificationClient) => Promise<T>) {
  const client = createVerificationClient()
  if (!client) throw new ProfileError('인증 서비스를 사용할 수 없습니다.')
  try {
    return await action(client)
  } finally {
    try { await client.auth.signOut({ scope: 'local' }) }
    finally { await client.auth.dispose() }
  }
}

async function confirmPassword(client: VerificationClient, user: User, password: string) {
  if (!user.email || !password) throw new ProfileError('현재 비밀번호를 입력해 주세요.')
  const { data, error } = await client.auth.signInWithPassword({ email: user.email, password })
  if (error?.code === 'invalid_credentials') throw new ProfileError('현재 비밀번호가 일치하지 않습니다.')
  if (error || !data.session || data.user?.id !== user.id) {
    throw new ProfileError('본인 확인을 완료하지 못했습니다. 다시 로그인한 후 시도해 주세요.')
  }
}

async function readPhone(ownerId: string, signal?: AbortSignal) {
  if (!supabase) throw new ProfileError('회원정보 서비스를 사용할 수 없습니다.')
  const query = supabase.from('profiles').select('phone').eq('id', ownerId)
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle()
  if (error) throw new ProfileError('등록된 전화번호를 불러오지 못했습니다.')
  return data?.phone ?? ''
}

export default function Profile({ user }: { user: User }) {
  const [savedPhone, setSavedPhone] = useState<string>()
  const [phone, setPhone] = useState('')
  const [nickname, setNickname] = useState(typeof user.user_metadata.display_name === 'string' ? user.user_metadata.display_name : '')
  const [phoneChange, setPhoneChange] = useState<PhoneChange>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const inFlight = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void readPhone(user.id, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setSavedPhone(value)
      setPhone(value)
    }).catch(() => {
      if (!controller.signal.aborted) setMessage({ text: '등록된 전화번호를 불러오지 못했습니다.', error: true })
    })
    return () => controller.abort()
  }, [user.id])

  async function run(action: () => Promise<string>) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setMessage(undefined)
    try {
      setMessage({ text: await action() })
    } catch (error) {
      setMessage({ text: error instanceof ProfileError ? error.message : '변경 요청을 처리하지 못했습니다.', error: true })
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  async function requireCurrentUser() {
    if (!supabase) throw new ProfileError('인증 서비스를 사용할 수 없습니다.')
    const { data, error } = await supabase.auth.getUser()
    if (error || data.user?.id !== user.id) throw new ProfileError('다시 로그인한 후 시도해 주세요.')
    return supabase
  }

  async function saveNickname(value: string) {
    const client = await requireCurrentUser()
    if (value === user.user_metadata.display_name) return
    const { data, error } = await client.auth.updateUser({ data: { display_name: value } })
    if (error || data.user?.id !== user.id) throw new ProfileError('닉네임을 변경하지 못했습니다.')
    setNickname(value)
  }

  const newPhone = normalizePhone(phone)
  const phoneEdited = savedPhone !== undefined && phone.trim() !== savedPhone && (!newPhone || newPhone !== normalizePhone(savedPhone))

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (phoneChange || savedPhone === undefined) return
    const form = event.currentTarget
    const currentPassword = String(new FormData(form).get('phone-password') ?? '')
    void run(async () => {
      const name = nickname.trim()
      if (!name) throw new ProfileError('닉네임을 입력해 주세요.')
      if (!phoneEdited) {
        await saveNickname(name)
        return '회원정보가 저장되었습니다.'
      }
      if (!newPhone) throw new ProfileError('휴대폰 번호를 010 또는 +로 시작하는 국제 형식으로 입력해 주세요.')
      const client = await requireCurrentUser()
      if (!await isPhoneVerificationEnabled()) {
        throw new ProfileError('Supabase에서 Phone 공급자와 SMS 발송 서비스를 설정해야 전화번호를 변경할 수 있습니다.')
      }
      const readiness = await client.rpc('profile_phone_changes_ready')
      if (readiness.error || readiness.data !== true) {
        throw new ProfileError('전화번호 변경에 필요한 서버 설정을 완료한 후 다시 시도해 주세요.')
      }
      await withVerificationClient(async (verification) => {
        await confirmPassword(verification, user, currentPassword)
        const { error } = await verification.auth.updateUser({ phone: newPhone })
        if (error?.code === 'phone_exists') throw new ProfileError('이미 인증된 전화번호입니다.')
        if (error) throw new ProfileError('인증번호를 발송하지 못했습니다. 전화번호와 SMS 서비스 설정을 확인해 주세요.')
      })
      form.reset()
      setPhoneChange({ phone: newPhone, nickname: name })
      return '새 전화번호로 발송된 인증번호를 입력해 주세요.'
    })
  }

  function verifyPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!phoneChange) return
    const { phone: expected, nickname: name } = phoneChange
    const token = String(new FormData(event.currentTarget).get('code') ?? '')
    void run(async () => {
      await requireCurrentUser()
      await withVerificationClient(async (verification) => {
        const { data, error } = await verification.auth.verifyOtp({ phone: expected, token, type: 'phone_change' })
        const confirmed = data.user
        if (error || confirmed?.id !== user.id || !confirmed.phone_confirmed_at ||
          normalizePhone('+' + (confirmed.phone ?? '').replace(/^\+/, '')) !== expected) {
          throw new ProfileError('인증번호가 올바르지 않거나 만료되었습니다.')
        }
      })
      const stored = await readPhone(user.id)
      if (normalizePhone(stored) !== expected) throw new ProfileError('전화번호가 저장되었는지 확인하지 못했습니다.')
      setSavedPhone(stored)
      setPhone(stored)
      setPhoneChange(undefined)
      try { await saveNickname(name) }
      catch { throw new ProfileError('전화번호가 변경되었습니다. 닉네임은 다시 저장해 주세요.') }
      return '회원정보가 변경되었습니다.'
    })
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const currentPassword = String(fields.get('current-password') ?? '')
    const password = String(fields.get('password') ?? '')
    void run(async () => {
      if (Array.from(password).length < 6) throw new ProfileError('새 비밀번호를 6자 이상 입력해 주세요.')
      if (password !== fields.get('confirm')) throw new ProfileError('새 비밀번호와 확인 값이 일치하지 않습니다.')
      if (password === currentPassword) throw new ProfileError('현재 비밀번호와 다른 비밀번호를 입력해 주세요.')
      await withVerificationClient((verification) => confirmPassword(verification, user, currentPassword))
      const client = await requireCurrentUser()
      const { data, error } = await client.auth.updateUser({ password, current_password: currentPassword })
      if (error?.code === 'current_password_mismatch') throw new ProfileError('현재 비밀번호가 일치하지 않습니다.')
      if (error?.code === 'reauthentication_needed') throw new ProfileError('다시 로그인한 뒤 비밀번호 변경을 시도해 주세요.')
      if (error || data.user?.id !== user.id) throw new ProfileError('비밀번호를 변경하지 못했습니다. 새 비밀번호가 보안 조건을 충족하는지 확인해 주세요.')
      form.reset()
      try {
        await withVerificationClient((verification) => confirmPassword(verification, user, password))
      } catch {
        return '비밀번호가 변경되었습니다. 다음 로그인부터 새 비밀번호를 사용해 주세요.'
      }
      return '비밀번호가 변경되었습니다. 새 비밀번호로 로그인할 수 있음을 확인했습니다.'
    })
  }

  return (
    <main className="login-page profile-page">
      <section className="login-card account-card" aria-labelledby="profile-title">
        <h1 id="profile-title">개인정보 수정</h1>
        {message && <p className={message.error ? 'account-error' : 'account-notice'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        <form className="login-form" onSubmit={saveProfile} aria-label="회원정보 변경">
          <label className="account-field">이메일<input type="email" value={user.email ?? ''} readOnly /></label>
          <label className="account-field">닉네임
            <input value={nickname} onChange={(event) => setNickname(event.currentTarget.value)} required disabled={pending || !!phoneChange} />
          </label>
          <label className="account-field">전화번호
            <input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.currentTarget.value)}
              disabled={pending || savedPhone === undefined || !!phoneChange} />
          </label>
          {phoneEdited && !phoneChange && <label className="account-field">전화번호 변경을 위한 현재 비밀번호
            <input name="phone-password" type="password" autoComplete="current-password" required />
          </label>}
          {!phoneChange && <button className="login-submit" disabled={pending || savedPhone === undefined}>회원정보 변경</button>}
        </form>
        {phoneChange && <form className="login-form profile-section" onSubmit={verifyPhone}>
          <label className="account-field">새 전화번호 인증번호
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required />
          </label>
          <button className="login-submit" disabled={pending}>인증번호 확인</button>
          <div className="login-links">
            <button type="button" disabled={pending} onClick={() => {
              setPhoneChange(undefined)
              setMessage(undefined)
            }}>전화번호 다시 입력</button>
          </div>
        </form>}
        <form className="login-form profile-section" onSubmit={changePassword} aria-labelledby="profile-password-title">
          <h2 id="profile-password-title">비밀번호 변경</h2>
          <label className="account-field">현재 비밀번호
            <input name="current-password" type="password" autoComplete="current-password" required />
          </label>
          <label className="account-field">새 비밀번호 (6자 이상)
            <input name="password" type="password" autoComplete="new-password" minLength={6} required />
          </label>
          <label className="account-field">새 비밀번호 확인
            <input name="confirm" type="password" autoComplete="new-password" minLength={6} required />
          </label>
          <button className="login-submit" disabled={pending}>비밀번호 변경</button>
        </form>
        <div className="login-links"><a href={homeHref}>메인 화면으로 돌아가기</a></div>
      </section>
    </main>
  )
}
