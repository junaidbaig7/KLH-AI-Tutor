import { ArrowLeft, Captions, CaptionsOff, Check, ChevronLeft, ChevronRight, Download, Ear, Hand, Pause, Pencil, Play, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AskPanel } from '../components/AskPanel'
import { clock, levelName, madeBy, Sources, StatusBadge } from '../components/common'
import { Robot, type Mood } from '../components/Robot'
import { Points, ScoreRing } from '../components/ScoreView'
import { SlideView } from '../components/SlideView'
import { Button, Card, cx, ErrorBox, IconButton, LinkButton, Progress, Spinner } from '../components/ui'
import { VoiceAnswer } from '../components/VoiceAnswer'
import { useAuth, useToast } from '../context'
import { useLoad } from '../hooks/useLoad'
import { useNarration } from '../hooks/useNarration'
import { useSpeechInput } from '../hooks/useSpeechInput'
import { api, download, message } from '../services/api'
import { Speaker } from '../services/speech'
import type { Course, Envelope, Lesson, NextStep, Score, Source } from '../types'

export default function Teach() {
  const { id } = useParams()
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { setError(''); return api.get<Lesson>(`/api/lessons/${id}`).then(setLesson, (e) => setError(message(e))) }, [id])
  useEffect(() => { setLesson(null); load() }, [load])
  const waiting = lesson?.status === 'generating' || lesson?.audio_status === 'recording'
  useEffect(() => { if (!waiting) return; const t = setInterval(load, 900); return () => clearInterval(t) }, [waiting, load])

  if (error && !lesson) return <div className="mx-auto max-w-lg space-y-4 p-8"><ErrorBox text={error} retry={load} /><LinkButton to="/courses" variant="secondary">Back to courses</LinkButton></div>
  if (!lesson) return <Spinner label="Opening the lesson" />
  if (lesson.status === 'generating' || lesson.status === 'failed') return <Building lesson={lesson} />
  return <Player key={lesson.lesson_id} lesson={lesson} reload={load} />
}

function Building({ lesson: l }: { lesson: Lesson }) {
  const failed = l.status === 'failed'
  const steps = [['Find the notes', 10], ['Plan the lesson', 25], ['Write the slides', 35], ['Check and save', 75]] as const
  const now = l.progress >= 92 ? 3 : steps.filter(([, p]) => l.progress >= p).length - 1
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-10 text-center">
      <Robot mood={failed ? 'idle' : 'thinking'} className="w-40" />
      <h1 className="mt-6 text-2xl font-semibold">{failed ? 'This lesson could not be built' : `Preparing “${l.topic}”`}</h1>
      {failed ? (
        <><p className="mt-2 text-ink-2">{l.error}</p><LinkButton to={`/courses/${l.course_id}`} className="mt-6">Choose another topic</LinkButton></>
      ) : (
        <>
          <p className="mt-2 text-ink-2" role="status">{l.stage}</p>
          <Progress value={l.progress} label="Lesson progress" className="mt-6 w-full" />
          <ol className="mt-6 w-full space-y-3 text-left text-sm">
            {steps.map(([t], i) => (
              <li key={t} className={cx('flex items-center gap-3', i > now ? 'text-muted' : 'text-ink')}>
                <span className={cx('grid size-6 place-items-center rounded-full', i < now ? 'bg-mint text-success' : i === now ? 'bg-primary-light' : 'bg-surface')}>{i < now ? <Check size={14} /> : <span className={cx('size-2 rounded-full', i === now ? 'robot-dot bg-primary' : 'bg-disabled')} />}</span>{t}
              </li>
            ))}
          </ol>
          <p className="mt-6 text-sm text-ink-2">With the local model this can take about a minute.</p>
        </>
      )}
    </main>
  )
}

