import { Loader2, UploadCloud, X, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

// ---------- buttons ----------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const VARIANT: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover disabled:bg-disabled',
  secondary: 'border border-line bg-card text-ink hover:bg-surface disabled:text-disabled',
  ghost: 'text-ink-2 hover:bg-surface disabled:text-disabled',
  danger: 'border border-line bg-card text-error hover:bg-error-soft disabled:text-disabled',
}
const btn = (v: Variant, small?: boolean) =>
  cx('inline-flex items-center justify-center gap-2 rounded-[10px] font-medium whitespace-nowrap transition-colors', small ? 'h-9 px-3 text-sm' : 'h-11 px-5 text-[15px]', VARIANT[v])

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; small?: boolean; loading?: boolean; icon?: LucideIcon }
export function Button({ variant = 'primary', small, loading, icon: Icon, children, className, disabled, type = 'button', ...p }: BtnProps) {
  return (
    <button type={type} disabled={disabled || loading} className={cx(btn(variant, small), className)} {...p}>
      {loading ? <Loader2 size={small ? 15 : 17} className="animate-spin" /> : Icon && <Icon size={small ? 15 : 17} />}
      {children}
    </button>
  )
}
export function LinkButton({ to, variant = 'primary', small, icon: Icon, children, className }: { to: string; variant?: Variant; small?: boolean; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return <Link to={to} className={cx(btn(variant, small), className)}>{Icon && <Icon size={small ? 15 : 17} />}{children}</Link>
}
export function IconButton({ label, icon: Icon, className, ...p }: { label: string; icon: LucideIcon } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} title={label} className={cx('grid size-10 shrink-0 place-items-center rounded-[10px] text-ink-2 transition-colors hover:bg-surface disabled:text-disabled', className)} {...p}><Icon size={19} /></button>
}

// ---------- surfaces ----------
export const Card = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('rounded-2xl border border-line bg-card', className)}>{children}</div>

export function PageHeader({ title, text, action }: { title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight font-semibold">{title}</h1>
        {text && <p className="mt-1.5 max-w-2xl text-ink-2">{text}</p>}
      </div>
      {action}
    </header>
  )
}
export const SectionTitle = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="mb-4 flex min-h-9 items-center justify-between gap-3"><h2 className="text-lg font-medium">{children}</h2>{action}</div>
)

const TONES = { blue: 'bg-primary-soft text-info', gray: 'bg-surface text-ink-2', green: 'bg-mint text-success', amber: 'bg-warning-soft text-warning', red: 'bg-error-soft text-error', violet: 'bg-lavender text-violet' }
export type Tone = keyof typeof TONES
export const Badge = ({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', TONES[tone])}>{children}</span>
)

export function Progress({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value))
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} className={cx('h-1.5 overflow-hidden rounded-full bg-surface', className)}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  )
}

// ---------- states ----------
export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <div className="flex items-center justify-center gap-3 py-16 text-ink-2" role="status"><Loader2 size={20} className="animate-spin text-primary" />{label}</div>
)
export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center">
      <span className="mb-4 grid size-12 place-items-center rounded-xl bg-primary-soft text-primary"><Icon size={22} /></span>
      <h3 className="font-medium">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-ink-2">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
export const ErrorBox = ({ text, retry }: { text: string; retry?: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/20 bg-error-soft px-4 py-3 text-sm text-error">
    <span className="min-w-0 flex-1">{text}</span>{retry && <Button small variant="secondary" onClick={retry}>Try again</Button>}
  </div>
)
export const Notice = ({ children }: { children: ReactNode }) => <p className="rounded-xl bg-warning-soft px-4 py-2.5 text-sm text-warning">{children}</p>

// ---------- forms ----------
const field = 'w-full rounded-[10px] border border-line bg-card px-3.5 text-[15px] text-ink transition-shadow placeholder:text-muted focus:border-primary focus:ring-3 focus:ring-primary-light focus:outline-none disabled:bg-surface disabled:text-ink-2'
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      {children(id)}
      {error ? <p className="mt-1.5 text-sm text-error">{error}</p> : hint && <p className="mt-1.5 text-sm text-ink-2">{hint}</p>}
    </div>
  )
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cx(field, 'h-11', className)} {...p} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cx(field, 'py-2.5', className)} {...p} />
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cx(field, 'h-11 pr-8', className)} {...p} />

export function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-surface p-1">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx('h-9 flex-1 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors', o.value === value ? 'bg-card text-ink shadow-[0_1px_2px_rgb(15_23_42/0.08)]' : 'text-ink-2 hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary' : 'bg-disabled')}>
      <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white transition-transform', checked && 'translate-x-5')} />
    </button>
  )
}

export function FileDrop({ accept, multiple, hint, onFiles, disabled }: { accept: string; multiple?: boolean; hint: string; onFiles: (f: File[]) => void; disabled?: boolean }) {
  const [over, setOver] = useState(false)
  const id = useId()
  return (
    <div>
      <input id={id} type="file" accept={accept} multiple={multiple} disabled={disabled} className="peer sr-only"
        onChange={(e) => { if (e.target.files?.length) onFiles([...e.target.files]); e.target.value = '' }} />
      <label htmlFor={id} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled && e.dataTransfer.files.length) onFiles([...e.dataTransfer.files].slice(0, multiple ? 20 : 1)) }}
        className={cx('flex cursor-pointer flex-col items-center rounded-2xl border border-dashed px-6 py-9 text-center transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-primary',
          over ? 'border-primary bg-primary-soft' : 'border-disabled bg-bg hover:border-primary', disabled && 'pointer-events-none opacity-60')}>
        <UploadCloud size={24} className="mb-2 text-primary" />
        <span className="font-medium">Drop {multiple ? 'files' : 'a file'} here, or choose from your computer</span>
        <span className="mt-1 text-sm text-ink-2">{hint}</span>
      </label>
    </div>
  )
}

// ---------- modal ----------
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.target === ref.current && onClose()} aria-label={title}
      className={cx('m-auto max-h-[88vh] w-[calc(100%-2rem)] animate-fade overflow-hidden rounded-2xl border border-line bg-card p-0 text-ink shadow-soft backdrop:bg-ink/20', wide ? 'max-w-3xl' : 'max-w-lg')}>
      <div className="flex max-h-[88vh] flex-col">
        <div className="flex items-center justify-between border-b border-line py-3 pr-3 pl-6"><h2 className="text-lg font-medium">{title}</h2><IconButton label="Close" icon={X} onClick={onClose} /></div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </dialog>
  )
}
