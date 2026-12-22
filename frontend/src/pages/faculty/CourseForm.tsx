import { useState, type FormEvent } from 'react'
import { Button, ErrorBox, Field, Input, Textarea } from '../../components/ui'
import { message } from '../../services/api'
import type { Course } from '../../types'

export type CourseInput = Pick<Course, 'title' | 'cluster' | 'description' | 'audience' | 'notice' | 'topics'>
const CLUSTERS = ['Computer Science', 'Artificial Intelligence', 'Mathematics', 'Electronics', 'Business and Management', 'Health and life sciences', 'Law, finance and public services', 'Language, learning and careers']

export function CourseForm({ initial, submit, label }: { initial?: CourseInput; submit: (c: CourseInput) => Promise<void>; label: string }) {
  const [f, setF] = useState({ title: '', cluster: '', description: '', audience: '', notice: '', ...initial, topics: initial?.topics.join('\n') ?? '' })
  const [err, setErr] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function go(e: FormEvent) {
    e.preventDefault()
    const bad: Record<string, string> = {}
    if (f.title.trim().length < 3) bad.title = 'Enter a course name.'
    if (f.cluster.trim().length < 2) bad.cluster = 'Enter or choose a cluster.'
    setErr(bad)
    if (Object.keys(bad).length) return
    setBusy(true)
    try { await submit({ ...f, title: f.title.trim(), cluster: f.cluster.trim(), topics: f.topics.split('\n').map((t) => t.trim()).filter(Boolean) }) } catch (x) { setErr({ all: message(x) }) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={go} noValidate className="space-y-5">
      <Field label="Course name" error={err.title}>{(id) => <Input id={id} value={f.title} onChange={set('title')} maxLength={120} />}</Field>
      <Field label="Cluster" error={err.cluster}>{(id) => <><Input id={id} list="clusters" value={f.cluster} onChange={set('cluster')} maxLength={60} /><datalist id="clusters">{CLUSTERS.map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
      <Field label="Description">{(id) => <Textarea id={id} rows={2} value={f.description} onChange={set('description')} maxLength={600} />}</Field>
      <Field label="Topics, one on each line" hint="Leave this empty to use the headings found in your documents.">{(id) => <Textarea id={id} rows={4} value={f.topics} onChange={set('topics')} />}</Field>
      <Field label="Students">{(id) => <Input id={id} value={f.audience} onChange={set('audience')} placeholder="For example: First-year students" maxLength={160} />}</Field>
      <Field label="Safety notice" hint="Shown on every answer, for example in health or law courses.">{(id) => <Input id={id} value={f.notice} onChange={set('notice')} maxLength={300} />}</Field>
      {err.all && <ErrorBox text={err.all} />}
      <Button type="submit" loading={busy}>{label}</Button>
    </form>
  )
}
