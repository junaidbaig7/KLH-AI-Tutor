import { Check, MessageCircleQuestion, Play, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ago, CourseIcon, LEVELS, levelName } from '../components/common'
import { Badge, Button, Card, Choice, cx, ErrorBox, Input, LinkButton, Notice, Progress, SectionTitle, Spinner } from '../components/ui'
import { useLoad } from '../hooks/useLoad'
import { api, message } from '../services/api'
import type { CourseDetail, Lesson, Level } from '../types'

export default function CoursePage() {
  const { id } = useParams()
  const { data: c, error, reload } = useLoad<CourseDetail>(`/api/courses/${id}`)
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!c || c.id !== id) return <Spinner />
  return <Setup key={c.id} c={c} />
}

function Setup({ c }: { c: CourseDetail }) {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const asked = params.get('topic') ?? ''
  const [topic, setTopic] = useState(c.topics.includes(asked) ? asked : asked ? '' : c.topics[0] ?? '')
  const [own, setOwn] = useState(c.topics.includes(asked) ? '' : asked)
  const [level, setLevel] = useState<Level>('beginner')
  const [duration, setDuration] = useState(5)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chosen = own.trim() || topic
  const saved = c.lessons.find((l) => l.topic.toLowerCase() === chosen.toLowerCase() && l.level === level && l.duration === duration)
  async function build() {
    setBusy(true)
    setError('')
    try { nav(`/learn/${(await api.post<Lesson>('/api/lessons/generate', { course_id: c.id, topic: chosen, level, duration })).lesson_id}`) } catch (e) { setError(message(e)); setBusy(false) }
  }
  return (
    <>
      <header className="mb-8 flex flex-wrap items-start gap-5">
        <CourseIcon icon={c.icon} color={c.color} className="size-14!" size={26} />
        <div className="min-w-0 flex-1"><p className="text-sm text-ink-2">{c.cluster}{c.audience && ` | ${c.audience}`}</p><h1 className="text-[28px] leading-tight font-semibold">{c.title}</h1><p className="mt-1.5 max-w-2xl text-ink-2">{c.description}</p></div>
        <LinkButton to={`/ask?course=${c.id}`} variant="secondary" icon={MessageCircleQuestion}>Ask this course</LinkButton>
      </header>
      {c.notice && <div className="mb-6"><Notice>{c.notice}</Notice></div>}
      <div className="grid items-start gap-8 lg:grid-cols-[1.6fr_1fr]">
        <Card className="p-6 sm:p-8">
          <h2 className="text-lg font-medium">Build a lesson</h2>
          <fieldset className="mt-6"><legend className="mb-2 text-sm font-medium">Topic</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {c.topics.map((t) => { const on = !own.trim() && topic === t; return (
                <button key={t} type="button" aria-pressed={on} onClick={() => { setTopic(t); setOwn('') }} className={cx('flex min-h-12 items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-left transition-colors', on ? 'border-primary bg-primary-soft text-info' : 'border-line hover:border-disabled hover:bg-bg')}>{t}{on && <Check size={17} className="shrink-0" />}</button>) })}
            </div>
            <Input className="mt-3" aria-label="Or name your own topic" placeholder="Or name any topic from the notes, for example “backpropagation”" maxLength={160} value={own} onChange={(e) => setOwn(e.target.value)} />
          </fieldset>
          <div className="mt-6 grid gap-6 sm:grid-cols-[1.6fr_1fr]">
            <div><p className="mb-2 text-sm font-medium">Level</p><Choice label="Level" value={level} options={LEVELS} onChange={setLevel} /></div>
            <div><p className="mb-2 text-sm font-medium">Length</p><Choice label="Length" value={duration} options={[{ value: 5, label: 'Short' }, { value: 10, label: 'Longer' }]} onChange={setDuration} /></div>
          </div>
          {error && <div className="mt-6"><ErrorBox text={error} /></div>}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {saved ? <><LinkButton to={`/learn/${saved.id}`} icon={Play}>Play the saved lesson</LinkButton><Button variant="secondary" icon={Sparkles} loading={busy} onClick={build}>Build a new one</Button></> : <Button icon={Sparkles} loading={busy} disabled={chosen.length < 2} onClick={build}>Build my lesson</Button>}
          </div>
        </Card>
        <div className="space-y-8">
          <section>
            <SectionTitle>Lessons ready to play</SectionTitle>
            {c.lessons.length ? <Card className="divide-y divide-line">{c.lessons.slice(0, 6).map((l) => (
              <Link key={l.id} to={`/learn/${l.id}`} className="flex items-center gap-3 px-5 py-3.5 first:rounded-t-2xl last:rounded-b-2xl hover:bg-bg"><Play size={16} className="shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.title}</span><span className="text-sm text-ink-2">{levelName(l.level)}, {l.slides} slides, {ago(l.created_at)}</span></span>{l.status === 'published' ? <Badge tone="blue">Published</Badge> : <Badge>Yours</Badge>}</Link>))}</Card>
              : <p className="text-sm text-ink-2">Build the first lesson for this course.</p>}
          </section>
          <section>
            <SectionTitle>Progress</SectionTitle>
            <div className="flex items-center gap-3 text-sm text-ink-2"><Progress value={c.progress} label="Course progress" className="flex-1" />{c.progress}%</div>
          </section>
          <section>
            <SectionTitle>Course material</SectionTitle>
            <ul className="space-y-2 text-sm text-ink-2">{c.sources.map((s) => <li key={s.filename}><span className="text-ink">{s.filename}</span>{s.pages > 0 && `, ${s.pages} pages`}{s.licence && <span className="block text-xs">{s.licence}</span>}</li>)}</ul>
          </section>
        </div>
      </div>
    </>
  )
}
