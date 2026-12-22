import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AskPanel } from '../components/AskPanel'
import { CoursePicker } from '../components/CoursePicker'
import { Robot, type Mood } from '../components/Robot'
import { Card, Empty, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { useLoad } from '../hooks/useLoad'
import type { Course } from '../types'

export default function Ask() {
  const { data, error, reload } = useLoad<Course[]>('/api/courses')
  const [params, setParams] = useSearchParams()
  const [mood, setMood] = useState<Mood>('idle')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  const c = data.find((x) => x.id === params.get('course')) ?? data[0]
  if (!c) return <Empty icon={BookOpen} title="No courses yet" text="You can ask questions when a course is published." />
  return (
    <>
      <PageHeader title="Ask the tutor" text="The tutor answers from the selected course only, and tells you when the material does not cover something." />
      <div className="grid gap-6 lg:grid-cols-[1fr_17rem]">
        <Card className="h-[min(70vh,680px)] overflow-hidden lg:order-1"><AskPanel key={c.id} className="h-full" courseId={c.id} onMood={setMood} suggestions={c.topics.slice(0, 3).map((t) => `What should I know about ${t}?`)} /></Card>
        <div className="space-y-6 lg:order-2"><CoursePicker courses={data} value={c.id} onChange={(id) => setParams({ course: id })} /><Robot mood={mood} className="mx-auto hidden w-40 lg:block" /></div>
      </div>
    </>
  )
}
