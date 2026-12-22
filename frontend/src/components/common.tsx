import { BookOpen, Brain, Briefcase, CircuitBoard, Cloud, CloudOff, Cpu, FileText, Heart, Languages, Palette, Scale, Sigma, WifiOff, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context'
import type { Course, Level, Source } from '../types'
import { Badge, Card, cx, LinkButton, Progress } from './ui'

const ICONS: Record<string, LucideIcon> = { brain: Brain, sigma: Sigma, circuit: CircuitBoard, cpu: Cpu, briefcase: Briefcase, heart: Heart, scale: Scale, palette: Palette, languages: Languages, book: BookOpen }
const TINT: Record<string, string> = { blue: 'bg-primary-soft text-primary', lavender: 'bg-lavender text-violet', mint: 'bg-mint text-green', peach: 'bg-peach text-warning' }

export function CourseIcon({ icon, color, className, size = 22 }: { icon: string; color: string; className?: string; size?: number }) {
  const I = ICONS[icon] ?? BookOpen
  return <span className={cx('grid size-12 shrink-0 place-items-center rounded-xl', TINT[color] ?? TINT.blue, className)}><I size={size} strokeWidth={1.8} /></span>
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2.5 font-semibold tracking-tight whitespace-nowrap">
      <img src="/favicon.svg" alt="" className="size-8" />KLH-AI Tutor
    </Link>
  )
}

export function CourseCard({ course: c }: { course: Course }) {
  return (
    <Card className="flex flex-col p-6 transition-colors hover:border-disabled">
      <div className="flex items-start justify-between"><CourseIcon icon={c.icon} color={c.color} /><Badge>{c.cluster}</Badge></div>
      <h3 className="mt-5 font-medium">{c.title}</h3>
      <p className="mt-1 flex-1 text-sm text-ink-2">{c.description || `${c.topics.length} topics from the course material.`}</p>
      <div className="mt-5 flex items-center gap-3 text-sm text-ink-2"><Progress value={c.progress} label={`${c.title} progress`} className="flex-1" />{c.progress}%</div>
      <LinkButton to={`/courses/${c.id}`} variant={c.started ? 'primary' : 'secondary'} small className="mt-5">{c.started ? 'Continue Learning' : 'Start Learning'}</LinkButton>
    </Card>
  )
}

export function StatusBadge({ link = true }: { link?: boolean }) {
  const { status } = useAuth()
  if (!status) return null
  const { icon: I, cls } = { online: { icon: Cloud, cls: 'bg-mint text-success' }, offline: { icon: CloudOff, cls: 'bg-lavender text-violet' }, unavailable: { icon: WifiOff, cls: 'bg-warning-soft text-warning' } }[status.state]
  const c = cx('inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap', cls)
  const body = <><I size={14} />{status.label}</>
  return link ? <Link to="/settings" title={status.detail} className={c}>{body}</Link> : <span title={status.detail} className={c}>{body}</span>
}

export const sourceName = (s: Source) => `${s.file}${s.page ? `, p. ${s.page}` : ''}`
/** "notes.pdf, p. 1, 2" instead of repeating the file for each page */
export function groupSources(items: Source[]) {
  const files = new Map<string, Set<number>>()
  for (const s of items) { const f = files.get(s.file) ?? new Set(); if (s.page) f.add(s.page); files.set(s.file, f) }
  return [...files].map(([f, p]) => (p.size ? `${f}, p. ${[...p].sort((a, b) => a - b).join(', ')}` : f))
}
export function Sources({ items, label = 'Sources' }: { items: (Source | null)[]; label?: string }) {
  const seen = [...new Map(items.filter((s): s is Source => !!s).map((s) => [sourceName(s), s])).values()]
  if (!seen.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
      <span className="font-medium">{label}</span>
      {seen.map((s) => <span key={sourceName(s)} title={s.heading} className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1"><FileText size={12} />{sourceName(s)}</span>)}
    </div>
  )
}

export const LEVELS: { value: Level; label: string }[] = [{ value: 'beginner', label: 'Beginner' }, { value: 'intermediate', label: 'Intermediate' }, { value: 'exam', label: 'Exam' }]
export const levelName = (l: string) => LEVELS.find((x) => x.value === l)?.label ?? l
export const madeBy = (m: { provider: string; name: string }) => (m.provider === 'gemini' ? `Gemini (${m.name})` : m.provider === 'ollama' ? `Local model (${m.name})` : 'Built-in offline tutor')
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export function ago(iso: string) {
  const m = Math.round((Date.now() - +new Date(iso)) / 60000)
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
export const scoreTone = (s: number) => (s >= 75 ? 'green' : s >= 50 ? 'amber' : 'red') as 'green' | 'amber' | 'red'
