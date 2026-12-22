import type { User } from '../types'

const ACCESS = 'klh.access', REFRESH = 'klh.refresh'
export interface Session { access_token: string; refresh_token: string; user: User }

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> | null = null) { super(message) }
}

export const tokens = {
  has: () => !!localStorage.getItem(REFRESH),
  set: (s: Session) => { localStorage.setItem(ACCESS, s.access_token); localStorage.setItem(REFRESH, s.refresh_token) },
  clear: () => { localStorage.removeItem(ACCESS); localStorage.removeItem(REFRESH) },
}

let onSignedOut = () => {}
export const setSignedOutHandler = (f: () => void) => { onSignedOut = f }

let refreshing: Promise<boolean> | null = null
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const t = localStorage.getItem(REFRESH)
    if (!t) return false
    const r = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: t }) }).catch(() => null)
    if (!r?.ok) return false
    tokens.set(await r.json())
    return true
  })().finally(() => { refreshing = null })
  return refreshing
}

async function send(method: string, url: string, body?: unknown, retry = true): Promise<Response> {
  const headers: Record<string, string> = {}
  const access = localStorage.getItem(ACCESS)
  if (access) headers.Authorization = `Bearer ${access}`
  const form = body instanceof FormData
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  let r: Response
  try {
    r = await fetch(url, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'The server could not be reached. Check that the backend is running.')
  }
  if (r.ok) return r
  if (r.status === 401 && retry && access) {
    if (await refresh()) return send(method, url, body, false)
    tokens.clear()
    onSignedOut()
  }
  const j = await r.json().catch(() => null)
  throw new ApiError(r.status, j?.error?.message ?? (r.status >= 500 ? 'The server could not be reached. Check that the backend is running.' : `Request failed (${r.status}).`), j?.error?.fields ?? null)
}

const json = async <T,>(p: Promise<Response>): Promise<T> => { const r = await p; return r.status === 204 ? (undefined as T) : r.json() }

export const api = {
  get: <T,>(u: string) => json<T>(send('GET', u)),
  post: <T,>(u: string, b?: unknown) => json<T>(send('POST', u, b)),
  put: <T,>(u: string, b: unknown) => json<T>(send('PUT', u, b)),
  del: <T,>(u: string) => json<T>(send('DELETE', u)),
  blob: async (u: string) => (await send('GET', u)).blob(),
  /** Upload with real progress. */
  upload: async <T,>(u: string, form: FormData, onProgress: (pct: number) => void): Promise<T> => {
    await api.get('/api/auth/me') // renews an expired token first
    return new Promise((ok, fail) => {
      const x = new XMLHttpRequest()
      x.open('POST', u)
      x.setRequestHeader('Authorization', `Bearer ${localStorage.getItem(ACCESS)}`)
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
      x.onerror = () => fail(new ApiError(0, 'The upload was interrupted.'))
      x.onload = () => {
        let j: any = null
        try { j = JSON.parse(x.responseText) } catch { /* handled below */ }
        x.status < 300 ? ok(j) : fail(new ApiError(x.status, j?.error?.message ?? 'The upload failed.'))
      }
      x.send(form)
    })
  },
}

export async function download(url: string, fallback: string) {
  const r = await send('GET', url)
  const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? fallback
  const href = URL.createObjectURL(await r.blob())
  const a = Object.assign(document.createElement('a'), { href, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 5000)
}

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')
