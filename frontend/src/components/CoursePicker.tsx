import type { Course } from '../types'
import { Field, Select } from './ui'

export function CoursePicker({ courses, value, onChange, label = 'Course' }: { courses: Course[]; value: string; onChange: (id: string) => void; label?: string }) {
  return <Field label={label}>{(id) => <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select>}</Field>
}
