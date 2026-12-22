import { api } from './api'

/**
 * Speaks one piece of text at a time.
 * Order: recorded clip (if asked for and available) -> browser voice -> captions with natural timing.
 * Pausing is done by stopping and remembering the position, because the browser's own pause is unreliable.
 */
export interface SpeakOptions { rate: number; from?: number; clip?: { url: string; duration_s: number } | null; onSilent?: () => void; onVoice?: () => void }

const WPM = 145
const synth: SpeechSynthesis | undefined = typeof window === 'undefined' ? undefined : window.speechSynthesis
let clipCache = new Map<string, Promise<string>>()

export function clearClips() {
  clipCache.forEach((p) => p.then(URL.revokeObjectURL, () => {}))
  clipCache = new Map()
}
function clipUrl(url: string) {
  if (!clipCache.has(url)) {
    const p = api.blob(url).then((b) => URL.createObjectURL(b))
    p.catch(() => clipCache.delete(url))
    clipCache.set(url, p)
  }
  return clipCache.get(url)!
}
export const preloadClip = (url?: string) => { if (url) clipUrl(url).catch(() => {}) }

function pickVoice(): SpeechSynthesisVoice | undefined {
  const v = synth?.getVoices() ?? []
  const score = (x: SpeechSynthesisVoice) => {
    const lang = x.lang.replace('_', '-')
    if (!lang.startsWith('en')) return -1
    return (lang === 'en-IN' ? 8 : lang === 'en-GB' ? 3 : lang === 'en-US' ? 2 : 1) + (x.localService ? 2 : 0) + (/rishi|veena|google|samantha|daniel/i.test(x.name) ? 1 : 0)
  }
  return v.filter((x) => score(x) >= 0).sort((a, b) => score(b) - score(a))[0]
}
synth?.getVoices()

export class Speaker {
  private run = 0
  private audio: HTMLAudioElement | null = null
  private timer = 0
  private live: SpeechSynthesisUtterance | null = null
  private finish: ((done: boolean) => void) | null = null
  private silent = false
  /** Character position in the current text, used to resume in the right place. */
  offset = 0
  private clock: (() => number) | null = null

  /** Resolves true when the text was finished, false when it was stopped. */
  speak(text: string, o: SpeakOptions): Promise<boolean> {
    this.stop()
    const id = ++this.run
    this.offset = Math.min(o.from ?? 0, text.length)
    return new Promise((resolve) => {
      this.finish = resolve
      const done = () => { if (id === this.run) { this.offset = 0; this.end(true) } }
      if (o.clip) this.playClip(id, text, o, done)
      else this.browserVoice(id, text, o, done)
    })
  }

  private end(ok: boolean) {
    const f = this.finish
    this.finish = null
    this.clock = null
    clearTimeout(this.timer)
    f?.(ok)
  }

  stop() {
    if (this.clock) this.offset = this.clock()
    this.run++
    if (this.audio) { this.audio.pause(); this.audio = null }
    if (this.live) { this.live = null; synth?.cancel() }
    this.end(false)
  }

  private async playClip(id: number, text: string, o: SpeakOptions, done: () => void) {
    try {
      const src = await clipUrl(o.clip!.url)
      if (id !== this.run) return
      const a = new Audio(src)
      this.audio = a
      a.playbackRate = o.rate
      a.preservesPitch = true
      const total = o.clip!.duration_s
      a.currentTime = (this.offset / Math.max(1, text.length)) * total
      this.clock = () => Math.floor((a.currentTime / total) * text.length)
      a.onended = done
      a.onerror = () => id === this.run && this.browserVoice(id, text, o, done)
      await a.play()
      o.onVoice?.()
    } catch {
      if (id === this.run) { this.audio = null; this.clock = null; this.browserVoice(id, text, o, done) }
    }
  }

  private browserVoice(id: number, text: string, o: SpeakOptions, done: () => void) {
    if (!synth || this.silent) return this.captions(id, text, o, done)
    // One utterance per sentence: long utterances are cut off by some browsers
    const start = this.offset
    const parts: { at: number; s: string }[] = []
    for (const m of text.slice(start).matchAll(/[^.!?]+(?:[.!?]+(?!\s|$)[^.!?]*)*[.!?]*\s*/g)) if (m[0].trim()) parts.push({ at: start + m.index, s: m[0] })
    let i = 0
    const next = () => {
      if (id !== this.run) return
      if (i >= parts.length) return done()
      const p = parts[i++]
      this.offset = p.at
      const u = new SpeechSynthesisUtterance(p.s.trim())
      const v = pickVoice()
      if (v) u.voice = v
      u.lang = v?.lang ?? 'en-IN'
      u.rate = o.rate * 0.95
      let started = false
      const asked = performance.now()
      const least = p.s.trim().length > 12 ? ((p.s.length * 10) / WPM / o.rate) * 200 : 0 // a fifth of the natural time
      u.onstart = () => { started = true; o.onVoice?.() }
      u.onboundary = (e) => { if (id === this.run) this.offset = p.at + e.charIndex }
      u.onend = () => {
        if (id !== this.run) return
        // Some browsers report the end at once without speaking. Do not race through the lesson.
        if (!started || performance.now() - asked < least) return this.goSilent(id, text, o, done)
        clearTimeout(this.timer)
        next()
      }
      u.onerror = () => { if (id === this.run) this.goSilent(id, text, o, done) }
      this.live = u // keep a reference, or the browser may drop the events
      synth.speak(u)
      this.timer = window.setTimeout(() => { if (id === this.run && !started) this.goSilent(id, text, o, done) }, 3500)
    }
    next()
  }

  private goSilent(id: number, text: string, o: SpeakOptions, done: () => void) {
    clearTimeout(this.timer)
    this.live = null
    synth?.cancel()
    this.silent = true
    this.captions(id, text, o, done)
  }

  /** Let the next explicit Play try the voice again. */
  retryVoice() { this.silent = false }

  private captions(id: number, text: string, o: SpeakOptions, done: () => void) {
    if (id !== this.run) return
    o.onSilent?.()
    const from = this.offset
    const cps = ((WPM * 6) / 60) * o.rate
    const t0 = performance.now()
    this.clock = () => Math.min(text.length, Math.floor(from + ((performance.now() - t0) / 1000) * cps))
    this.timer = window.setTimeout(done, Math.max(900, ((text.length - from) / cps) * 1000))
  }
}
