import { BookOpen, Check, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LEVELS, levelName, madeBy, Sources } from '../components/common'
import { CoursePicker } from '../components/CoursePicker'
import { Robot } from '../components/Robot'
import { Points, ScoreRing } from '../components/ScoreView'
import { Button, Card, Choice, cx, Empty, ErrorBox, Field, LinkButton, PageHeader, Progress, Select, Spinner } from '../components/ui'
import { VoiceAnswer } from '../components/VoiceAnswer'
import { useLoad } from '../hooks/useLoad'
import { api, message } from '../services/api'
import { Speaker } from '../services/speech'
import type { Course, Envelope, Level, Score, Source } from '../types'

interface Quiz { quiz_id: string; topic: string; difficulty: Level; kind: 'mcq' | 'viva'; questions: { question: string; options: string[] | null }[] }
interface Marked { score: number; correct: number; total: number; difficulty: Level; next_difficulty: Level; questions: { question: string; options: string[]; answer: number; chosen: number | null; is_correct: boolean; explanation: string; source: Source | null }[] }

export default function Practice() {
  const { data, error, reload } = useLoad<Course[]>('/api/courses')
  const [params] = useSearchParams()
  const [cid, setCid] = useState(params.get('course') ?? '')
  const [topic, setTopic] = useState(params.get('topic') ?? '')
  const [level, setLevel] = useState<Level>('beginner')
  const [count, setCount] = useState(5)
  const [kind, setKind] = useState<'mcq' | 'viva'>('mcq')
  const [quiz, setQuiz] = useState<Envelope<Quiz> | null>(null)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  const c = data.find((x) => x.id === cid) ?? data[0]
  if (!c) return <Empty icon={BookOpen} title="No courses yet" text="Quizzes are available when a course is published." />
  const topics = topic && !c.topics.includes(topic) && c.id === params.get('course') ? [topic, ...c.topics] : c.topics
  const chosen = topics.includes(topic) ? topic : topics[0] ?? c.title

  async function start(lv = level) {
    setLevel(lv)
    setBusy(true)
    setFail('')
    try { setQuiz(await api.post('/api/quizzes/generate', { course_id: c.id, topic: chosen, difficulty: lv, count, kind })); window.scrollTo(0, 0) } catch (e) { setFail(message(e)); setQuiz(null) } finally { setBusy(false) }
  }
  if (quiz) {
    const p = { quiz, course: c, again: start, exit: () => setQuiz(null), busy }
    return quiz.result.kind === 'viva' ? <Viva key={quiz.result.quiz_id} {...p} /> : <Mcq key={quiz.result.quiz_id} {...p} />
  }
  return (
    <>
      <PageHeader title="Quiz and viva" text="Questions come from the course material. Your next set gets harder or easier with your score." />
      <div className="grid items-center gap-10 lg:grid-cols-[1.5fr_1fr]">
        <Card className="space-y-6 p-6 sm:p-8">
          <Choice label="Type of practice" value={kind} onChange={setKind} options={[{ value: 'mcq', label: 'Multiple choice' }, { value: 'viva', label: 'Spoken viva' }]} />
          <div className="grid gap-5 sm:grid-cols-2">
            <CoursePicker courses={data} value={c.id} onChange={(id) => { setCid(id); setTopic('') }} />
            <Field label="Topic">{(id) => <Select id={id} value={chosen} onChange={(e) => setTopic(e.target.value)}>{topics.map((t) => <option key={t}>{t}</option>)}</Select>}</Field>
          </div>
          <div><p className="mb-2 text-sm font-medium">Difficulty</p><Choice label="Difficulty" value={level} onChange={setLevel} options={LEVELS} /></div>
          {kind === 'mcq' ? <div><p className="mb-2 text-sm font-medium">Questions</p><Choice label="Number of questions" value={count} onChange={setCount} options={[5, 8, 10].map((n) => ({ value: n, label: String(n) }))} /></div>
            : <p className="text-sm text-ink-2">Up to five questions, each with one follow-up. Answer by voice or by typing.</p>}
          {fail && <ErrorBox text={fail} />}
          <Button loading={busy} onClick={() => start()}>{kind === 'mcq' ? 'Start quiz' : 'Start viva'}</Button>
        </Card>
        <Robot mood={busy ? 'thinking' : 'idle'} className="mx-auto hidden w-52 lg:block" />
      </div>
    </>
  )
}

