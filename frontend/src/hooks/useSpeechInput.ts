import { useCallback, useEffect, useRef, useState } from 'react'

const Recognition: any = typeof window === 'undefined' ? null : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition

const WHY: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the browser, or type instead.',
  'service-not-allowed': 'Voice input is not allowed in this browser. Please type instead.',
  'audio-capture': 'No microphone was found. Please type instead.',
  network: 'Voice input needs an internet connection in this browser. Please type instead.',
  'no-speech': 'Nothing was heard. Try again, or type instead.',
}

/** Browser speech-to-text. `onText` receives the full text heard so far. */
export function useSpeechInput(onText: (text: string, final: boolean) => void, continuous = false) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const rec = useRef<any>(null)
  const cb = useRef(onText)
  cb.current = onText

  const stop = useCallback(() => rec.current?.stop(), [])
  const start = useCallback(() => {
    if (!Recognition || rec.current) return
    const r = new Recognition()
    r.lang = 'en-IN'
    r.interimResults = true
    r.continuous = continuous
    r.onresult = (e: any) => {
      let text = '', final = true
      for (const x of e.results) { text += x[0].transcript; final &&= x.isFinal }
      cb.current(text.trim(), final)
    }
    r.onerror = (e: any) => { if (e.error !== 'aborted') setError(WHY[e.error] ?? 'Voice input stopped. Please type instead.') }
    r.onend = () => { rec.current = null; setListening(false) }
    rec.current = r
    setError('')
    try { r.start(); setListening(true) } catch { rec.current = null; setError('Voice input could not start. Please type instead.') }
  }, [continuous])

  useEffect(() => () => { rec.current?.abort(); rec.current = null }, [])
  return { supported: !!Recognition, listening, error, start, stop }
}
