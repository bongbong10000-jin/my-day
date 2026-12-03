import { useState } from 'react'
import type { ReactNode } from 'react'
import DiaryList from './DiaryList'
import TodoList from './TodoList'
import { CalendarTodos, DashboardTodos } from './DatedTodos'
import './App.css'

const dashboard = {
  weather: { temperature: 12, condition: '맑음' },
  diaries: [
    { id: '2050-05-11', title: '새로운 수업', date: '5월 11일', weather: '흐림' },
    { id: '2050-05-10', title: '공원 산책', date: '5월 10일', weather: '맑음' },
  ],
}

const icons = {
  home: <path d="m2 11 10-9 10 9M4 9v13h16V9M10 22v-7h4v7" />,
  todo: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="m7.5 12 3 3 6-6" /></>,
  book: <path d="M12 5C9 2.5 5 2.5 2 4v16c3-1.5 7-1.5 10 1 3-2.5 7-2.5 10-1V4c-3-1.5-7-1.5-10 1v16" />,
  calendar: <><rect x="2.5" y="4.5" width="19" height="17" rx="2.5" /><path d="M7 2.5v4m10-4v4M3 10h18" /></>,
  logo: <><rect x="2.5" y="4.5" width="19" height="17" rx="2.5" /><path d="M7 2.5v4m10-4v4M3 10h18" /><path stroke="#a4ad56" d="m8 15 2.5 2.5L16 12" /></>,
  agenda: <><rect x="2.5" y="4.5" width="19" height="17" rx="2.5" /><path d="M7 2.5v4m10-4v4M7 11h10m-7 4.5h7" /><path stroke="#ac934e" d="m6 15 1.5 1.5L10 14" /></>,
  leaf: <path fill="currentColor" stroke="none" d="M23 3C11 3 4 7 4 16l-3 4 1.5 1 4-4C15 19 21 12 23 3ZM6 16l11-8-9 9Z" />,
  check: <><circle cx="12" cy="12" r="11" fill="currentColor" stroke="none" /><path stroke="white" strokeWidth="2.5" d="m7 12 3.5 3.5L18 8" /></>,
  chevron: <path d="m9 5 7 7-7 7" />,
  sun: <><circle cx="12" cy="12" r="6.6" fill="currentColor" stroke="none" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4.2 4.2l2 2m11.6 11.6 2 2m0-15.6-2 2M6.2 17.8l-2 2" /></>,
} satisfies Record<string, ReactNode>

function Icon({ name, className }: { name: keyof typeof icons; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  )
}

const navigation = [
  { label: '홈', icon: 'home', href: '?' },
  { label: '할 일', icon: 'todo', href: '?view=todos' },
  { label: '일기', icon: 'book', href: '?view=diaries' },
  { label: '캘린더', icon: 'calendar', href: '?view=calendar' },
] as const satisfies readonly { label: string; icon: keyof typeof icons; href?: string }[]

function Header({ current }: { current: (typeof navigation)[number]['icon'] }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <div className="brand"><Icon name="logo" />나의 하루<Icon name="leaf" className="brand-leaf" /></div>
        <nav aria-label="주 메뉴">
          <ul className="navigation">
            {navigation.map((item) => (
              <li key={item.icon} aria-current={item.icon === current ? 'page' : undefined}>
                <a href={item.href}><Icon name={item.icon} />{item.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  )
}

function App() {
  const { weather, diaries } = dashboard
  const view = new URLSearchParams(window.location.search).get('view')
  const [today] = useState(() => new Date())

  if (view === 'todos') {
    return (
      <div className="todo-page">
        <Header current="todo" />
        <TodoList />
      </div>
    )
  }

  if (view === 'diaries') {
    return (
      <div className="diary-page">
        <Header current="book" />
        <DiaryList />
      </div>
    )
  }
  if (view === 'calendar') {
    return (
      <div className="todo-page">
        <Header current="calendar" />
        <CalendarTodos today={today} />
      </div>
    )
  }

  return (
    <>
      <Header current="home" />
      <main className="dashboard">
        <section className="banner" aria-labelledby="banner-title">
          <h1 id="banner-title">오늘의 하루</h1>
          <p><Icon name="agenda" />{today.toLocaleDateString('ko-KR', { dateStyle: 'full' })}</p>
        </section>

        <div className="dashboard-grid">
          <section className="card weather" aria-labelledby="weather-title">
            <div className="weather-symbol"><Icon name="sun" /></div>
            <div className="weather-copy">
              <h2 id="weather-title">오늘의 날씨</h2>
              <p>{weather.temperature}도 - {weather.condition}</p>
            </div>
          </section>

          <section className="card todos" aria-labelledby="todos-title">
            <h2 className="card-title" id="todos-title"><Icon name="agenda" />할 일 요약</h2>
            <DashboardTodos />
          </section>

          <section className="card diaries" aria-labelledby="diaries-title">
            <h2 className="card-title" id="diaries-title"><Icon name="book" />최근 일기</h2>
            <ul className="diary-list">
              {diaries.map((diary) => (
                <li key={diary.id} className="diary">
                  <div>
                    <h3>{diary.title}</h3>
                    <p><time dateTime={diary.id}>{diary.date}</time> - {diary.weather}</p>
                  </div>
                  <Icon name="chevron" />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </>
  )
}

export default App
