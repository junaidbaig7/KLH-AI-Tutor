import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { preloadClip, Speaker } from '../services/speech'
import type { Slide } from '../types'

export type PlayState = 'idle' | 'playing' | 'paused' | 'ended'
interface Options { slides: Slide[]; rate: number; recorded: boolean; onMove: (slide: number, segment: number) => void; onEnd: () => void }

/** Drives the lesson: which slide and line is spoken now. The spoken line is the single source of truth for highlighting. */
export function useNarration({ slides, rate, recorded, onMove, onEnd }: Options) {
  const speaker = useMemo(() => new Speaker(), [])
  const [at, setAt] = useState({ slide: 0, segment: 0 })
  const [state, setState] = useState<PlayState>('idle')
  const [silent, setSilent] = useState(false)
  const run = useRef(0)
  const live = useRef({ slides, rate, recorded, onMove, onEnd, at, state })
  live.current = { slides, rate, recorded, onMove, onEnd, at, state }

  const move = useCallback((slide: number, segment: number) => {
    live.current.at = { slide, segment }
    setAt({ slide, segment })
    live.current.onMove(slide, segment)
  }, [])

  const play = useCallback(async (slide: number, segment: number, from = 0) => {
    const id = ++run.current
    speaker.stop()
    setState('playing')
    let s = slide, g = segment, pos = from
    for (;;) {
      const seg = live.current.slides[s]?.segments[g]
      if (!seg) return
      if (live.current.at.slide !== s || live.current.at.segment !== g) move(s, g)
      const { recorded: rec, rate: r, slides: all } = live.current
      if (rec) preloadClip((all[s].segments[g + 1] ?? all[s + 1]?.segments[0])?.audio?.url)
      const ok = await speaker.speak(seg.speech, { rate: r, from: pos, clip: rec ? seg.audio : null, onSilent: () => setSilent(true), onVoice: () => setSilent(false) })
      if (!ok || id !== run.current) return
      pos = 0
      if (g + 1 < live.current.slides[s].segments.length) g++
      else if (s + 1 < live.current.slides.length) {
        await new Promise((x) => setTimeout(x, 700))
        if (id !== run.current) return
        s++
        g = 0
      } else {
        setState('ended')
        live.current.onEnd()
        return
      }
    }
  }, [move, speaker])

  const halt = useCallback((next: PlayState) => { run.current++; speaker.stop(); setState(next) }, [speaker])
  const pause = useCallback(() => { if (live.current.state === 'playing') halt('paused') }, [halt])
  const resume = useCallback(() => {
    speaker.retryVoice()
    const { at: a, state: st } = live.current
    if (st === 'ended') play(0, 0)
    else play(a.slide, a.segment, st === 'paused' ? speaker.offset : 0)
  }, [play, speaker])

  /** Jump somewhere. Keeps playing if the tutor was speaking, otherwise just shows the place. */
  const goTo = useCallback((slide: number, segment = 0, start = live.current.state === 'playing') => {
    const s = Math.max(0, Math.min(slide, live.current.slides.length - 1))
    if (start) play(s, segment)
    else { halt('idle'); speaker.offset = 0; move(s, segment) }
  }, [halt, move, play, speaker])

  const restore = useCallback((slide: number, segment: number) => { live.current.at = { slide, segment }; setAt({ slide, segment }) }, [])

  useEffect(() => { // a new speed or voice takes effect at once, from the same word
    if (live.current.state === 'playing') { speaker.stop(); play(live.current.at.slide, live.current.at.segment, speaker.offset) }
  }, [rate, recorded, play, speaker])

  useEffect(() => () => { run.current++; speaker.stop() }, [speaker])

  const elapsed = slides.reduce((t, s, i) => t + s.segments.reduce((u, g, j) => u + (i < at.slide || (i === at.slide && j < at.segment) ? g.duration_s : 0), 0), 0)
  return { ...at, state, silent, elapsed, pause, resume, goTo, restore, segment: at.segment }
}
