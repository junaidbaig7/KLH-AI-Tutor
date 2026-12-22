import { Search, SearchX } from 'lucide-react'
import { useState } from 'react'
import { CourseCard } from '../components/common'
import { Button, cx, Empty, ErrorBox, Input, PageHeader, Spinner } from '../components/ui'
import { useLoad } from '../hooks/useLoad'
import type { Course } from '../types'

export default function Courses() {
  const { data, error, reload } = useLoad<Course[]>('/api/courses')
  const [q, setQ] = useState('')
  const [cluster, setCluster] = useState('')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  const clusters = [...new Set(data.map((c) => c.cluster))].sort()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = data.filter((c) => (!cluster || c.cluster === cluster) && words.every((w) => `${c.title} ${c.description} ${c.cluster} ${c.topics.join(' ')}`.toLowerCase().includes(w)))
  return (
    <>
      <PageHeader title="Courses" text="Choose a course, then a topic. Every lesson is built from that course’s own material." />
      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-center">
        <div className="relative md:w-80"><Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" /><Input type="search" aria-label="Search courses and topics" placeholder="Search courses and topics" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" /></div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by cluster">
          {['', ...clusters].map((c) => <button key={c} aria-pressed={cluster === c} onClick={() => setCluster(c)} className={cx('h-9 rounded-lg px-3 text-sm font-medium transition-colors', cluster === c ? 'bg-primary-light text-info' : 'text-ink-2 hover:bg-surface')}>{c || 'All'}</button>)}
        </div>
      </div>
      {shown.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{shown.map((c) => <CourseCard key={c.id} course={c} />)}</div>
        : <Empty icon={SearchX} title="No course matches" text="Try another word, or show all clusters." action={<Button small variant="secondary" onClick={() => { setQ(''); setCluster('') }}>Clear filters</Button>} />}
    </>
  )
}
