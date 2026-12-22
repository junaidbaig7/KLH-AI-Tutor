import { ago } from '../components/common'
import { Badge, Button, Card, ErrorBox, LinkButton, PageHeader, SectionTitle, Spinner } from '../components/ui'
import { useLoad } from '../hooks/useLoad'

interface Row { id: number; course: string; task: string; provider: string; model: string; mode: string; latency_ms: number; tokens_in: number; tokens_out: number; audio_s: number; error: string; at: string }
interface Data { requests: Row[]; courses: { course: string; requests: number; tokens_in: number; tokens_out: number; audio_s: number; cost_usd: number }[]; priced: boolean }
const th = 'px-4 py-3 text-left font-medium whitespace-nowrap', td = 'px-4 py-3 whitespace-nowrap'

export default function Admin() {
  const { data, error, reload } = useLoad<Data>('/api/system/traces')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  return (
    <>
      <PageHeader title="Requests and cost" text="Each AI request with the model that answered it." action={<div className="flex gap-2"><LinkButton to="/settings" small variant="secondary">Kill switch</LinkButton><Button small variant="secondary" onClick={reload}>Refresh</Button></div>} />
      <SectionTitle>By course</SectionTitle>
      <Card className="mb-10 overflow-x-auto"><table className="w-full text-sm"><thead className="border-b border-line text-ink-2"><tr>{['Course', 'Requests', 'Tokens in', 'Tokens out', 'Audio seconds', 'Cloud cost'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line tabular-nums">{data.courses.map((c) => <tr key={c.course}><td className={td}>{c.course}</td><td className={td}>{c.requests}</td><td className={td}>{c.tokens_in.toLocaleString()}</td><td className={td}>{c.tokens_out.toLocaleString()}</td><td className={td}>{c.audio_s}</td><td className={td}>{data.priced ? `$${c.cost_usd.toFixed(4)}` : 'Free tier'}</td></tr>)}{!data.courses.length && <tr><td className={td} colSpan={6}>No requests yet.</td></tr>}</tbody></table></Card>
      <SectionTitle>Last 50 requests</SectionTitle>
      <Card className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b border-line text-ink-2"><tr>{['Time', 'Course', 'Task', 'Mode', 'Model', 'Latency', 'Tokens', 'Note'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line tabular-nums">{data.requests.map((r) => <tr key={r.id}><td className={td}>{ago(r.at)}</td><td className={td}>{r.course}</td><td className={td}>{r.task.replace(/_/g, ' ')}</td><td className={td}><Badge tone={r.mode === 'online' ? 'green' : 'violet'}>{r.mode}</Badge></td><td className={td}>{r.model}</td><td className={td}>{r.latency_ms < 1000 ? `${r.latency_ms} ms` : `${(r.latency_ms / 1000).toFixed(1)} s`}</td><td className={td}>{r.tokens_in + r.tokens_out || ''}</td><td className={`${td} text-ink-2`}>{r.audio_s ? `${r.audio_s} s audio` : r.error}</td></tr>)}</tbody></table></Card>
    </>
  )
}
