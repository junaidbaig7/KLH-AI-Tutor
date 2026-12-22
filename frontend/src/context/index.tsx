import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, setSignedOutHandler, tokens, type Session } from '../services/api'
import type { Status, User } from '../types'

// ---------- toasts ----------
type Kind = 'success' | 'error' | 'info'
const ToastCtx = createContext<(text: string, kind?: Kind) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; kind: Kind }[]>([])
  const n = useRef(0)
  const close = (id: number) => setItems((x) => x.filter((t) => t.id !== id))
  const push = useCallback((text: string, kind: Kind = 'success') => {
    const id = ++n.current
    setItems((x) => [...x.slice(-2), { id, text, kind }])
    setTimeout(() => close(id), kind === 'error' ? 7000 : 4000)
  }, [])
  const Icon = { success: CheckCircle2, error: XCircle, info: Info }
  const tone = { success: 'text-success', error: 'text-error', info: 'text-info' }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2" role="status" aria-live="polite">
        {items.map((t) => {
          const I = Icon[t.kind]
          return (
            <div key={t.id} className="pointer-events-auto flex w-full max-w-sm animate-fade items-start gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm shadow-soft">
              <I size={18} className={`mt-0.5 shrink-0 ${tone[t.kind]}`} />
              <span className="flex-1">{t.text}</span>
              <button onClick={() => close(t.id)} aria-label="Dismiss" className="text-muted hover:text-ink-2"><X size={16} /></button>
            </div>
          )
        })}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------- signed-in user and AI status ----------
interface Auth {
  user: User | null; ready: boolean; status: Status | null
  /** True after the user pressed Sign out, so the next person does not land on their page. */
  leftByChoice: () => boolean
  signIn: (s: Session) => void; signOut: () => void; refreshStatus: () => void; setOffline: (enabled: boolean, scope?: 'me' | 'everyone') => Promise<Status>
}
const AuthCtx = createContext<Auth>(null!)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const chose = useRef(false)
  const [ready, setReady] = useState(!tokens.has())
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    setSignedOutHandler(() => setUser(null))
    if (tokens.has()) api.get<User>('/api/auth/me').then(setUser, () => {}).finally(() => setReady(true))
  }, [])

  const refreshStatus = useCallback(() => { api.get<Status>('/api/system/status').then(setStatus, () => {}) }, [])
  useEffect(() => {
    if (!user) return setStatus(null)
    refreshStatus()
    const t = setInterval(refreshStatus, 60000)
    return () => clearInterval(t)
  }, [user?.id, refreshStatus])

  const value = useMemo<Auth>(() => ({
    user, ready, status, refreshStatus,
    leftByChoice: () => chose.current,
    signIn: (s) => { chose.current = false; tokens.set(s); setUser(s.user) },
    signOut: () => { tokens.clear(); chose.current = true; setUser(null) },
    setOffline: async (enabled, scope = 'me') => { const s = await api.post<Status>('/api/system/offline-mode', { enabled, scope }); setStatus(s); return s },
  }), [user, ready, status, refreshStatus])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
