import { ArrowUp, ChevronDown, Mic, Square, Volume2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSpeechInput } from '../hooks/useSpeechInput'
import { api, message } from '../services/api'
import { Speaker } from '../services/speech'
import type { Answer, Envelope } from '../types'
import { madeBy, sourceName, Sources } from './common'
import type { Mood } from './Robot'
import { Button, cx, IconButton } from './ui'

interface Turn { q: string; a?: Envelope<Answer>; error?: string }

/** Question and answer with citations. Used by Raise hand in a lesson and by the Ask page. */
export function AskPanel({ courseId, lessonId, slide, suggestions = [], autoListen, speakAnswers, rate = 1, onMood, footer, className }: {
  courseId: string; lessonId?: string; slide?: number; suggestions?: string[]; autoListen?: boolean; speakAnswers?: boolean; rate?: number
  onMood?: (m: Mood) => void; footer?: ReactNode; className?: string
}) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [talking, setTalking] = useState(false)
  const speaker = useMemo(() => new Speaker(), [])
  const end = useRef<HTMLDivElement>(null)
  const spoken = useRef(false)
  const alive = useRef(true)
  const mic = useSpeechInput((t, final) => { setText(t); if (final && t) { spoken.current = true; submit(t) } })

  useEffect(() => { onMood?.(busy ? 'thinking' : talking ? 'speaking' : mic.listening ? 'listening' : 'idle') }, [busy, talking, mic.listening, onMood])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [turns, busy])
  useEffect(() => { alive.current = true; if (autoListen) mic.start(); return () => { alive.current = false; speaker.stop() } }, [])

  async function say(a: string) {
    setTalking(true)
    await speaker.speak(a, { rate })
    if (alive.current) setTalking(false)
  }
  async function submit(q: string, general = false) {
    q = q.trim()
    if (q.length < 2 || busy) return
    speaker.stop()
    setBusy(true)
    setText('')
    setTurns((t) => [...t, { q }])
    const set = (x: Partial<Turn>) => setTurns((t) => t.map((y, i) => (i === t.length - 1 ? { ...y, ...x } : y)))
    try {
      const a = await api.post<Envelope<Answer>>('/api/qa/ask', { course_id: courseId, question: q, lesson_id: lessonId, slide, allow_general: general, modality: spoken.current ? 'audio' : 'text' })
      if (!alive.current) return
      set({ a })
      if (speakAnswers) {
        const s = a.sources[0]
        say(`${a.result.answer} ${a.result.example} ${s ? `This is from ${s.file.replace(/\.\w+$/, '').replace(/[_-]/g, ' ')}${s.page ? `, page ${s.page}` : ''}.` : ''}`)
      }
    } catch (e) {
      if (alive.current) set({ error: message(e) })
    } finally {
      spoken.current = false
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className={cx('flex min-h-0 flex-col', className)}>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5" aria-live="polite">
        {!turns.length && (
          <div className="py-4 text-sm text-ink-2">
            <p>{lessonId ? 'Ask about this slide or anything else in the course.' : 'Answers come only from this course’s material, with the source shown.'}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {suggestions.map((s) => <button key={s} onClick={() => submit(s)} className="rounded-lg border border-line bg-card px-3 py-2 text-left text-ink transition-colors hover:border-primary hover:bg-primary-soft">{s}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => {
          const r = t.a?.result
          return (
            <div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-primary-soft px-4 py-2.5">{t.q}</p>
              {!t.a && !t.error && <p className="flex items-center gap-1.5 text-sm text-ink-2" role="status">Checking the course material{[0, 1, 2].map((d) => <span key={d} className="robot-dot size-1.5 rounded-full bg-primary" style={{ animationDelay: `${d * 0.2}s` }} />)}</p>}
              {t.error && <p role="alert" className="text-sm text-error">{t.error}</p>}
              {r && (
                <div className="space-y-3">
                  {r.status === 'general' && <p className="w-fit rounded-md bg-warning-soft px-2 py-1 text-xs font-medium text-warning">General answer, not from your course sources</p>}
                  <p>{r.answer}</p>
                  {r.example && <p className="rounded-xl bg-lavender/55 px-4 py-2.5 text-sm"><span className="font-medium text-violet">Example </span>{r.example}</p>}
                  <Sources items={t.a!.sources} label="Source" />
                  {t.a!.notice && <p className="text-xs text-warning">{t.a!.notice}</p>}
                  {r.status !== 'answered' && r.suggested_topics.length > 0 && <p className="text-sm text-ink-2">Topics this course covers: {r.suggested_topics.join(', ')}</p>}
                  {r.can_ask_general && i === turns.length - 1 && <Button small variant="secondary" onClick={() => submit(t.q, true)} disabled={busy}>Give me a general answer instead</Button>}
                  {r.status === 'answered' && (
                    <details className="group text-sm">
                      <summary className="flex w-fit list-none items-center gap-1 text-ink-2 hover:text-ink"><ChevronDown size={14} className="transition-transform group-open:rotate-180" />Retrieved passages ({r.retrieved.length})</summary>
                      <ol className="mt-2 space-y-2">
                        {r.retrieved.map((p) => <li key={p.chunk_id} className="rounded-lg border border-line p-3"><p className="mb-1 text-xs font-medium text-ink-2">{sourceName(p)} | {p.heading}</p><p className="line-clamp-3 text-ink-2">{p.text}</p></li>)}
                      </ol>
                    </details>
                  )}
                  <div className="flex items-center gap-2 text-xs text-ink-2">
                    <button onClick={() => (talking ? (speaker.stop(), setTalking(false)) : say(`${r.answer} ${r.example}`))} className="inline-flex items-center gap-1 hover:text-ink">{talking && i === turns.length - 1 ? <><Square size={12} />Stop</> : <><Volume2 size={13} />Listen</>}</button>
                    {r.status !== 'off_topic' && <span>{r.status === 'not_found' ? 'Checked with course search' : `Answered by ${madeBy(t.a!.model)}`}</span>}
                  </div>
                </div>
              )}
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {footer}
      <form onSubmit={(e) => { e.preventDefault(); submit(text) }} className="border-t border-line p-4">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-card p-1 focus-within:border-primary focus-within:ring-3 focus-within:ring-primary-light">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={600} aria-label="Your question" placeholder={mic.listening ? 'Listening, ask your question' : 'Type your question'} className="h-10 min-w-0 flex-1 bg-transparent px-3 placeholder:text-muted focus:outline-none" />
          {mic.supported && <IconButton label={mic.listening ? 'Stop listening' : 'Ask by voice'} icon={mic.listening ? Square : Mic} className={mic.listening ? 'bg-error-soft text-error' : ''} onClick={() => { if (mic.listening) mic.stop(); else { speaker.stop(); setTalking(false); mic.start() } }} />}
          <button type="submit" aria-label="Send question" disabled={busy || text.trim().length < 2} className="grid size-10 place-items-center rounded-[10px] bg-primary text-white transition-colors hover:bg-primary-hover disabled:bg-disabled"><ArrowUp size={18} /></button>
        </div>
        {mic.error && <p className="mt-2 text-sm text-warning">{mic.error}</p>}
      </form>
    </div>
  )
}
