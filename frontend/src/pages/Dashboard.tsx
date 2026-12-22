import { BookOpen, ChevronRight, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ago, CourseCard, CourseIcon, levelName, scoreTone } from '../components/common'
import { Robot } from '../components/Robot'
import { Badge, Card, Empty, ErrorBox, LinkButton, PageHeader, Progress, SectionTitle, Spinner } from '../components/ui'
import { useAuth } from '../context'
import { useLoad } from '../hooks/useLoad'
import type { Course, MyLesson, Report } from '../types'

export default function Dashboard() {
  const { user } = useAuth()
  const c = useLoad<Course[]>('/api/courses'), l = useLoad<MyLesson[]>('/api/lessons'), p = useLoad<Report>('/api/progress')
  const error = c.error || l.error || p.error
  if (error) return <ErrorBox text={error} retry={() => { c.reload(); l.reload(); p.reload() }} />
  if (!c.data || !l.data || !p.data) return <Spinner />
  const open = l.data.find((x) => !x.completed)
  const rep = p.data
  const top = rep.courses[0], next = top?.next_steps[0]
  const fresh = c.data[0]
  return (
    <>
      <PageHeader title={`Hello, ${user!.name.split(' ')[0]}`} text={open ? 'Your lesson is waiting where you left it.' : 'What would you like to learn today?'} />
      <Card className="flex flex-col items-center gap-6 overflow-hidden p-6 sm:flex-row sm:gap-8 sm:p-8">
        <Robot className="w-28 shrink-0 sm:order-2" />
        <div className="w-full min-w-0 flex-1">
          {open ? (
            <>
              <p className="text-sm text-ink-2">{open.course} | {levelName(open.level)}</p>
              <h2 className="mt-1 text-2xl font-semibold">{open.title}</h2>
              <div className="mt-4 flex max-w-sm items-center gap-3 text-sm text-ink-2"><Progress value={(open.slide / open.slides) * 100} label="Lesson progress" className="flex-1" />Slide {open.slide + 1} of {open.slides}</div>
              <LinkButton to={`/learn/${open.id}`} icon={Play} className="mt-6">Continue Learning</LinkButton>
            </>
          ) : next ? (
            <>
              <p className="text-sm text-ink-2">Recommended next in {top.course}</p>
              <h2 className="mt-1 text-2xl font-semibold">{next.topic}</h2>
              <p className="mt-1 text-ink-2">{next.reason}</p>
              <LinkButton to={`/courses/${top.course_id}?topic=${encodeURIComponent(next.topic)}`} icon={Play} className="mt-6">Start this lesson</LinkButton>
            </>
          ) : fresh ? (
            <>
              <h2 className="text-2xl font-semibold">Start your first lesson</h2>
              <p className="mt-1 max-w-md text-ink-2">Choose a course and a topic. The tutor builds the slides and teaches them to you.</p>
              <LinkButton to="/courses" icon={Play} className="mt-6">Start learning</LinkButton>
            </>
          ) : <h2 className="text-xl font-medium">No course has been published yet</h2>}
        </div>
      </Card>
      {open && next && <p className="mt-4 text-sm text-ink-2">After this lesson, try <Link className="font-medium text-info hover:underline" to={`/courses/${top.course_id}?topic=${encodeURIComponent(next.topic)}`}>{next.topic}</Link>.</p>}

      <section className="mt-12">
        <SectionTitle action={<LinkButton to="/courses" variant="ghost" small>All courses</LinkButton>}>Your courses</SectionTitle>
        {c.data.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[...c.data].sort((a, b) => +b.started - +a.started).slice(0, 3).map((x) => <CourseCard key={x.id} course={x} />)}</div> : <Empty icon={BookOpen} title="No courses yet" text="Courses appear here when faculty publish them." />}
      </section>

      {(l.data.length > 0 || rep.mastery.length > 0) && (
        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <section>
            <SectionTitle>Recently studied</SectionTitle>
            {l.data.length ? <Card className="divide-y divide-line">{l.data.slice(0, 4).map((x) => (
              <Link key={x.id} to={`/learn/${x.id}`} className="flex items-center gap-4 px-5 py-3.5 first:rounded-t-2xl last:rounded-b-2xl hover:bg-bg">
                <CourseIcon icon={x.icon} color={x.color} className="size-9!" size={17} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.title}</span><span className="text-sm text-ink-2">{x.course}</span></span>
                {x.completed ? <Badge tone="green">Completed</Badge> : <Badge tone="blue">Slide {x.slide + 1} of {x.slides}</Badge>}<ChevronRight size={17} className="text-muted" />
              </Link>))}</Card> : <p className="text-sm text-ink-2">Lessons you open appear here.</p>}
          </section>
          <section>
            <SectionTitle action={<LinkButton to="/progress" variant="ghost" small>See progress</LinkButton>}>Quiz performance</SectionTitle>
            {rep.history.some((h) => h.kind === 'quiz') ? <Card className="divide-y divide-line">{rep.history.filter((h) => h.kind === 'quiz').slice(0, 4).map((h) => (
              <div key={h.at} className="flex items-center gap-4 px-5 py-3.5"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.topic}</span><span className="text-sm text-ink-2">{h.course}, {ago(h.at)}</span></span><Badge tone={scoreTone(h.score!)}>{h.score}%</Badge></div>))}</Card>
              : <Card className="p-6 text-sm text-ink-2">You have not taken a quiz yet. <Link to="/practice" className="font-medium text-info hover:underline">Take a five-question quiz</Link></Card>}
          </section>
        </div>
      )}
    </>
  )
}
