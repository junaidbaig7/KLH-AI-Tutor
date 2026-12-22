import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../components/common'
import { Robot } from '../components/Robot'
import { Button, Choice, ErrorBox, Field, Input } from '../components/ui'
import { useAuth } from '../context'
import { api, ApiError, message, type Session } from '../services/api'
import { useDemo } from './Landing'

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const reg = mode === 'register'
  const { user, signIn } = useAuth()
  const nav = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const demo = useDemo()
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'student' as 'student' | 'faculty', faculty_code: '' })
  const [codeNeeded, setCodeNeeded] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get<{ faculty_code_required: boolean }>('/api/auth/options').then((o) => setCodeNeeded(o.faculty_code_required), () => {}) }, [])
  useEffect(() => { setError(''); setFields({}) }, [mode])
  if (user) return <Navigate to={from ?? (user.role === 'student' ? '/dashboard' : '/faculty')} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    const bad: Record<string, string> = {}
    if (reg && f.name.trim().length < 2) bad.name = 'Enter your name.'
    if (!/^\S+@\S+\.\S{2,}$/.test(f.email.trim())) bad.email = 'Enter a valid email address.'
    if (reg ? f.password.length < 8 : !f.password) bad.password = reg ? 'Use at least 8 characters.' : 'Enter your password.'
    setFields(bad)
    setError('')
    if (Object.keys(bad).length) return
    setBusy(true)
    try {
      const s = await api.post<Session>(`/api/auth/${mode}`, reg ? f : { email: f.email, password: f.password })
      signIn(s)
      nav(from ?? (s.user.role === 'student' ? '/dashboard' : '/faculty'), { replace: true })
    } catch (x) {
      setError(message(x))
      if (x instanceof ApiError && x.fields) setFields(x.fields)
    } finally { setBusy(false) }
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1fr]">
      <main className="flex flex-col bg-card px-6 py-6 sm:px-12">
        <Logo />
        <div className="m-auto w-full max-w-sm py-10">
          <h1 className="text-[28px] font-semibold">{reg ? 'Create your account' : 'Welcome back'}</h1>
          <form onSubmit={submit} noValidate className="mt-7 space-y-5">
            {reg && <Choice label="I am a" value={f.role} onChange={(role) => setF({ ...f, role })} options={[{ value: 'student', label: 'Student' }, { value: 'faculty', label: 'Faculty' }]} />}
            {reg && <Field label="Name" error={fields.name}>{(id) => <Input id={id} value={f.name} onChange={set('name')} autoComplete="name" />}</Field>}
            <Field label="Email" error={fields.email}>{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} autoComplete="email" />}</Field>
            <Field label="Password" error={fields.password} hint={reg ? 'At least 8 characters.' : undefined}>{(id) => <Input id={id} type="password" value={f.password} onChange={set('password')} autoComplete={reg ? 'new-password' : 'current-password'} />}</Field>
            {reg && f.role === 'faculty' && codeNeeded && <Field label="Faculty access code" hint="Ask your department for this code.">{(id) => <Input id={id} value={f.faculty_code} onChange={set('faculty_code')} />}</Field>}
            {error && <ErrorBox text={error} />}
            <Button type="submit" className="w-full" loading={busy}>{reg ? 'Create account' : 'Log in'}</Button>
          </form>
          <p className="mt-6 text-center text-sm text-ink-2">{reg ? 'Already have an account?' : 'New here?'} <Link to={reg ? '/login' : '/register'} state={{ from }} className="font-medium text-info hover:underline">{reg ? 'Log in' : 'Create an account'}</Link></p>
          {demo.enabled && (
            <div className="mt-8 border-t border-line pt-6">
              <p className="mb-3 text-center text-sm text-ink-2">Or open a demo account</p>
              <div className="grid grid-cols-3 gap-2">{(['student', 'faculty', 'admin'] as const).map((r) => <Button key={r} small variant="secondary" loading={demo.busy === r} onClick={() => demo.enter(r, r === 'student' ? from : undefined)}><span className="capitalize">{r}</span></Button>)}</div>
            </div>
          )}
        </div>
      </main>
      <div className="hidden flex-col items-center justify-center bg-primary-soft lg:flex"><Robot mood={busy ? 'thinking' : 'idle'} className="w-72" /></div>
    </div>
  )
}
