import { ChevronRight, LineChart as Icon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ago, CourseIcon, scoreTone } from '../components/common'
import { Badge, Card, cx, Empty, ErrorBox, LinkButton, PageHeader, Progress, SectionTitle, Spinner } from '../components/ui'
import { useLoad } from '../hooks/useLoad'
import type { Report } from '../types'

const KIND: Record<string, string> = { lesson_started: 'Started a lesson', lesson_completed: 'Completed a lesson', check: 'Closing check', quiz: 'Quiz', viva: 'Viva', answer: 'Answer feedback', question: 'Asked a question' }
const axis = { tick: { fill: '#475569', fontSize: 12 }, axisLine: false, tickLine: false } as const
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #E2E8F0', boxShadow: '0 8px 24px rgb(15 23 42 / .06)', fontSize: 13 } } as const

export default function ProgressPage() {
  const { data, error, reload } = useLoad<Report>('/api/progress')
  const [pick, setPick] = useState('')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  if (!data.courses.length) return <><PageHeader title="Progress" /><Empty icon={Icon} title="No progress yet" text="Finish a lesson or take a quiz, and your results appear here." action={<LinkButton to="/courses">Start learning</LinkButton>} /></>
  const c = data.courses.find((x) => x.course_id === pick) ?? data.courses[0]
  const t = data.totals
  const trend = c.score_trend.map((s, i) => ({ ...s, n: i + 1 }))
  const mastery = data.mastery.filter((m) => m.course_id === c.course_id).sort((a, b) => b.score - a.score)
  return (
    <>
      <PageHeader title="Progress" text="Every number here comes from your own lessons and practice." />
      <dl className="mb-10 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        {[['Courses studied', t.courses_studied], ['Lessons completed', t.lessons_completed], ['Quizzes taken', t.quizzes_taken], ['Average quiz score', t.average_quiz === null ? 'None yet' : `${t.average_quiz}%`]].map(([k, v]) => <div key={k} className="flex flex-col-reverse border-l-2 border-primary-light pl-4"><dt className="text-sm text-ink-2">{k}</dt><dd className="text-2xl font-semibold">{v}</dd></div>)}
      </dl>
      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Course">
        {data.courses.map((x) => <button key={x.course_id} aria-pressed={x === c} onClick={() => setPick(x.course_id)} className={cx('h-9 rounded-lg px-3 text-sm font-medium transition-colors', x === c ? 'bg-primary-light text-info' : 'text-ink-2 hover:bg-surface')}>{x.course}</button>)}
      </div>
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-5"><CourseIcon icon={c.icon} color={c.color} /><div className="min-w-48 flex-1"><h2 className="font-medium">{c.course}</h2><div className="mt-2 flex items-center gap-3 text-sm text-ink-2"><Progress value={c.progress} label="Course progress" className="max-w-sm flex-1" />{c.progress}%</div></div>
          <p className="text-sm text-ink-2">{c.topics_studied} of {c.topics_total} topics studied, {c.lessons_completed} {c.lessons_completed === 1 ? 'lesson' : 'lessons'} completed</p></div>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h3 className="mb-4 font-medium">Score trend</h3>
          {trend.length ? (
            <figure aria-label={`Scores in order: ${trend.map((x) => `${x.score}%`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={230}>
                <LineChart data={trend} margin={{ top: 12, right: 14, left: -14, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="n" {...axis} tickFormatter={(n) => `${n}`} label={{ value: 'Attempt', position: 'insideBottomRight', offset: 2, fontSize: 12, fill: '#475569' }} height={42} /><YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} {...axis} unit="%" width={56} />
                  <Tooltip {...tip} formatter={(v) => [`${v}%`, 'Score']} labelFormatter={(_, p) => (p?.[0] ? `${KIND[p[0].payload.kind]}: ${p[0].payload.topic}` : '')} />
                  <Line dataKey="score" stroke="#4F7DF3" strokeWidth={2} dot={{ r: 4, fill: '#4F7DF3', stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </figure>
          ) : <p className="py-12 text-center text-sm text-ink-2">Your scores appear here after the first quiz.</p>}
        </Card>
        <Card className="p-6">
          <h3 className="mb-4 font-medium">Topic mastery</h3>
          {mastery.length ? (
            <figure aria-label={`Average of the last three scores: ${mastery.map((m) => `${m.topic} ${m.score}%`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={Math.max(120, mastery.length * 52 + 30)}>
                <BarChart data={mastery} layout="vertical" margin={{ top: 0, right: 44, left: 0, bottom: 0 }} barSize={16}>
                  <CartesianGrid horizontal={false} stroke="#E2E8F0" /><XAxis type="number" domain={[0, 100]} ticks={[0, 50, 100]} unit="%" {...axis} /><YAxis type="category" dataKey="topic" width={150} {...axis} />
                  <Tooltip {...tip} cursor={{ fill: '#F8FAFC' }} formatter={(v, _, p) => [`${v}% over ${p.payload.attempts} ${p.payload.attempts === 1 ? 'attempt' : 'attempts'}`, 'Mastery']} />
                  <Bar dataKey="score" fill="#4F7DF3" radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="score" position="right" formatter={(v) => `${v}%`} fill="#0F172A" fontSize={12} /></Bar>
                </BarChart>
              </ResponsiveContainer>
              <figcaption className="mt-2 text-xs text-ink-2">Average of your last three scores in each topic.</figcaption>
            </figure>
          ) : <p className="py-12 text-center text-sm text-ink-2">Take a quiz to see your strongest topics.</p>}
        </Card>
      </div>
      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <section><SectionTitle>What to do next</SectionTitle>
          <div className="space-y-2">{c.next_steps.map((s) => <Link key={s.topic} to={`/courses/${c.course_id}?topic=${encodeURIComponent(s.topic)}`} className="flex items-center justify-between rounded-xl border border-line bg-card px-4 py-3 transition-colors hover:border-primary"><span><span className="font-medium">{s.topic}</span><span className="block text-sm text-ink-2">{s.reason}</span></span><ChevronRight size={18} className="text-muted" /></Link>)}</div>
        </section>
        <section><SectionTitle>Study history</SectionTitle>
          <Card className="max-h-96 divide-y divide-line overflow-y-auto">{data.history.map((h, i) => <div key={i} className="flex items-center gap-4 px-5 py-3"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{KIND[h.kind] ?? h.kind}{(h.kind === 'question' ? h.detail : h.topic) && `: ${h.kind === 'question' ? h.detail : h.topic}`}</span><span className="text-xs text-ink-2">{h.course}, {ago(h.at)}</span></span>{h.score !== null && <Badge tone={scoreTone(h.score)}>{h.score}%</Badge>}</div>)}</Card>
        </section>
      </div>
    </>
  )
}
