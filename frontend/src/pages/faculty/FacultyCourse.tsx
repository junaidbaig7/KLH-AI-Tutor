import { Eye, FileText, Globe, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ago, levelName, sourceName } from '../../components/common'
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, FileDrop, IconButton, Input, LinkButton, Modal, Notice, PageHeader, Progress, Select, Spinner } from '../../components/ui'
import { useAuth, useToast } from '../../context'
import { useLoad } from '../../hooks/useLoad'
import { api, message } from '../../services/api'
import type { Doc, Evaluation, FacultyCourse as FC } from '../../types'
import { CourseForm } from './CourseForm'

const TABS = [['documents', 'Documents'], ['details', 'Details and topics'], ['lessons', 'Lessons'], ['class', 'Class progress'], ['evaluation', 'Search quality']] as const

export default function FacultyCourse() {
  const { id } = useParams()
  const { data: c, setData, error, reload } = useLoad<FC>(`/api/faculty/courses/${id}`)
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const tab = params.get('tab') ?? 'documents'
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!c) return <Spinner />
  async function publish() {
    setBusy(true)
    const on = c!.status !== 'published'
    try { setData({ ...c!, ...(await api.post<FC>(`/api/courses/${id}/${on ? 'publish' : 'unpublish'}`)) }); toast(on ? 'Published. Students can start learning now.' : 'The course is hidden from students.') } catch (e) { toast(message(e), 'error') } finally { setBusy(false) }
  }
  return (
    <>
      <Link to="/faculty" className="text-sm text-ink-2 hover:text-ink">Course packs</Link>
      <PageHeader title={c.title} text={<span className="flex items-center gap-2">{c.cluster}<Badge tone={c.status === 'published' ? 'green' : 'gray'}>{c.status === 'published' ? 'Published' : 'Draft'}</Badge></span>}
        action={<div className="flex flex-wrap gap-2"><LinkButton to={`/courses/${c.id}`} variant="secondary" icon={Eye}>View as student</LinkButton><Button variant={c.status === 'published' ? 'secondary' : 'primary'} icon={Globe} loading={busy} onClick={publish}>{c.status === 'published' ? 'Unpublish' : 'Publish'}</Button></div>} />
      <div role="tablist" className="mb-8 flex gap-6 overflow-x-auto border-b border-line">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k }, { replace: true })} className={cx('-mb-px border-b-2 pb-3 text-sm font-medium whitespace-nowrap transition-colors', tab === k ? 'border-primary text-info' : 'border-transparent text-ink-2 hover:text-ink')}>{l}</button>)}
      </div>
      {tab === 'documents' && <Documents id={c.id} onReady={reload} published={c.status === 'published'} />}
      {tab === 'details' && <Card className="max-w-2xl p-6 sm:p-8"><CourseForm key={c.topics.join()} initial={c} label="Save changes" submit={async (f) => { setData({ ...c, ...(await api.put<FC>(`/api/courses/${c.id}`, f)) }); toast('Changes saved.') }} /></Card>}
      {tab === 'lessons' && (c.lessons?.length ? <Card className="divide-y divide-line">{c.lessons.map((l) => (
        <div key={l.id} className="flex flex-wrap items-center gap-4 px-6 py-4"><div className="min-w-52 flex-1"><p className="font-medium">{l.title}</p><p className="text-sm text-ink-2">{levelName(l.level)}, {l.slides} slides, {ago(l.created_at)}</p></div><Badge tone={l.status === 'published' ? 'green' : 'gray'}>{l.status === 'published' ? 'Published' : l.status === 'generating' ? 'Building' : 'Draft'}</Badge>
          {l.status !== 'generating' && <><LinkButton small variant="ghost" icon={Eye} to={`/learn/${l.id}`}>Preview</LinkButton><LinkButton small variant="secondary" icon={Pencil} to={`/faculty/lessons/${l.id}`}>Edit</LinkButton></>}</div>))}</Card>
        : <Empty icon={FileText} title="No lessons yet" text="Build a lesson as a student would, then edit and publish it here." action={<LinkButton to={`/courses/${c.id}`}>Build a lesson</LinkButton>} />)}
      {tab === 'class' && <Class c={c} />}
      {tab === 'evaluation' && <Quality id={c.id} />}
    </>
  )
}

const TONE = { uploaded: 'gray', processing: 'blue', ready: 'green', failed: 'red' } as const
const NAME = { uploaded: 'Not processed', processing: 'Processing', ready: 'Ready', failed: 'Failed' }

