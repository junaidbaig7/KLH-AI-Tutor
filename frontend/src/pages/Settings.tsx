import { useState } from 'react'
import { StatusBadge } from '../components/common'
import { Card, PageHeader, Spinner, Switch } from '../components/ui'
import { useAuth, useToast } from '../context'
import { message } from '../services/api'

export default function Settings() {
  const { user, status, setOffline } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!status) return <Spinner />
  const change = async (on: boolean, scope: 'me' | 'everyone') => { setBusy(true); try { await setOffline(on, scope); toast(on ? 'Cloud AI is off. Lessons and answers now run on this computer.' : 'Cloud AI is allowed again.') } catch (e) { toast(message(e), 'error') } finally { setBusy(false) } }
  const row = (k: string, v: string) => <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3"><dt className="text-ink-2">{k}</dt><dd className="font-medium">{v}</dd></div>
  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings" />
      <Card className="p-6">
        <div className="flex items-start justify-between gap-6"><div><h2 className="font-medium">Offline mode</h2><p className="mt-1 text-sm text-ink-2">Use only this computer for lessons and answers. Nothing is sent to a cloud AI.</p></div><Switch label="Offline mode" checked={status.offline_mode} disabled={busy} onChange={(v) => change(v, 'me')} /></div>
        {user!.role === 'admin' && <div className="mt-6 flex items-start justify-between gap-6 border-t border-line pt-6"><div><h2 className="font-medium">Kill switch</h2><p className="mt-1 text-sm text-ink-2">Turn cloud AI off for every user.</p></div><Switch label="Turn cloud AI off for everyone" checked={status.kill_switch} disabled={busy} onChange={(v) => change(v, 'everyone')} /></div>}
      </Card>
      <Card className="mt-6 p-6">
        <div className="flex items-center justify-between gap-4"><h2 className="font-medium">System status</h2><StatusBadge link={false} /></div>
        <p className="mt-2 text-sm text-ink-2">{status.detail}</p>
        <dl className="mt-4 divide-y divide-line border-t border-line text-sm">
          {row('Gemini', status.gemini_configured ? (status.state === 'online' ? `Connected (${status.gemini_model})` : 'Key configured, not in use') : 'No API key configured')}
          {row('Local model', status.local_model ?? 'Not installed')}
          {row('Course search', status.retrieval === 'hybrid' ? 'Meaning and keywords, on this computer' : 'Keywords, on this computer')}
          {row('Recorded voice', status.recorded_voice ? 'Available' : 'Not available, browser voice is used')}
        </dl>
        {!status.gemini_configured && user!.role !== 'student' && <p className="mt-4 text-sm text-ink-2">To use Gemini, add GEMINI_API_KEY to backend/.env and restart the backend.</p>}
      </Card>
      <Card className="mt-6 p-6"><h2 className="font-medium">Account</h2><dl className="mt-3 divide-y divide-line text-sm">{row('Name', user!.name)}{row('Email', user!.email)}{row('Role', user!.role[0].toUpperCase() + user!.role.slice(1))}</dl></Card>
    </div>
  )
}
