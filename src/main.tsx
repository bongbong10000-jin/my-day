import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { loginHref, signupHref } from './accountRoutes'
import './index.css'

function render(screen: ReactNode) {
  createRoot(document.getElementById('root')!).render(<StrictMode>{screen}</StrictMode>)
}

const view = new URLSearchParams(window.location.search).get('view')

if (view === 'login-preview' || view === 'signup-preview') {
  void import('./AccountScreens').then(({ default: AccountScreens }) => {
    render(<AccountScreens signup={view === 'signup-preview'} loginHref={loginHref} signupHref={signupHref} />)
  })
} else if (view === 'find-id' || view === 'reset-password') {
  void import('./AccountRecovery').then(({ default: AccountRecovery }) => {
    render(<AccountRecovery reset={view === 'reset-password'} />)
  })
} else {
  void import('./App').then(({ default: App }) => render(<App />))
}
