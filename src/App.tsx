import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { homeHref, loginHref, logoutWarning, logoutWarningHref, profileHref, signupHref } from './accountRoutes'
import Brand from './Brand'
import DiaryList from './DiaryList'
import Profile from './Profile'
import { useDiaries } from './diaries'
import TodoList from './TodoList'
import WeatherCard from './WeatherCard'
import { DiaryPlaceName } from './RegionName'
import { parseDiaryCoordinates } from './weather'
import { CalendarTodos, DashboardTodos } from './DatedTodos'
import { supabase } from './supabase'
import { clearTodoChangeMarker } from './todos'
import './App.css'

const recentDiaryDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'UTC' })

const icons = {
  home: <path d="m2 11 10-9 10 9M4 9v13h16V9M10 22v-7h4v7" />,
  todo: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="m7.5 12 3 3 6-6" /></>,
  book: <path d="M12 5C9 2.5 5 2.5 2 4v16c3-1.5 7-1.5 10 1 3-2.5 7-2.5 10-1V4c-3-1.5-7-1.5-10 1v16" />,
  calendar: <><rect x="2.5" y="4.5" width="19" height="17" rx="2.5" /><path d="M7 2.5v4m10-4v4M3 10h18" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></>,
  profile: <><path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7" /><path d="m10 14 1-4 7-7 3 3-7 7-4 1Z" /></>,
  logout: <><path d="M11 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6m3-8h8m-4-4 4 4-4 4" /></>,
  agenda: <><rect x="2.5" y="4.5" width="19" height="17" rx="2.5" /><path d="M7 2.5v4m10-4v4M7 11h10m-7 4.5h7" /><path stroke="#ac934e" d="m6 15 1.5 1.5L10 14" /></>,
  check: <><circle cx="12" cy="12" r="11" fill="currentColor" stroke="none" /><path stroke="white" strokeWidth="2.5" d="m7 12 3.5 3.5L18 8" /></>,
  chevron: <path d="m9 5 7 7-7 7" />,
  dropdown: <path d="m6 9 6 6 6-6" />,
} satisfies Record<string, ReactNode>

function Icon({ name, className }: { name: keyof typeof icons; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  )
}

const todosHref = '?view=todos'
const diariesHref = '?view=diaries'

const navigation = [
  { label: '홈', icon: 'home', href: homeHref },
  { label: '할 일', icon: 'todo', href: todosHref },
  { label: '일기', icon: 'book', href: diariesHref },
  { label: '캘린더', icon: 'calendar', href: '?view=calendar' },
] as const satisfies readonly { label: string; icon: keyof typeof icons; href?: string }[]

