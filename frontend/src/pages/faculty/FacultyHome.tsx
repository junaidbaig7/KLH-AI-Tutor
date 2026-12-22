import { FolderSync, GraduationCap, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CourseIcon } from '../../components/common'
import { Badge, Button, Card, Empty, ErrorBox, Modal, PageHeader, Spinner } from '../../components/ui'
import { useToast } from '../../context'
import { useLoad } from '../../hooks/useLoad'
import { api, message } from '../../services/api'
import type { Course, FacultyCourse } from '../../types'
import { CourseForm } from './CourseForm'

export default function FacultyHome() {
  const { data, error, reload } = useLoad<FacultyCourse[]>('/api/faculty/courses')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const toast = useToast()
  async function scan() {
    setBusy(true)
    try {
      const r = await api.post<{ added: string[]; errors: string[] }>('/api/faculty/courses/scan')
      r.errors.forEach((e) => toast(e, 'error'))
      if (r.added.length) { toast(`Loaded ${r.added.join(', ')}.`); reload() } else if (!r.errors.length) toast('No new folders in courses/.', 'info')
    } catch (e) { toast(message(e), 'error') } finally { setBusy(false) }
  }
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  return (
    <>
      <PageHeader title="Course packs" text="Create a course, upload its documents, and publish it to students."
        action={<div className="flex flex-wrap gap-2"><Button variant="secondary" icon={FolderSync} loading={busy} onClick={scan}>Load from folder</Button><Button icon={Plus} onClick={() => setOpen(true)}>New course</Button></div>} />
      {data.length ? (
        <Card className="divide-y divide-line">
          {data.map((c) => (
            <Link key={c.id} to={`/faculty/courses/${c.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-5 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-bg">
              <CourseIcon icon={c.icon} color={c.color} />
              <div className="min-w-52 flex-1"><div className="flex items-center gap-2"><h2 className="font-medium">{c.title}</h2><Badge tone={c.status === 'published' ? 'green' : 'gray'}>{c.status === 'published' ? 'Published' : 'Draft'}</Badge></div><p className="text-sm text-ink-2">{c.cluster}, {c.documents} {c.documents === 1 ? 'document' : 'documents'}, {c.topics.length} topics</p></div>
              <p className="text-sm text-ink-2">{c.report.students ? `${c.report.students} ${c.report.students === 1 ? 'student' : 'students'}, average ${c.report.average_score === null ? 'not scored yet' : `${c.report.average_score}%`}` : 'No students yet'}</p>
            </Link>
          ))}
        </Card>
      ) : <Empty icon={GraduationCap} title="Create your first course" text="All you need is a name and one PDF or text file." action={<Button icon={Plus} onClick={() => setOpen(true)}>New course</Button>} />}
      {open && <Modal title="New course" onClose={() => setOpen(false)}><CourseForm label="Create course" submit={async (f) => { const c = await api.post<Course>('/api/faculty/courses', f); toast('Course created. Now add its documents.'); nav(`/faculty/courses/${c.id}`) }} /></Modal>}
    </>
  )
}
