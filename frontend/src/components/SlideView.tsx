import { ArrowRight, Lightbulb, Sparkles } from 'lucide-react'
import { Fragment } from 'react'
import type { Segment, Slide } from '../types'
import { groupSources } from './common'
import { cx } from './ui'

/** One lesson slide. `active` is the line being spoken; it is the only thing that controls highlighting. */
export function SlideView({ slide, total, course, topic, notice, active, speaking, onPick }: {
  slide: Slide; total: number; course: string; topic: string; notice?: string | null; active?: Segment; speaking?: boolean; onPick?: (segment: number) => void
}) {
  const on = (kind: Segment['kind'], i: number | null = null) => !!speaking && active?.kind === kind && active.bullet === i
  const numbered = slide.layout === 'worked_example'
  const bullet = (i: number) => {
    const b = slide.bullets[i], hot = on('bullet', i)
    const inner = (
      <>
        {numbered ? <span className={cx('mt-[0.05em] grid size-[1.55em] shrink-0 place-items-center rounded-full text-[0.8em] font-medium transition-colors', hot ? 'bg-primary text-white' : 'bg-primary-light text-info')}>{i + 1}</span>
          : <span className={cx('mt-[0.52em] size-[0.42em] shrink-0 rounded-full transition-colors', hot ? 'bg-info' : 'bg-primary/50')} />}
        <span>{b.text}</span>
      </>
    )
    const cls = cx('flex w-full items-start gap-[0.7em] rounded-[10px] px-[0.7em] py-[0.42em] text-left transition-colors duration-200', hot ? 'bg-primary-soft font-medium text-info' : onPick && 'hover:bg-bg')
    return (
      <li key={i} aria-current={hot || undefined}>
        {onPick ? <button type="button" title="Explain this point" className={cls} onClick={() => onPick(slide.segments.findIndex((s) => s.kind === 'bullet' && s.bullet === i))}>{inner}</button> : <div className={cls}>{inner}</div>}
      </li>
    )
  }
  const list = (idx: number[]) => <ul className="space-y-[0.25em]">{idx.map(bullet)}</ul>
  const all = slide.bullets.map((_, i) => i)
  const cites = groupSources(slide.citations)
  const example = slide.example && (
    <div className={cx('rounded-xl px-[1em] py-[0.8em] text-[0.86em] transition-shadow', 'bg-lavender/55', on('example') && 'ring-2 ring-violet/40')}>
      <p className="mb-[0.2em] flex items-center gap-1.5 font-medium text-violet"><Lightbulb className="size-[1.1em]" />Example</p>{slide.example}
    </div>
  )
  return (
    <div className="@container w-full">
      <article className="flex min-h-[56.25cqw] flex-col rounded-2xl border border-line bg-card px-[4.5%] py-[3.2%] text-[clamp(14px,2.05cqw,21px)] leading-[1.45] shadow-soft" aria-label={`Slide ${slide.slide_number} of ${total}`}>
        <header className="mb-[0.9em] flex items-start justify-between gap-4">
          <h2 className={cx('text-[1.6em] leading-[1.2] font-semibold transition-colors', on('intro') && 'text-info')}>{slide.title}</h2>
          <span className="mt-[0.3em] shrink-0 rounded-md bg-primary px-[0.7em] py-[0.15em] text-[0.7em] font-semibold text-white">KLH</span>
        </header>
        {slide.slide_number === 1 && notice && <p className="mb-[0.8em] text-[0.82em] text-warning">{notice}</p>}
        {slide.flow && (
          <ol className="mb-[1em] flex flex-wrap items-stretch gap-x-[0.5em] gap-y-2 text-[0.78em]">
            {slide.flow.map((f, i) => (
              <Fragment key={i}>
                {i > 0 && <li aria-hidden className="flex items-center text-primary"><ArrowRight className="size-[1.2em]" /></li>}
                <li className="flex min-w-[6.5em] flex-1 items-center justify-center rounded-[10px] border border-primary-light bg-primary-soft px-[0.7em] py-[0.6em] text-center font-medium">{f}</li>
              </Fragment>
            ))}
          </ol>
        )}
        <div className="flex flex-1 flex-col justify-center">
          {slide.layout === 'compare' && slide.columns ? (
            <div className="grid gap-[1em] @xl:grid-cols-2">
              {[0, 1].map((k) => (
                <section key={k} className="rounded-xl border border-line p-[0.8em]">
                  <h3 className={cx('mb-[0.4em] px-[0.7em] font-medium', k ? 'text-violet' : 'text-info')}>{slide.columns![k]}</h3>
                  {list(all.filter((i) => (slide.bullets[i].column ?? 0) === k))}
                </section>
              ))}
              {example && <div className="@xl:col-span-2">{example}</div>}
            </div>
          ) : (
            <div className={cx('grid items-center gap-[1.2em]', example && '@2xl:grid-cols-[1.75fr_1fr]')}>{list(all)}{example}</div>
          )}
        </div>
        {slide.key_takeaway && (
          <p className={cx('mt-[1em] flex items-start gap-[0.6em] rounded-xl px-[1em] py-[0.65em] text-[0.9em] transition-colors', on('takeaway') ? 'bg-primary-light text-info' : 'bg-surface')}>
            <Sparkles className="mt-[0.2em] size-[1.1em] shrink-0 text-primary" /><span>{slide.key_takeaway}</span>
          </p>
        )}
        <footer className="mt-[1em] flex justify-between gap-4 border-t border-line pt-[0.6em] text-[max(11px,0.58em)] text-ink-2">
          <span className="min-w-0 truncate" title={cites.join('; ')}>{course} | {topic}{cites.length > 0 && ` | Source: ${cites.join('; ')}`}</span>
          <span className="shrink-0">{slide.slide_number} / {total}</span>
        </footer>
      </article>
    </div>
  )
}
