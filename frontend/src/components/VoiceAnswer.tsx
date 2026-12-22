import { Mic, Square } from 'lucide-react'
import { useRef } from 'react'
import { useSpeechInput } from '../hooks/useSpeechInput'
import { Button, Textarea } from './ui'

/** An answer box that can be spoken into or typed in. Speech is added to what is already there. */
export function VoiceAnswer({ id, value, onChange, onSpoken, rows = 4, placeholder = 'Speak or type your answer', disabled }: {
  id?: string; value: string; onChange: (v: string) => void; onSpoken?: () => void; rows?: number; placeholder?: string; disabled?: boolean
}) {
  const base = useRef('')
  const mic = useSpeechInput((t) => { onChange(`${base.current} ${t}`.trim()); onSpoken?.() }, true)
  return (
    <div>
      <Textarea id={id} aria-label={id ? undefined : 'Your answer'} rows={rows} maxLength={4000} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {mic.supported && (
        <div className="mt-2 flex items-center gap-3">
          <Button small variant="secondary" icon={mic.listening ? Square : Mic} disabled={disabled} onClick={() => { if (mic.listening) mic.stop(); else { base.current = value; mic.start() } }}>{mic.listening ? 'Stop recording' : 'Answer by voice'}</Button>
          {mic.listening && <span className="text-sm text-error" role="status">Listening</span>}
        </div>
      )}
      {mic.error && <p className="mt-2 text-sm text-warning">{mic.error}</p>}
    </div>
  )
}
