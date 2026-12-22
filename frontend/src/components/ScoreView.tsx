import { Check, Circle } from 'lucide-react'
import type { Score } from '../types'
import { scoreTone } from './common'
import { cx } from './ui'

const RING = { green: 'text-success', amber: 'text-warning', red: 'text-error' }
export function ScoreRing({ value, max = 100, size = 88 }: { value: number; max?: number; size?: number }) {
  const p = value / max, r = 42, c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`Score ${value} out of ${max}`} className={cx('shrink-0', RING[scoreTone(p * 100)])}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-surface)" strokeWidth="8" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 50 50)" opacity={p ? 1 : 0} />
      <text x="50" y="57" textAnchor="middle" fontSize="25" fontWeight="600" fill="var(--color-ink)">{value}{max === 100 && '%'}</text>
    </svg>
  )
}

export function Points({ score }: { score: Score }) {
  const block = (title: string, items: string[], ok: boolean) => items.length > 0 && (
    <div>
      <h4 className="mb-2 text-sm font-medium">{title}</h4>
      <ul className="space-y-1.5 text-sm text-ink-2">
        {items.map((x) => <li key={x} className="flex gap-2">{ok ? <Check size={16} className="mt-0.5 shrink-0 text-success" /> : <Circle size={14} className="mt-1 shrink-0 text-warning" />}{x}</li>)}
      </ul>
    </div>
  )
  return <div className="grid gap-6 sm:grid-cols-2">{block('What you covered', score.covered_points, true)}{block('What was missing', score.missing_points, false)}</div>
}
