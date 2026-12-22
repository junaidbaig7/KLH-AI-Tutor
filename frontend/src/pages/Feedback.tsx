import { ImageUp, Mic, PenLine, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CoursePicker } from '../components/CoursePicker'
import { madeBy, Sources } from '../components/common'
import { Points, ScoreRing } from '../components/ScoreView'
import { Button, Card, Choice, Empty, ErrorBox, Field, FileDrop, Input, Notice, PageHeader, Spinner, Textarea } from '../components/ui'
import { VoiceAnswer } from '../components/VoiceAnswer'
import { useLoad } from '../hooks/useLoad'
import { api, message } from '../services/api'
import type { Course, Envelope, Score } from '../types'

type Mode = 'image' | 'audio' | 'text'

export default function Feedback() {
  const { data, error, reload } = useLoad<Course[]>('/api/courses')
  const [cid, setCid] = useState('')
  const [mode, setMode] = useState<Mode>('image')
  const [question, setQuestion] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState<{ f: File; url: string } | null>(null)
  const [read, setRead] = useState<{ note: string; engine: string } | null>(null)
  const [busy, setBusy] = useState<'read' | 'score' | ''>('')
  const [fail, setFail] = useState('')
  const [out, setOut] = useState<Envelope<Score> | null>(null)
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  const c = data.find((x) => x.id === cid) ?? data[0]
  if (!c) return <Empty icon={PenLine} title="No courses yet" text="Feedback is available when a course is published." />

  async function pick([f]: File[]) {
    setFail('')
    setRead(null)
    setOut(null)
    if (!/\.(png|jpe?g)$/i.test(f.name)) return setFail('Upload a PNG, JPG or JPEG image.')
    setFile({ f, url: URL.createObjectURL(f) })
    setBusy('read')
    const form = new FormData()
    form.append('course_id', c.id)
    form.append('image', f)
    try { const r = await api.post<Envelope<{ text: string; note: string; engine: string }>>('/api/answers/read-image', form); setText(r.result.text); setRead(r.result) } catch (e) { setFail(message(e)) } finally { setBusy('') }
  }
  async function score() {
    setFail('')
    if (question.trim().length < 5) return setFail('Enter the question you are answering.')
    if (!text.trim()) return setFail('Enter your answer first.')
    setBusy('score')
    const form = new FormData()
    Object.entries({ course_id: c.id, question, answer_text: text, modality: mode }).forEach(([k, v]) => form.append(k, v))
    try { setOut(await api.post('/api/answers/feedback', form)) } catch (e) { setFail(message(e)) } finally { setBusy('') }
  }
  const r = out?.result
  return (
    <>
      <PageHeader title="Answer feedback" text="Submit a photo of a handwritten answer, speak it, or type it. It is compared with your course notes." />
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <Card className="space-y-6 p-6 sm:p-8">
          <CoursePicker courses={data} value={c.id} onChange={(id) => { setCid(id); setOut(null) }} />
          <Field label="Question you are answering">{(id) => <Input id={id} value={question} maxLength={600} onChange={(e) => setQuestion(e.target.value)} placeholder={`For example: Explain ${c.topics[0] ?? c.title}`} />}</Field>
          <Choice<Mode> label="How to answer" value={mode} onChange={(m) => { setMode(m); setOut(null) }} options={[{ value: 'image', label: 'Photo' }, { value: 'audio', label: 'Voice' }, { value: 'text', label: 'Typed' }]} />
          {mode === 'image' && (file ? (
            <div><div className="relative overflow-hidden rounded-xl border border-line bg-bg"><img src={file.url} alt="Your uploaded answer" className="max-h-72 w-full object-contain" /><Button small variant="secondary" icon={Trash2} className="absolute top-2 right-2" onClick={() => { setFile(null); setRead(null); setText('') }}>Remove</Button></div>
              {busy === 'read' && <p className="mt-3 text-sm text-ink-2" role="status">Reading your handwriting…</p>}{read && <div className="mt-3"><Notice>{read.note}{read.engine !== 'none' && ` Read with ${read.engine}.`}</Notice></div>}</div>
          ) : <FileDrop accept=".png,.jpg,.jpeg" hint="PNG, JPG or JPEG" onFiles={pick} />)}
          {(mode !== 'image' || (file && busy !== 'read')) && <Field label={mode === 'image' ? 'Text from your image (you can correct it)' : 'Your answer'}>{(id) => mode === 'audio' ? <VoiceAnswer id={id} rows={6} value={text} onChange={setText} /> : <Textarea id={id} rows={6} maxLength={6000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>}
          {fail && <ErrorBox text={fail} />}
          <Button loading={busy === 'score'} disabled={busy === 'read'} onClick={score}>Get feedback</Button>
        </Card>
        <div aria-live="polite">
          {!r ? <Empty icon={mode === 'image' ? ImageUp : mode === 'audio' ? Mic : PenLine} title="Your feedback appears here" text="You get a score, the points you covered, what was missing, and how to improve." /> : (
            <Card className="space-y-6 p-6 sm:p-8">
              <div className="flex items-center gap-5">{r.score !== null && <ScoreRing value={r.score} max={10} size={84} />}<p>{r.feedback}</p></div>
              <Points score={r} />
              {r.improvements.length > 0 && <div><h4 className="mb-2 text-sm font-medium">How to improve</h4><ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">{r.improvements.map((x) => <li key={x}>{x}</li>)}</ul></div>}
              <Sources items={out!.sources} />
              {out!.notice && <Notice>{out!.notice}</Notice>}
              {r.score !== null && <p className="text-xs text-ink-2">Scored by {madeBy(out!.model)}. Use this as practice feedback, not as a final mark.</p>}
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