interface Props { quiz: Envelope<Quiz>; course: Course; again: (l: Level) => void; exit: () => void; busy: boolean }

function After({ next, from, again, exit, busy, courseId, topic }: { next: Level; from: Level; again: (l: Level) => void; exit: () => void; busy: boolean; courseId: string; topic: string }) {
  const i = (l: Level) => LEVELS.findIndex((x) => x.value === l)
  const label = i(next) > i(from) ? `Move up to ${levelName(next)}` : i(next) < i(from) ? `Step back to ${levelName(next)}` : `Try another ${levelName(next)} set`
  return <div className="flex flex-wrap gap-3"><Button loading={busy} onClick={() => again(next)}>{label}</Button><LinkButton variant="secondary" to={`/courses/${courseId}?topic=${encodeURIComponent(topic)}`}>Study this topic</LinkButton><Button variant="ghost" onClick={exit}>Change topic</Button></div>
}

function Mcq({ quiz, course, again, exit, busy }: Props) {
  const q = quiz.result
  const [ans, setAns] = useState<(number | null)[]>(() => q.questions.map(() => null))
  const [out, setOut] = useState<Marked | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const done = ans.filter((a) => a !== null).length
  async function submit() {
    setSending(true)
    setError('')
    try { setOut((await api.post<Envelope<Marked>>(`/api/quizzes/${q.quiz_id}/submit`, { answers: ans })).result); window.scrollTo({ top: 0, behavior: 'smooth' }) } catch (e) { setError(message(e)) } finally { setSending(false) }
  }
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={q.topic} text={`${course.title} | ${levelName(q.difficulty)} quiz`} action={!out && <Button variant="ghost" small onClick={exit}>Leave quiz</Button>} />
      {out && (
        <Card className="mb-8 flex flex-col items-center gap-6 p-6 text-center sm:flex-row sm:p-8 sm:text-left">
          <Robot mood={out.score >= 50 ? 'celebrating' : 'idle'} className="w-24 shrink-0" />
          <div className="flex-1"><h2 className="text-xl font-semibold">{out.correct} of {out.total} correct</h2><p className="mt-1 mb-5 text-ink-2">{out.score >= 80 ? 'Strong result. You are ready for harder questions.' : out.score >= 50 ? 'Good work. Read the explanations, then try again.' : 'Go over the lesson once more, then try again.'}</p>
            <After next={out.next_difficulty} from={out.difficulty} again={again} exit={exit} busy={busy} courseId={course.id} topic={q.topic} /></div>
          <ScoreRing value={out.score} />
        </Card>
      )}
      <ol className="space-y-5">
        {q.questions.map((x, i) => {
          const m = out?.questions[i]
          return (
            <li key={i}><Card className="p-6">
              <fieldset disabled={!!out}>
                <legend className="mb-4 font-medium"><span className="mr-2 text-ink-2">{i + 1}.</span>{x.question}</legend>
                <div className="space-y-2">
                  {x.options!.map((o, k) => {
                    const right = m?.answer === k, wrong = !!m && m.chosen === k && !right
                    return (
                      <label key={k} className={cx('flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary', !m && 'cursor-pointer', right ? 'border-success/40 bg-mint/60' : wrong ? 'border-error/30 bg-error-soft' : ans[i] === k ? 'border-primary bg-primary-soft' : 'border-line', !m && ans[i] !== k && 'hover:bg-bg')}>
                        <input type="radio" name={`q${i}`} className="sr-only" checked={ans[i] === k} onChange={() => setAns(ans.map((a, j) => (j === i ? k : a)))} />
                        <span className={cx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border', right ? 'border-success bg-success text-white' : wrong ? 'border-error bg-error text-white' : ans[i] === k ? 'border-primary bg-primary' : 'border-disabled')}>{right ? <Check size={13} /> : wrong ? <X size={13} /> : ans[i] === k && <span className="size-2 rounded-full bg-white" />}</span>
                        <span>{o}{right && <span className="sr-only"> (correct answer)</span>}{wrong && <span className="sr-only"> (your answer, incorrect)</span>}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
              {m && <div className="mt-4 space-y-3 text-sm"><p className="text-ink-2">{m.chosen === null && 'You did not answer this question. '}{m.explanation}</p><Sources items={[m.source]} label="Source" /></div>}
            </Card></li>
          )
        })}
      </ol>
      {!out && (
        <div className="sticky bottom-4 mt-6 rounded-2xl border border-line bg-card p-4 shadow-soft">
          {error && <div className="mb-3"><ErrorBox text={error} /></div>}
          <div className="flex items-center gap-4"><Progress value={(done / ans.length) * 100} label="Questions answered" className="flex-1" /><span className="text-sm text-ink-2">{done} of {ans.length}</span><Button disabled={done < ans.length} loading={sending} onClick={submit}>Check answers</Button></div>
        </div>
      )}
      <p className="mt-6 text-xs text-ink-2">{quiz.model.provider === 'local' ? 'Questions from the course question bank and sources.' : `Questions written by ${madeBy(quiz.model)} from the course sources.`}</p>
    </div>
  )
}

type VivaOut = Score & { asked: number; total: number; awaiting_follow_up: boolean; finished: boolean; final_score?: number; next_difficulty?: Level; answers?: { question: string; score: number }[] }

function Viva({ quiz, course, again, exit, busy }: Props) {
  const q = quiz.result
  const [i, setI] = useState(0)
  const [text, setText] = useState('')
  const [follow, setFollow] = useState('')
  const [last, setLast] = useState<VivaOut | null>(null)
  const [src, setSrc] = useState<Source[]>([])
  const [sending, setSending] = useState(false)
  const [talking, setTalking] = useState(false)
  const [error, setError] = useState('')
  const speaker = useMemo(() => new Speaker(), [])
  const prompt = follow || q.questions[i].question
  const reviewing = !!last && !last.awaiting_follow_up
  useEffect(() => {
    if (reviewing) return
    setTalking(true)
    speaker.speak(prompt, { rate: 1 }).then((ok) => ok && setTalking(false))
    return () => speaker.stop()
  }, [prompt, reviewing, speaker])
  async function send() {
    speaker.stop()
    setTalking(false)
    setSending(true)
    setError('')
    try {
      const r = await api.post<Envelope<VivaOut>>(`/api/quizzes/${q.quiz_id}/viva-answer`, { answer: text })
      setLast(r.result)
      setSrc(r.sources)
      setText('')
      setFollow(r.result.awaiting_follow_up ? r.result.follow_up : '')
    } catch (e) { setError(message(e)) } finally { setSending(false) }
  }
  const nextQ = () => { setLast(null); setI(i + 1) }
  if (last?.finished) return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Viva complete" text={`${course.title} | ${q.topic}`} />
      <Card className="flex flex-col items-center gap-6 p-8 sm:flex-row"><Robot mood={last.final_score! >= 50 ? 'celebrating' : 'idle'} className="w-28" /><div className="flex-1"><After next={last.next_difficulty!} from={q.difficulty} again={again} exit={exit} busy={busy} courseId={course.id} topic={q.topic} /></div><ScoreRing value={last.final_score!} size={104} /></Card>
      <Card className="mt-6 divide-y divide-line">{last.answers!.map((a, k) => <div key={k} className="flex justify-between gap-4 px-6 py-4"><span>{a.question}</span><span className="font-medium whitespace-nowrap">{a.score} / 10</span></div>)}</Card>
    </div>
  )
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-4"><Progress value={((i + (reviewing ? 1 : 0)) / q.questions.length) * 100} label="Viva progress" className="flex-1" /><span className="text-sm text-ink-2">Question {i + 1} of {q.questions.length}</span><Button small variant="ghost" onClick={exit}>Leave viva</Button></div>
      <div className="flex flex-col items-center text-center"><Robot mood={sending ? 'thinking' : talking ? 'speaking' : 'idle'} className="w-32" />{follow && <p className="mt-3 text-sm text-violet">Follow-up</p>}<h1 className="mt-2 mb-6 text-xl font-medium">{prompt}</h1></div>
      <Card className="p-6">
        {reviewing ? (
          <div className="space-y-5"><div className="flex items-center gap-4"><ScoreRing value={last.score ?? 0} max={10} size={72} /><p>{last.feedback}</p></div><Points score={last} /><Sources items={src} /><Button onClick={nextQ}>Next question</Button></div>
        ) : (
          <><VoiceAnswer key={prompt} value={text} onChange={setText} disabled={sending} />{error && <div className="mt-4"><ErrorBox text={error} /></div>}<div className="mt-5 flex justify-end"><Button loading={sending} onClick={send}>{text.trim() ? 'Submit answer' : 'I do not know'}</Button></div></>
        )}
      </Card>
    </div>
  )
}
