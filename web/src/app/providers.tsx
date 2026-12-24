import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, endSession, hasSavedSession, onSessionEnd, refreshSession, startSession } from '../api/client'
import type { Tokens, User } from '../api/types'

const themeKey = 'nfkd-viz-theme'
type Theme = 'light' | 'dark'

const ThemeContext = createContext({ theme: 'light' as Theme, toggle: () => {} })

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(themeKey)
    if (saved === 'dark' || saved === 'light') return saved
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(themeKey, theme)
  }, [theme])

  return <ThemeContext.Provider value={{ theme, toggle: () => setTheme(value => value === 'dark' ? 'light' : 'dark') }}>
    {children}
  </ThemeContext.Provider>
}

export function ThemeButton() {
  const { theme, toggle } = useContext(ThemeContext)
  return <button className="btn btn-ghost theme-toggle" type="button" onClick={toggle}
    aria-label="Switch color theme" aria-pressed={theme === 'dark'}>
    {theme === 'dark' ? '☀ Light mode' : '☾ Dark mode'}
  </button>
}

export function useSession() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [restoreFailed, setRestoreFailed] = useState(false)
  const [restoreAttempt, setRestoreAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const unsubscribe = onSessionEnd(() => {
      setUser(null)
      setRestoreFailed(false)
    })
    async function restore() {
      try {
        if (await refreshSession() && !controller.signal.aborted) {
          const account = await api<User>('/auth/me', { signal: controller.signal })
          if (!controller.signal.aborted) setUser(account)
        }
      } catch {
        if (!controller.signal.aborted && hasSavedSession()) setRestoreFailed(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void restore()
    return () => {
      controller.abort()
      unsubscribe()
    }
  }, [restoreAttempt])

  async function login(email: string, password: string) {
    const tokens = await api<Tokens>('/auth/login', { auth: false, method: 'POST', body: { email, password } })
    startSession(tokens)
    setUser(await api<User>('/auth/me'))
  }

  function retryRestore() {
    setLoading(true)
    setRestoreFailed(false)
    setRestoreAttempt(attempt => attempt + 1)
  }

  return { user, loading, restoreFailed, retryRestore, login, logout: endSession }
}
