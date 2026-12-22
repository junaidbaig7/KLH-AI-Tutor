import { FileText, Hand, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Logo } from '../components/common'
import { Robot } from '../components/Robot'
import { Button, cx, LinkButton } from '../components/ui'
import { useAuth, useToast } from '../context'
import { api, message, type Session } from '../services/api'
import type { Role } from '../types'

export function useDemo() {
  const { signIn } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState('')
  const [roles, setRoles] = useState<Role[]>([])
  useEffect(() => { api.get<{ demo: boolean; demo_roles?: Role[] }>('/api/auth/options').then((o) => setRoles(o.demo_roles ?? (o.demo ? ['student', 'faculty', 'admin'] : [])), () => {}) }, [])
  const enter = async (role: Role, to?: string) => {
    setBusy(role)
    try { signIn(await api.post<Session>('/api/auth/demo', { role })); nav(to ?? (role === 'student' ? '/dashboard' : role === 'faculty' ? '/faculty' : '/admin')) } catch (e) { toast(message(e), 'error') } finally { setBusy('') }
  }
  return { enter, busy, roles }
}

const LINES = ['Weights set how strongly one neuron influences the next', 'The neuron adds its weighted inputs and its bias', 'An activation function decides the output']

export default function Landing() {
  const { user } = useAuth()
  const demo = useDemo()
  const [line, setLine] = useState(0)
  useEffect(() => { const t = setInterval(() => setLine((x) => (x + 1) % 3), 2800); return () => clearInterval(t) }, [])
  return (
    <div className="min-h-screen bg-card">
      <header className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav className="flex gap-1 sm:gap-2">{user ? <LinkButton to="/dashboard" small>Open dashboard</LinkButton> : <><LinkButton to="/login" variant="ghost" small>Log in</LinkButton><LinkButton to="/register" small>Sign up</LinkButton></>}</nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-10 pb-20 sm:px-8 lg:grid-cols-[1fr_1.1fr] lg:pt-16">
          <div>
            <h1 className="text-[clamp(2.4rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-[-0.03em]">One tutor, every course</h1>
            <p className="mt-5 max-w-md text-lg text-ink-2">Pick a topic. The KLH robot builds slides from your course notes, teaches them aloud, and stops when you have a question.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <LinkButton to={user ? '/courses' : '/register'}>Start learning</LinkButton>
              {demo.roles.includes('student') && !user && <Button variant="secondary" loading={demo.busy === 'student'} onClick={() => demo.enter('student')}>Try the demo</Button>}
            </div>
          </div>
          <div className="relative rounded-3xl bg-primary-soft p-5 sm:p-8" aria-hidden>
            <div className="rounded-2xl border border-line bg-card p-5 pb-6 shadow-soft sm:mr-28 sm:p-7">
              <p className="text-lg font-semibold sm:text-xl">Inside one neuron</p>
              <ul className="mt-4 space-y-1.5 text-sm sm:text-base">
                {LINES.map((l, i) => <li key={l} className={cx('rounded-lg px-3 py-2 transition-colors duration-300', i === line ? 'bg-primary-soft font-medium text-info' : 'text-ink-2')}>{l}</li>)}
              </ul>
              <p className="mt-4 border-t border-line pt-3 text-xs text-ink-2">Source: ai_learning_notes.pdf, p. 2</p>
            </div>
            <Robot mood="speaking" className="mx-auto -mt-6 w-40 sm:absolute sm:right-1 sm:-bottom-3 sm:mt-0 sm:w-40" />
          </div>
        </section>
        <section className="border-t border-line bg-bg">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <h2 className="max-w-lg text-3xl font-semibold">A lesson that listens to you</h2>
            <div className="mt-10 grid gap-10 md:grid-cols-3">
              {[{ I: Play, t: 'It teaches, point by point', d: 'Six to eight slides with narration, captions and a highlight on the point being explained. Download the same lesson as a PowerPoint file.' },
                { I: Hand, t: 'You can interrupt', d: 'Raise your hand by button or voice. The tutor answers, then continues from the same point on the same slide.' },
                { I: FileText, t: 'It shows its sources', d: 'Answers cite the file and page they come from. If your course notes do not cover something, the tutor says so.' }].map(({ I, t, d }) => (
                <div key={t}><I size={24} className="text-primary" strokeWidth={1.8} /><h3 className="mt-4 font-medium">{t}</h3><p className="mt-1.5 text-ink-2">{d}</p></div>
              ))}
            </div>
          </div>
        </section>
        <section className="mx-auto grid max-w-6xl gap-8 px-5 py-20 sm:px-8 md:grid-cols-2">
          <div><h2 className="text-3xl font-semibold">A new course is one upload</h2><p className="mt-3 max-w-md text-ink-2">Faculty upload their notes, check what was read, and publish. Lessons, questions and quizzes work at once, with no code to change.</p></div>
          <div className="flex flex-col items-start justify-center gap-3 md:items-end">
            {demo.roles.includes('faculty') && !user ? <><Button variant="secondary" loading={demo.busy === 'faculty'} onClick={() => demo.enter('faculty')}>Open the faculty demo</Button>{demo.roles.includes('admin') && <Button variant="ghost" loading={demo.busy === 'admin'} onClick={() => demo.enter('admin')}>Open the admin demo</Button>}</> : <LinkButton to={user ? '/courses' : '/register'} variant="secondary">Browse courses</LinkButton>}
          </div>
        </section>
      </main>
      <footer className="border-t border-line"><p className="mx-auto max-w-6xl px-5 py-6 text-sm text-ink-2 sm:px-8">KLH-AI Tutor. Built for the KLH Department of AI and DS hackathon.</p></footer>
    </div>
  )
}