function Documents({ id, onReady, published }: { id: string; onReady: () => void; published: boolean }) {
  const { data, setData, error, reload } = useLoad<Doc[]>(`/api/courses/${id}/documents`)
  const [up, setUp] = useState<{ name: string; pct: number } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [remove, setRemove] = useState<Doc | null>(null)
  const [licence, setLicence] = useState('')
  const [fails, setFails] = useState<string[]>([])
  const toast = useToast()
  const { status } = useAuth()
  const working = data?.some((d) => d.status === 'processing')
  useEffect(() => {
    if (!working) return
    const t = setInterval(async () => { const d = await api.get<Doc[]>(`/api/courses/${id}/documents`).catch(() => null); if (d) { setData(d); if (!d.some((x) => x.status === 'processing')) onReady() } }, 800)
    return () => clearInterval(t)
  }, [working, id, setData, onReady])
  const process = async () => { try { const d = await api.post<Doc[]>(`/api/courses/${id}/process`); setData(d); if (!d.some((x) => x.status === 'processing')) onReady() } catch (e) { toast(message(e), 'error') } }
  async function add(files: File[]) {
    const bad: string[] = []
    let ok = 0
    for (const f of files) {
      setUp({ name: f.name, pct: 0 })
      const form = new FormData()
      form.append('file', f)
      form.append('licence', licence)
      try { await api.upload(`/api/courses/${id}/documents`, form, (pct) => setUp({ name: f.name, pct })); ok++ } catch (e) { bad.push(`${f.name}: ${message(e)}`) }
    }
    setUp(null)
    setFails(bad)
    if (ok) await process()
  }
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data) return <Spinner />
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1fr_1.4fr]">
      <div className="space-y-5">
        <FileDrop multiple accept=".pdf,.txt,.md,.csv,.json,.html,.htm" hint={`PDF, TXT, MD, CSV, JSON or HTML, up to ${status?.max_upload_mb ?? 20} MB each`} onFiles={add} disabled={!!up} />
        {up && <div role="status"><p className="mb-2 truncate text-sm">Uploading {up.name}</p><Progress value={up.pct} label="Upload progress" /></div>}
        {fails.map((f) => <ErrorBox key={f} text={f} />)}
        <Field label="Licence of the files" hint="Recorded with the next files you upload.">{(x) => <Input id={x} value={licence} onChange={(e) => setLicence(e.target.value)} placeholder="For example: CC BY 4.0" maxLength={120} />}</Field>
      </div>
      <div>
        {data.length ? <Card className="divide-y divide-line">{data.map((d) => (
          <div key={d.id} className="px-5 py-4">
            <div className="flex items-center gap-3"><FileText size={18} className="shrink-0 text-ink-2" /><div className="min-w-0 flex-1"><p className="truncate font-medium">{d.filename}</p><p className="text-sm text-ink-2">{d.size < 1e6 ? `${Math.max(1, Math.round(d.size / 1024))} KB` : `${(d.size / 1048576).toFixed(1)} MB`}{d.pages > 0 && `, ${d.pages} ${d.pages === 1 ? 'page' : 'pages'}`}{d.chunk_count > 0 && `, ${d.chunk_count} passages`}{d.licence && `, ${d.licence}`}</p></div>
              <Badge tone={TONE[d.status]}>{NAME[d.status]}</Badge>{d.status === 'ready' && <IconButton label={`Preview ${d.filename}`} icon={Eye} onClick={() => setPreview(d.id)} />}<IconButton label={`Remove ${d.filename}`} icon={Trash2} onClick={() => setRemove(d)} /></div>
            {d.error && <p className="mt-2 text-sm text-error">{d.error}</p>}
            {d.flagged > 0 && <p className="mt-2 text-sm text-warning">{d.flagged} {d.flagged === 1 ? 'sentence that tried' : 'sentences that tried'} to give instructions to the AI {d.flagged === 1 ? 'was' : 'were'} removed.</p>}
          </div>))}</Card> : <Empty icon={FileText} title="No documents yet" text="Upload lecture notes or a textbook chapter. The text is read and indexed on this computer." />}
        {data.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-ink-2">{!published && data.some((d) => d.status === 'ready') && 'Ready to publish.'}</p><Button small variant="ghost" loading={working} onClick={process}>Process again</Button></div>}
      </div>
      {preview && <Preview course={id} doc={preview} onClose={() => setPreview(null)} />}
      {remove && <Modal title="Remove this document?" onClose={() => setRemove(null)}><p className="text-ink-2">{remove.filename} and its passages will be removed from the course. Lessons that were already built stay available.</p><div className="mt-6 flex justify-end gap-2"><Button variant="ghost" onClick={() => setRemove(null)}>Keep it</Button><Button variant="danger" onClick={async () => { try { await api.del(`/api/courses/${id}/documents/${remove.id}`); toast('Document removed.'); reload() } catch (e) { toast(message(e), 'error') } setRemove(null) }}>Remove document</Button></div></Modal>}
    </div>
  )
}

function Preview({ course, doc, onClose }: { course: string; doc: string; onClose: () => void }) {
  const { data, error } = useLoad<Doc & { chunks: { id: number; page: number | null; section: string; heading: string; text: string }[] }>(`/api/courses/${course}/documents/${doc}/preview`)
  return (
    <Modal wide title={data ? `What was read from ${data.filename}` : 'Preview'} onClose={onClose}>
      {error ? <ErrorBox text={error} /> : !data ? <Spinner /> : <ol className="space-y-5">{data.chunks.map((c) => <li key={c.id}><p className="mb-1 text-sm font-medium">{c.heading || c.section || 'Text'}{c.page && <span className="ml-2 font-normal text-ink-2">page {c.page}</span>}</p><p className="text-sm text-ink-2">{c.text}</p></li>)}</ol>}
    </Modal>
  )
}