function Header({ current, user, signingOut, logoutError, onLogout }: {
  current?: (typeof navigation)[number]['icon']
  user?: User
  signingOut: boolean
  logoutError: string
  onLogout: () => void
}) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountControls = useRef<HTMLDivElement>(null)
  const accountToggle = useRef<HTMLButtonElement>(null)
  const displayName: unknown = user?.user_metadata?.display_name
  const nickname = typeof displayName === 'string' && displayName.trim() ? displayName.trim() : '사용자'

  useEffect(() => {
    if (!accountMenuOpen) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !accountControls.current?.contains(event.target)) {
        setAccountMenuOpen(false)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setAccountMenuOpen(false)
      if (accountControls.current?.contains(document.activeElement)) accountToggle.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [accountMenuOpen])

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav aria-label="주 메뉴">
          <ul className="navigation">
            {navigation.map((item) => (
              <li key={item.icon} aria-current={item.icon === current ? 'page' : undefined}>
                <a href={user || item.icon === 'home' ? item.href : loginHref}><Icon name={item.icon} />{item.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="header-account">
          {user ? (
            <>
              <div className="header-account-controls" ref={accountControls}>
                <div className="header-user">
                  <Icon name="user" />
                  <div className="header-user-details">
                    <strong>{nickname}</strong>
                    {user.email && <span>{user.email}</span>}
                  </div>
                </div>
                <button className="header-account-toggle" type="button" ref={accountToggle}
                  aria-label="계정 메뉴" aria-expanded={accountMenuOpen} aria-controls="header-account-menu"
                  onClick={() => setAccountMenuOpen((open) => !open)}>
                  <Icon name="dropdown" />
                </button>
                <div className="header-account-menu" id="header-account-menu" hidden={!accountMenuOpen}>
                  <a href={profileHref} aria-current={current === undefined ? 'page' : undefined}
                    onClick={() => setAccountMenuOpen(false)}>
                    <Icon name="profile" />개인정보 수정
                  </a>
                  <button type="button" disabled={signingOut} onClick={() => {
                    setAccountMenuOpen(false)
                    accountToggle.current?.focus()
                    onLogout()
                  }}>
                    <Icon name="logout" />{signingOut ? '로그아웃 중…' : '로그아웃'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <a href={loginHref}>로그인</a>
              <a href={signupHref}>회원가입</a>
            </>
          )}
          {logoutError && <p className="header-auth-error" role="alert">{logoutError}</p>}
        </div>
      </div>
    </header>
  )
}

function App() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view')
  const [today] = useState(() => new Date())
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  const [signingOut, setSigningOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const logoutPending = useRef(false)
  const privateView = view === 'todos' || view === 'diaries' || view === 'calendar' || view === 'profile'

  useEffect(() => {
    clearTodoChangeMarker()
    const auth = supabase?.auth
    if (!auth) return
    let revision = 0
    const { data: { subscription } } = auth.onAuthStateChange((event, nextSession) => {
      revision += 1
      if (event === 'SIGNED_OUT') clearTodoChangeMarker()
      setSession(nextSession)
    })
    function restoreFromCache(event: PageTransitionEvent) {
      if (!event.persisted) return
      const current = ++revision
      setSession(undefined)
      void auth?.getSession().then(({ data }) => {
        if (current === revision) setSession(data.session)
      }).catch(() => {
        if (current === revision) setSession(null)
      })
    }
    window.addEventListener('pageshow', restoreFromCache)
    return () => {
      revision += 1
      subscription.unsubscribe()
      window.removeEventListener('pageshow', restoreFromCache)
    }
  }, [])

  useEffect(() => {
    if (privateView && session === null && !signingOut) window.location.replace(loginHref)
  }, [privateView, session, signingOut])

  async function logout() {
    if (!supabase || logoutPending.current) return
    logoutPending.current = true
    setSigningOut(true)
    setLogoutError('')
    let destination = homeHref
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
    } catch {
      const currentSession = await supabase.auth.getSession().catch(() => null)
      if (!currentSession || currentSession.data.session) {
        setLogoutError('로그아웃하지 못했습니다. 잠시 후 다시 시도해 주세요.')
        logoutPending.current = false
        setSigningOut(false)
        return
      }
      destination = logoutWarningHref
    }
    clearTodoChangeMarker()
    setSession(null)
    window.location.replace(destination)
  }

  if (session === undefined || (privateView && !session)) {
    return <main className="dashboard"><p role="status">{session === undefined ? '로그인 상태를 확인하는 중입니다.' : '로그인 화면으로 이동합니다.'}</p></main>
  }

  const ownerId = session?.user.id
  const current = view === 'todos' ? 'todo' : view === 'diaries' ? 'book' : view === 'calendar' ? 'calendar' : view === 'profile' ? undefined : 'home'
  const header = <Header current={current} user={session?.user}
    signingOut={signingOut} logoutError={session === null && params.get('logout') === 'warning' ? logoutWarning : logoutError}
    onLogout={logout} />

  if (view === 'profile' && session) return <>{header}<Profile key={session.user.id} user={session.user} /></>

  if (privateView && ownerId) {
    return (
      <div className={view === 'diaries' ? 'diary-page' : 'todo-page'}>
        {header}
        <PrivateScreen key={ownerId} ownerId={ownerId} view={view} today={today} />
      </div>
    )
  }

  return <>{header}<Home key={ownerId} ownerId={ownerId} today={today} /></>
}

function PrivateScreen({ ownerId, view, today }: { ownerId: string; view: string; today: Date }) {
  if (view === 'todos') return <TodoList ownerId={ownerId} />
  if (view === 'diaries') return <DiaryList ownerId={ownerId} />
  return <CalendarTodos ownerId={ownerId} today={today} />
}

function Home({ ownerId, today }: { ownerId?: string; today: Date }) {
  return (
    <main className="dashboard">
      <section className="banner" aria-labelledby="banner-title">
        <h1 id="banner-title">오늘의 하루</h1>
        <p><Icon name="agenda" />{today.toLocaleDateString('ko-KR', { dateStyle: 'full' })}</p>
      </section>

      <div className="dashboard-grid">
        <WeatherCard guest={!ownerId} />

        <section className="card todos" aria-labelledby="todos-title">
          <h2 className="card-title" id="todos-title">
            <a className="dashboard-shortcut" href={ownerId ? todosHref : loginHref}>
              <Icon name="agenda" />할 일 요약
              <span>할 일 목록 <Icon name="chevron" /></span>
            </a>
          </h2>
          {ownerId ? <DashboardTodos ownerId={ownerId} /> : <p>로그인 후 할 일을 확인할 수 있습니다.</p>}
        </section>

        <section className="card diaries" aria-labelledby="diaries-title">
          <h2 className="card-title" id="diaries-title">
            <a className="dashboard-shortcut" href={ownerId ? diariesHref : loginHref}>
              <Icon name="book" />최근 일기
              <span>일기 목록 <Icon name="chevron" /></span>
            </a>
          </h2>
          {ownerId ? <RecentDiaries key={ownerId} ownerId={ownerId} /> : <p>로그인 후 일기를 확인할 수 있습니다.</p>}
        </section>
      </div>
    </main>
  )
}

function RecentDiaries({ ownerId }: { ownerId: string }) {
  const { result } = useDiaries(ownerId, { limit: 2 })
  const [approved, setApproved] = useState(false)
  if (!result) return <p role="status">일기를 불러오는 중입니다.</p>
  if (result.error) return <p role="alert">일기를 불러오지 못했습니다.</p>
  if (result.diaries.length === 0) return <p>작성한 일기가 없습니다.</p>

  return (
    <>
      {result.diaries.some(({ place }) => parseDiaryCoordinates(place)) && <p className="weather-note" id="recent-diary-location">
        지역명 조회를 누르면 최근 일기의 저장된 위도와 경도를 카카오에 전송합니다.
        {' '}지역명 제공 <a href="https://map.kakao.com/">카카오맵</a>
        {!approved && <button type="button" className="region-retry" aria-describedby="recent-diary-location"
          onClick={() => setApproved(true)}>지역명 조회</button>}
      </p>}
      <ul className="diary-list">
        {result.diaries.map((diary) => (
          <li key={diary.id}>
            <a className="diary" href={`${diariesHref}&diary=${encodeURIComponent(diary.id)}`}>
              <div>
                <h3>{diary.title}</h3>
                <p>
                  <time dateTime={diary.date}>{recentDiaryDate.format(new Date(`${diary.date}T00:00:00Z`))}</time>
                  {diary.weather && ` - ${diary.weather}`}
                  {diary.place && (approved || !parseDiaryCoordinates(diary.place)) && <>
                    {' · '}<DiaryPlaceName place={diary.place} approved={approved} interactive={false} />
                  </>}
                </p>
              </div>
              <Icon name="chevron" />
            </a>
          </li>
        ))}
      </ul>
    </>
  )
}

export default App
