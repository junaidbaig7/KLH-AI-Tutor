import { cx } from './ui'

export type Mood = 'idle' | 'speaking' | 'listening' | 'thinking' | 'celebrating'
const LABEL: Record<Mood, string> = { idle: 'ready', speaking: 'speaking', listening: 'listening', thinking: 'thinking', celebrating: 'celebrating' }

/** The KLH robot tutor. One small SVG; its face and arms show what the tutor is doing. */
export function Robot({ mood = 'idle', className }: { mood?: Mood; className?: string }) {
  const blue = '#4F7DF3', soft = '#DBEAFE', pale = '#EFF6FF', violet = '#8B5CF6'
  const happy = mood === 'celebrating'
  return (
    <svg viewBox="0 0 200 220" className={cx('block', className)} role="img" aria-label={`Robot tutor, ${LABEL[mood]}`}>
      <ellipse cx="100" cy="209" rx="44" ry="5" fill="#E2E8F0" />
      <g className="robot-body">
        <path d="M100 38V20" stroke={blue} strokeWidth="4" strokeLinecap="round" />
        <circle cx="100" cy="15" r="7" fill={mood === 'listening' ? blue : violet} className={mood === 'listening' ? 'robot-ear' : undefined} />
        {/* arms */}
        <g className={mood === 'speaking' || happy ? 'robot-arm-wave' : undefined}>
          <path d={mood === 'speaking' || happy ? 'M64 160C44 154 34 140 28 122' : 'M64 158C48 164 42 176 42 188'} fill="none" stroke={blue} strokeWidth="7" strokeLinecap="round" />
          <circle cx={mood === 'speaking' || happy ? 27 : 42} cy={mood === 'speaking' || happy ? 118 : 190} r="7.5" fill="#fff" stroke={blue} strokeWidth="4" />
        </g>
        <path d={happy ? 'M136 160C156 154 166 140 172 122' : mood === 'thinking' ? 'M136 162C158 162 158 142 138 134' : 'M136 158C152 164 158 176 158 188'} fill="none" stroke={blue} strokeWidth="7" strokeLinecap="round" />
        <circle cx={happy ? 173 : mood === 'thinking' ? 134 : 158} cy={happy ? 118 : mood === 'thinking' ? 131 : 190} r="7.5" fill="#fff" stroke={blue} strokeWidth="4" />
        {/* body */}
        <rect x="62" y="136" width="76" height="62" rx="24" fill="#fff" stroke={blue} strokeWidth="4" />
        <rect x="80" y="156" width="40" height="21" rx="8" fill={pale} />
        <text x="100" y="171" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={blue} fontFamily="Inter Variable, sans-serif">KLH</text>
        {/* head */}
        {[30, 170].map((x) => <rect key={x} x={x - 8} y="72" width="16" height="30" rx="8" fill={mood === 'listening' ? violet : soft} className={mood === 'listening' ? 'robot-ear' : undefined} />)}
        <rect x="34" y="38" width="132" height="98" rx="40" fill="#fff" stroke={blue} strokeWidth="4" />
        <rect x="50" y="55" width="100" height="64" rx="28" fill={pale} />
        {happy ? (
          <g fill="none" stroke={blue} strokeWidth="5" strokeLinecap="round"><path d="M70 86q8-10 16 0" /><path d="M114 86q8-10 16 0" /></g>
        ) : (
          <g fill={blue}>
            {[78, 122].map((x) => (
              <g key={x} className="robot-eye">
                <ellipse cx={x} cy={mood === 'thinking' ? 79 : 83} rx="7" ry={mood === 'listening' ? 9.5 : 8.5} />
                <circle cx={x + 2.4} cy={mood === 'thinking' ? 75 : 80} r="2.4" fill="#fff" />
              </g>
            ))}
          </g>
        )}
        {mood === 'speaking' ? <rect x="89" y="98" width="22" height="12" rx="6" fill={blue} className="robot-mouth-talk" />
          : mood === 'thinking' ? <path d="M93 105h14" stroke={blue} strokeWidth="4.5" strokeLinecap="round" />
          : <path d={happy ? 'M86 98q14 16 28 0' : 'M90 101q10 9 20 0'} fill="none" stroke={blue} strokeWidth="4.5" strokeLinecap="round" />}
        {mood === 'thinking' && [0, 1, 2].map((i) => <circle key={i} className="robot-dot" style={{ animationDelay: `${i * 0.2}s` }} cx={168 + i * 11} cy={36 - i * 5} r={3.6} fill={violet} />)}
        {happy && [[22, 40], [182, 52], [34, 92]].map(([x, y]) => <path key={x} d={`M${x} ${y - 7}l2 5 5 2-5 2-2 5-2-5-5-2 5-2z`} fill={violet} />)}
      </g>
    </svg>
  )
}