function Class({ c }: { c: FC }) {
  const r = c.report
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">{[['Students', r.students], ['Lessons finished', r.lessons_watched], ['Scored attempts', r.attempts], ['Average score', r.average_score === null ? 'None yet' : `${r.average_score}%`]].map(([k, v]) => <div key={k} className="flex flex-col-reverse border-l-2 border-primary-light pl-4"><dt className="text-sm text-ink-2">{k}</dt><dd className="text-2xl font-semibold">{v}</dd></div>)}</dl>
      {r.weakest_topics.length ? <Card className="max-w-2xl p-6"><h2 className="mb-5 font-medium">Topics the class finds hardest</h2><div className="space-y-5">{r.weakest_topics.map((t) => <div key={t.topic}><div className="mb-2 flex justify-between gap-4 text-sm"><span>{t.topic}</span><span className="text-ink-2">{t.score}% over {t.attempts} {t.attempts === 1 ? 'attempt' : 'attempts'}</span></div><Progress value={t.score} label={t.topic} /></div>)}</div></Card> : <p className="text-ink-2">Results appear here after students take a quiz or finish a lesson.</p>}
    </div>
  )
}

function Quality({ id }: { id: string }) {
  const { data, setData, error, reload } = useLoad<Evaluation>(`/api/courses/${id}/evaluation`)
  const docs = useLoad<Doc[]>(`/api/courses/${id}/documents`)
  const [q, setQ] = useState('')
  const [file, setFile] = useState('')
  const [page, setPage] = useState('')
  const [fail, setFail] = useState('')
  if (error) return <ErrorBox text={error} retry={reload} />
  if (!data || !docs.data) return <Spinner />
  async function add() {
    setFail('')
    try { setData(await api.post(`/api/courses/${id}/evaluation`, { question: q, expected_file: file || docs.data![0]?.filename || '', expected_page: page ? +page : null })); setQ(''); setPage('') } catch (e) { setFail(message(e)) }
  }
  const pct = (x: number | null) => (x === null ? 'None yet' : x.toFixed(2))
  return (
    <div className="space-y-8">
      <p className="max-w-2xl text-ink-2">Test questions show how often the search finds the right page. Hit Rate@5 is the share found in the first five passages. MRR is higher when the right page comes first.</p>
      <dl className="flex flex-wrap gap-10">{[['Hit Rate@5', pct(data.hit_rate_at_5)], ['MRR', pct(data.mrr)], ['Test questions', data.count]].map(([k, v]) => <div key={k} className="flex flex-col-reverse border-l-2 border-primary-light pl-4"><dt className="text-sm text-ink-2">{k}</dt><dd className="text-2xl font-semibold">{v}</dd></div>)}</dl>
      {docs.data.length > 0 ? <Card className="p-6"><div className="grid items-end gap-4 md:grid-cols-[2fr_1.3fr_6rem_auto]">
        <Field label="Test question">{(x) => <Input id={x} value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
        <Field label="Expected document">{(x) => <Select id={x} value={file} onChange={(e) => setFile(e.target.value)}>{docs.data!.map((d) => <option key={d.id}>{d.filename}</option>)}</Select>}</Field>
        <Field label="Page">{(x) => <Input id={x} type="number" min={1} value={page} onChange={(e) => setPage(e.target.value)} placeholder="Any" />}</Field>
        <Button variant="secondary" disabled={q.trim().length < 5} onClick={add}>Add</Button></div>{fail && <div className="mt-4"><ErrorBox text={fail} /></div>}</Card> : <Notice>Upload a document before you add test questions.</Notice>}
      {data.questions.length > 0 && <Card className="divide-y divide-line">{data.questions.map((x) => (
        <div key={x.id} className="flex items-center gap-4 px-5 py-3.5"><div className="min-w-0 flex-1"><p>{x.question}</p><p className="truncate text-sm text-ink-2">Expected {x.expected_file}{x.expected_page && `, p. ${x.expected_page}`}{x.rank !== 1 && x.top && `. First result was ${sourceName(x.top)}`}</p></div>{x.rank ? <Badge tone={x.rank === 1 ? 'green' : 'blue'}>Found at {x.rank}</Badge> : <Badge tone="red">Not found</Badge>}<IconButton label="Delete question" icon={Trash2} onClick={async () => { try { setData(await api.del(`/api/courses/${id}/evaluation/${x.id}`)) } catch (e) { setFail(message(e)) } }} /></div>))}</Card>}
      <p className="text-xs text-ink-2">Retriever: {data.retriever}</p>
    </div>
  )
}
