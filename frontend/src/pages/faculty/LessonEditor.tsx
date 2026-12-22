import { AudioLines, Eye, Globe, Plus, Save, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { levelName, sourceName } from '../../components/common'
import { SlideView } from '../../components/SlideView'
import { Badge, Button, Card, cx, ErrorBox, Field, IconButton, Input, LinkButton, PageHeader, Spinner, Textarea } from '../../components/ui'
import { useAuth, useToast } from '../../context'
import { api, message } from '../../services/api'
import type { Lesson, Slide } from '../../types'

export default function LessonEditor() {
  const { id } = useParams()
  const { status } = useAuth()
  const toast = useToast()
  const [l, setL] = useState<Lesson | null>(null)
  const [title, setTitle] = useState('')
  const [slides, setSlides] = useState<Slide[]>([])
  const [k, setK] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const take = useCallback((x: Lesson) => { setL(x); setTitle(x.title); setSlides(x.slides); setDirty(false) }, [])
  useEffect(() => { api.get<Lesson>(`/api/lessons/${id}`).then(take, (e) => setError(message(e))) }, [id, take])
  const recording = l?.audio_status === 'recording'
  useEffect(() => {
    if (!recording) return
    const t = setInterval(() => api.get<Lesson>(`/api/lessons/${id}`).then((x) => { setL(x); if (x.audio_status === 'ready') toast('Voice clips are ready.'); if (x.audio_status === 'failed') toast('The voice clips could not be recorded.', 'error') }, () => {}), 1000)
    return () => clearInterval(t)
  }, [recording, id, toast])
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [dirty])
  if (error && !l) return <ErrorBox text={error} />
  if (!l || !slides.length) return <Spinner />
  if (!l.can_edit) return <ErrorBox text="You can only edit lessons in your own courses." />
  const s = slides[k]
  const edit = (p: Partial<Slide>) => { setSlides(slides.map((x, i) => (i === k ? { ...x, ...p } : x))); setDirty(true) }
  const bullet = (i: number, p: object) => edit({ bullets: s.bullets.map((b, j) => (j === i ? { ...b, ...p } : b)) })
  async function run(name: string, f: () => Promise<void>) { setBusy(name); setError(''); try { await f() } catch (e) { setError(message(e)) } finally { setBusy('') } }
  const saveNow = async () => {
    const empty = slides.findIndex((x) => !x.title.trim() || x.bullets.some((b) => b.text.trim().length < 2 || b.narration.trim().length < 2))
    if (empty >= 0) { setK(empty); throw new Error(`Slide ${empty + 1} has an empty title, point or narration.`) }
    take(await api.put<Lesson>(`/api/faculty/lessons/${id}`, { title, slides: slides.map(({ title, explanation, example, key_takeaway, bullets }) => ({ title, explanation, example, key_takeaway, bullets })) }))
  }
  return (
    <>
      <Link to={`/faculty/courses/${l.course_id}?tab=lessons`} className="text-sm text-ink-2 hover:text-ink">{l.course}</Link>
      <PageHeader title="Edit lesson" text={<span className="flex items-center gap-2">{levelName(l.level)}<Badge tone={l.status === 'published' ? 'green' : 'gray'}>{l.status === 'published' ? 'Published' : 'Draft'}</Badge>{dirty && <Badge tone="amber">Unsaved changes</Badge>}</span>}
        action={<div className="flex flex-wrap gap-2">
          <LinkButton small variant="ghost" icon={Eye} to={`/learn/${id}`}>Preview as student</LinkButton>
          {status?.recorded_voice && <Button small variant="secondary" icon={AudioLines} loading={busy === 'audio' || recording} disabled={dirty} title={dirty ? 'Save first' : 'Only changed lines are recorded again'} onClick={() => run('audio', async () => { await api.post(`/api/lessons/${id}/audio`); setL({ ...l, audio_status: 'recording' }) })}>{l.audio_status === 'ready' ? 'Record voice again' : 'Record voice'}</Button>}
          <Button small variant="secondary" icon={Save} disabled={!dirty} loading={busy === 'save'} onClick={() => run('save', async () => { await saveNow(); toast('Lesson saved.') })}>Save</Button>
          <Button small variant={l.status === 'published' ? 'secondary' : 'primary'} icon={Globe} loading={busy === 'publish'} onClick={() => run('publish', async () => { if (dirty) await saveNow(); const x = await api.post<Lesson>(`/api/lessons/${id}/publish`); take(x); toast(x.status === 'published' ? 'Published. Students can play this lesson now.' : 'The lesson is a draft again.') })}>{l.status === 'published' ? 'Unpublish' : 'Publish'}</Button>
        </div>} />
      {error && <div className="mb-6"><ErrorBox text={error} /></div>}
      <Card className="mb-6 max-w-2xl p-5"><Field label="Lesson title">{(x) => <Input id={x} value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); setDirty(true) }} />}</Field></Card>
      <div className="mb-6 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Slides">{slides.map((x, i) => <button key={i} role="tab" aria-selected={i === k} onClick={() => setK(i)} className={cx('h-9 max-w-52 shrink-0 truncate rounded-lg px-3 text-sm font-medium transition-colors', i === k ? 'bg-primary-light text-info' : 'text-ink-2 hover:bg-surface')}>{i + 1}. {x.title}</button>)}</div>
      <div className="grid items-start gap-8 xl:grid-cols-2">
        <Card className="space-y-5 p-6">
          <Field label="Slide title">{(x) => <Input id={x} value={s.title} maxLength={160} onChange={(e) => edit({ title: e.target.value })} />}</Field>
          <Field label="Introduction (spoken first)">{(x) => <Textarea id={x} rows={2} value={s.explanation} onChange={(e) => edit({ explanation: e.target.value })} />}</Field>
          {s.bullets.map((b, i) => (
            <fieldset key={i} className="rounded-xl border border-line p-4"><legend className="px-1 text-sm font-medium">Point {i + 1}</legend>
              <div className="flex gap-2"><Input aria-label={`Point ${i + 1} text`} value={b.text} maxLength={300} onChange={(e) => bullet(i, { text: e.target.value })} />{s.bullets.length > 3 && i === s.bullets.length - 1 && <IconButton label="Remove this point" icon={Trash2} onClick={() => edit({ bullets: s.bullets.slice(0, -1) })} />}</div>
              <Textarea aria-label={`Point ${i + 1} narration`} rows={3} className="mt-2 text-sm!" value={b.narration} maxLength={1200} onChange={(e) => bullet(i, { narration: e.target.value })} />
              <p className="mt-2 text-xs text-ink-2">{b.source ? `Source: ${sourceName(b.source)}` : 'Added by faculty, no source'}</p></fieldset>))}
          {s.bullets.length < 5 && <Button small variant="ghost" icon={Plus} onClick={() => edit({ bullets: [...s.bullets, { text: '', narration: '', source: null, column: s.columns ? 1 : null }] })}>Add a point</Button>}
          <Field label="Example">{(x) => <Textarea id={x} rows={2} value={s.example} onChange={(e) => edit({ example: e.target.value })} />}</Field>
          <Field label="Key takeaway">{(x) => <Textarea id={x} rows={2} value={s.key_takeaway} maxLength={600} onChange={(e) => edit({ key_takeaway: e.target.value })} />}</Field>
        </Card>
        <div className="xl:sticky xl:top-6"><p className="mb-3 text-sm font-medium">Preview</p><SlideView slide={s} total={slides.length} course={l.course} topic={l.topic} notice={l.notice} /></div>
      </div>
    </>
  )
}