function Player({ lesson, reload }: { lesson: Lesson; reload: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const { status } = useAuth()
  const { data: courses } = useLoad<Course[]>('/api/courses')
  const [rate, setRate] = useState(1)
  const [captions, setCaptions] = useState(true)
  const [voice, setVoice] = useState<'browser' | 'recorded'>('browser')
  const [asking, setAsking] = useState(false)
  const [askMood, setAskMood] = useState<Mood>('idle')
  const [view, setView] = useState<'lesson' | 'check'>('lesson')
  const [saving, setSaving] = useState(false)
  const [theme, setTheme] = useState('light')
  const [handsFree, setHandsFree] = useState(false)
  const resumeAfter = useRef(false)
  const saveTimer = useRef(0)

  const n = useNarration({
    slides: lesson.slides, rate, recorded: voice === 'recorded' && lesson.audio_status === 'ready',
    onMove: (slide, segment) => { clearTimeout(saveTimer.current); saveTimer.current = window.setTimeout(() => { api.post(`/api/lessons/${lesson.lesson_id}/position`, { slide, segment }).catch(() => {}) }, 400) },
    onEnd: () => setView('check'),
  })
  const slide = lesson.slides[n.slide], seg = slide.segments[n.segment]

  useEffect(() => {
    const p = lesson.position
    if (p && !p.completed) n.restore(Math.min(p.slide, lesson.slides.length - 1), Math.min(p.segment, lesson.slides[Math.min(p.slide, lesson.slides.length - 1)].segments.length - 1))
    api.post(`/api/lessons/${lesson.lesson_id}/position`, { slide: p?.completed ? 0 : p?.slide ?? 0, segment: p?.completed ? 0 : p?.segment ?? 0 }).catch(() => {})
  }, [])

  const raiseHand = useCallback(() => { resumeAfter.current = n.state === 'playing'; n.pause(); setAsking(true) }, [n.state, n.pause])
  const closeAsk = (resume: boolean) => { setAsking(false); setAskMood('idle'); if (resume) n.resume() }
  const toggle = () => (n.state === 'playing' ? n.pause() : n.resume())

  // Hands-free: say "I have a question"
  const ears = useSpeechInput((t) => { if (/\b(i have a question|raise (my )?hand|excuse me)\b/i.test(t)) { ears.stop(); raiseHand() } }, true)
  useEffect(() => {
    if (handsFree && !asking && view === 'lesson' && !ears.listening && !ears.error) { const t = setTimeout(ears.start, 400); return () => clearTimeout(t) }
    if ((!handsFree || asking || view !== 'lesson') && ears.listening) ears.stop()
  }, [handsFree, asking, view, ears.listening, ears.error, ears.start, ears.stop])
  useEffect(() => { if (ears.error && !ears.error.startsWith('Nothing')) { setHandsFree(false); toast(ears.error, 'error') } }, [ears.error, toast])

  useEffect(() => {
    if (view !== 'lesson' || asking) return
    const f = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,button,a') && e.key === ' ') return
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      if (e.key === ' ') { e.preventDefault(); toggle() }
      if (e.key === 'ArrowRight') n.goTo(n.slide + 1)
      if (e.key === 'ArrowLeft') n.goTo(n.slide - 1)
      if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey) raiseHand()
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })

  async function changeVoice(v: 'browser' | 'recorded') {
    setVoice(v)
    if (v === 'recorded' && lesson.audio_status !== 'ready') {
      try { await api.post(`/api/lessons/${lesson.lesson_id}/audio`); reload(); toast('Recording the voice clips. The browser voice is used until they are ready.', 'info') }
      catch (e) { setVoice('browser'); toast(message(e), 'error') }
    }
  }
  async function save() {
    setSaving(true)
    try { await download(`${lesson.pptx_url}?theme=${theme}`, 'lesson.pptx'); toast('PowerPoint downloaded.') } catch (e) { toast(message(e), 'error') } finally { setSaving(false) }
  }

  const mood: Mood = asking ? askMood : n.state === 'playing' ? 'speaking' : n.state === 'ended' ? 'celebrating' : 'idle'
  const bubble = asking ? { idle: 'What would you like to ask?', listening: 'I am listening.', thinking: 'Let me check the notes.', speaking: 'Here is what the notes say.', celebrating: '' }[askMood]
    : n.state === 'playing' ? (seg.kind === 'example' ? 'Here is an example.' : seg.kind === 'takeaway' ? 'Remember this point.' : slide.title) : n.state === 'paused' ? 'Paused. Press play to continue.' : 'Press play when you are ready.'

  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-card px-4 py-2.5">
        <IconButton label="Back to the course" icon={ArrowLeft} onClick={() => nav(`/courses/${lesson.course_id}`)} />
        <div className="min-w-0 flex-1">
          <select aria-label="Switch course" value={lesson.course_id} onChange={(e) => nav(`/courses/${e.target.value}`)} className="-ml-1 max-w-full truncate rounded-md px-1 text-xs text-ink-2 hover:bg-surface">
            {(courses?.some((c) => c.id === lesson.course_id) ? courses : [{ id: lesson.course_id, title: lesson.course }]).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <h1 className="truncate font-medium">{lesson.title} <span className="font-normal text-ink-2">| {levelName(lesson.level)}</span></h1>
        </div>
        <div className="hidden items-center gap-3 text-sm text-ink-2 sm:flex"><Progress value={((n.slide + (view === 'check' ? 1 : 0)) / lesson.slides.length) * 100} label="Lesson progress" className="w-32" />Slide {n.slide + 1} of {lesson.slides.length}</div>
        {lesson.can_edit && <LinkButton to={`/faculty/lessons/${lesson.lesson_id}`} small variant="secondary" icon={Pencil}>Edit</LinkButton>}
        <StatusBadge />
      </header>

      {view === 'check' ? <ClosingCheck lesson={lesson} rate={rate} back={() => { setView('lesson'); n.goTo(0, 0, false) }} /> : (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 sm:p-6">
              <div className="m-auto w-full" style={{ maxWidth: 'min(1060px, max(560px, calc((100vh - 290px) * 1.72)))' }}>
                <SlideView slide={slide} total={lesson.slides.length} course={lesson.course} topic={lesson.topic} notice={lesson.notice} active={seg} speaking={n.state === 'playing' || n.state === 'paused'} onPick={(g) => n.goTo(n.slide, g, true)} />
              </div>
            </div>
            <div className="border-t border-line bg-card">
              {captions && (
                <p className="mx-auto flex min-h-[4.25rem] max-w-4xl items-center justify-center px-6 py-2.5 text-center text-[15px] text-ink-2" aria-live="off" data-testid="caption">
                  {n.state === 'idle' ? 'Captions appear here while the tutor speaks.' : seg.text}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 border-t border-line px-4 py-3 sm:justify-between">
                <div className="flex items-center gap-1">
                  <IconButton label="Previous slide" icon={ChevronLeft} disabled={n.slide === 0} onClick={() => n.goTo(n.slide - 1)} />
                  <button onClick={toggle} aria-label={n.state === 'playing' ? 'Pause' : 'Play'} className="grid size-12 place-items-center rounded-full bg-primary text-white transition-colors hover:bg-primary-hover">{n.state === 'playing' ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}</button>
                  <IconButton label="Next slide" icon={ChevronRight} disabled={n.slide === lesson.slides.length - 1} onClick={() => n.goTo(n.slide + 1)} />
                  <IconButton label="Replay this slide" icon={RotateCcw} onClick={() => n.goTo(n.slide, 0, true)} />
                  <span className="ml-1 text-sm text-ink-2 tabular-nums">{clock(n.elapsed)} / {clock(lesson.total_duration_s)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <select aria-label="Speed" value={rate} onChange={(e) => setRate(+e.target.value)} className="h-10 rounded-[10px] border border-line bg-card px-2 text-sm">{[0.75, 1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r}x</option>)}</select>
                  <IconButton label={captions ? 'Hide captions' : 'Show captions'} aria-pressed={captions} icon={captions ? Captions : CaptionsOff} onClick={() => setCaptions(!captions)} />
                  {ears.supported && <IconButton label={handsFree ? 'Stop listening for “I have a question”' : 'Listen for “I have a question”'} aria-pressed={handsFree} icon={Ear} className={handsFree ? 'bg-lavender text-violet' : ''} onClick={() => setHandsFree(!handsFree)} />}
                  <Button icon={Hand} onClick={raiseHand}>Raise hand</Button>
                </div>
              </div>
            </div>
          </div>

          <aside className="flex shrink-0 flex-col gap-5 overflow-y-auto border-t border-line bg-card p-5 lg:w-72 lg:border-t-0 lg:border-l">
            <div className="flex flex-col items-center">
              <p className="mb-1 max-w-full rounded-xl bg-primary-soft px-3.5 py-2 text-center text-sm">{bubble}</p>
              <Robot mood={mood} className="w-36" />
            </div>
            <nav aria-label="Lesson outline">
              <h2 className="mb-2 text-sm font-medium">Lesson outline</h2>
              <ol className="space-y-0.5 text-sm">
                {lesson.slides.map((s, i) => (
                  <li key={i}><button onClick={() => n.goTo(i)} aria-current={i === n.slide ? 'step' : undefined} className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors', i === n.slide ? 'bg-primary-soft font-medium text-info' : 'text-ink-2 hover:bg-surface')}>
                    <span className="w-4 shrink-0 text-xs">{i < n.slide ? <Check size={14} className="text-success" /> : i + 1}</span><span className="truncate">{s.title}</span>
                  </button></li>
                ))}
                <li><button onClick={() => { n.pause(); setView('check') }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-ink-2 hover:bg-surface"><span className="w-4 text-xs">{lesson.slides.length + 1}</span>Quick check (3 questions)</button></li>
              </ol>
            </nav>
            <div className="mt-auto space-y-3 border-t border-line pt-4 text-sm">
              <label className="block"><span className="mb-1 block font-medium">Voice</span>
                <select value={voice} onChange={(e) => changeVoice(e.target.value as 'browser')} className="h-10 w-full rounded-[10px] border border-line bg-card px-2">
                  <option value="browser">Browser voice</option>{status?.recorded_voice && <option value="recorded">Recorded voice (Indian English)</option>}
                </select>
              </label>
              {voice === 'recorded' && lesson.audio_status === 'recording' && <p className="text-ink-2" role="status">Recording clips…</p>}
              {voice === 'recorded' && lesson.audio_status === 'failed' && <p className="text-warning">The clips could not be recorded, so the browser voice is used.</p>}
              {n.silent && <p className="text-warning">No voice is available in this browser, so captions play with natural timing.</p>}
              <label className="block"><span className="mb-1 block font-medium">PowerPoint</span>
                <select value={theme} onChange={(e) => setTheme(e.target.value)} className="h-10 w-full rounded-[10px] border border-line bg-card px-2"><option value="light">Light theme</option><option value="klh">KLH maroon and navy</option></select>
              </label>
              <Button small variant="secondary" icon={Download} loading={saving} onClick={save} className="w-full">Download .pptx</Button>
              <p className="text-xs text-ink-2">Written by {madeBy(lesson.model)} from the course sources.</p>
            </div>
          </aside>

          {asking && (
            <section aria-label="Ask the tutor" className="absolute inset-y-0 right-0 z-20 flex w-full max-w-md animate-slide-in flex-col border-l border-line bg-card shadow-soft">
              <div className="flex items-center gap-3 border-b border-line py-2 pr-2 pl-4">
                <Robot mood={askMood} className="w-11" />
                <div className="flex-1"><h2 className="font-medium">Ask the tutor</h2><p className="text-xs text-ink-2">Lesson paused on slide {n.slide + 1}</p></div>
                <IconButton label="Close and stay paused" icon={X} onClick={() => closeAsk(false)} />
              </div>
              <AskPanel className="flex-1" courseId={lesson.course_id} lessonId={lesson.lesson_id} slide={n.slide} autoListen speakAnswers rate={rate} onMood={setAskMood}
                suggestions={['Can you explain this slide more simply?', 'Can you give me an example?']}
                footer={<div className="px-4 pb-3"><Button className="w-full" variant="secondary" icon={Play} onClick={() => closeAsk(true)}>{resumeAfter.current || n.state === 'paused' ? 'Resume lesson' : 'Start lesson'}</Button></div>} />
            </section>
          )}
        </div>
      )}
    </div>
  )
}

interface CheckResult { score: number; next_steps: NextStep[]; results: (Score & { question: string; answer: string; model_answer: string; source: Source | null })[] }

function ClosingCheck({ lesson, rate, back }: { lesson: Lesson; rate: number; back: () => void }) {
  const [i, setI] = useState(0)
  const [answers, setAnswers] = useState(['', '', ''])
  const [out, setOut] = useState<Envelope<CheckResult> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [talking, setTalking] = useState(false)
  const speaker = useMemo(() => new Speaker(), [])
  const q = lesson.check_questions[i]

  const ask = useCallback(async () => { setTalking(true); if (await speaker.speak(q.question, { rate })) setTalking(false) }, [q.question, rate, speaker])
  useEffect(() => { ask(); return () => speaker.stop() }, [ask, speaker])

  async function finish() {
    speaker.stop()
    setBusy(true)
    setError('')
    try { setOut(await api.post(`/api/lessons/${lesson.lesson_id}/check`, { answers })) } catch (e) { setError(message(e)) } finally { setBusy(false); setTalking(false) }
  }

  if (out) {
    const r = out.result
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-5 py-8">
        <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:text-left">
          <Robot mood="celebrating" className="w-32" />
          <div className="flex-1"><h2 className="text-2xl font-semibold">Lesson complete</h2><p className="mt-1 text-ink-2">Your result is saved in your progress report.</p></div>
          <ScoreRing value={r.score} size={104} />
        </div>
        <div className="mt-8 space-y-4">
          {r.results.map((x, k) => (
            <Card key={k} className="p-6">
              <div className="flex items-start justify-between gap-4"><h3 className="font-medium">{x.question}</h3><span className="font-medium whitespace-nowrap">{x.score} / 10</span></div>
              <p className="mt-2 mb-4 text-sm text-ink-2">{x.feedback}</p>
              <Points score={x} />
              <details className="mt-4 text-sm"><summary className="w-fit text-info">Show the model answer</summary><p className="mt-2 text-ink-2">{x.model_answer}</p></details>
              <div className="mt-3"><Sources items={[x.source]} label="Source" /></div>
            </Card>
          ))}
        </div>
        <h3 className="mt-8 mb-3 font-medium">What to learn next</h3>
        <div className="space-y-2">
          {r.next_steps.map((s) => <Link key={s.topic} to={`/courses/${lesson.course_id}?topic=${encodeURIComponent(s.topic)}`} className="flex items-center justify-between rounded-xl border border-line bg-card px-4 py-3 hover:border-primary"><span><span className="font-medium">{s.topic}</span><span className="block text-sm text-ink-2">{s.reason}</span></span><ChevronRight size={18} className="text-muted" /></Link>)}
        </div>
        <div className="mt-8 flex flex-wrap gap-3"><LinkButton to={`/practice?course=${lesson.course_id}&topic=${encodeURIComponent(lesson.topic)}`}>Take a quiz on this topic</LinkButton><Button variant="secondary" onClick={back}>Watch again</Button></div>
      </main>
    )
  }
  const last = i === 2
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-8">
      <Robot mood={busy ? 'thinking' : talking ? 'speaking' : 'idle'} className="w-32" />
      <p className="mt-4 text-sm text-ink-2">Quick check, question {i + 1} of 3</p>
      <h2 className="mt-1 mb-6 text-center text-xl font-medium">{q.question}</h2>
      <Card className="w-full p-6">
        <VoiceAnswer key={i} value={answers[i]} disabled={busy} onChange={(v) => setAnswers((a) => a.map((x, k) => (k === i ? v : x)))} />
        {error && <div className="mt-4"><ErrorBox text={error} /></div>}
        <div className="mt-5 flex flex-wrap justify-between gap-3">
          <Button variant="ghost" onClick={() => (i ? setI(i - 1) : back())} disabled={busy}>{i ? 'Previous question' : 'Back to the lesson'}</Button>
          <Button loading={busy} onClick={() => (last ? finish() : setI(i + 1))}>{last ? (answers.some((a) => a.trim()) ? 'Score my answers' : 'Finish without answers') : answers[i].trim() ? 'Next question' : 'Skip this question'}</Button>
        </div>
      </Card>
    </main>
  )
}
