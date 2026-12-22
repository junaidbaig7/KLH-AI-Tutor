import { Activity, BookOpen, ClipboardCheck, GraduationCap, LayoutDashboard, LineChart, LogOut, Menu, MessageCircleQuestion, PenLine, Settings, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Logo, StatusBadge } from '../components/common'
import { cx, IconButton } from '../components/ui'
import { useAuth } from '../context'

const LEARN = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }, { to: '/courses', label: 'Courses', icon: BookOpen }, { to: '/ask', label: 'Ask the tutor', icon: MessageCircleQuestion },
  { to: '/practice', label: 'Quiz and viva', icon: ClipboardCheck }, { to: '/feedback', label: 'Answer feedback', icon: PenLine }, { to: '/progress', label: 'Progress', icon: LineChart },
]

export default function AppLayout() {
  const { user, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); window.scrollTo(0, 0) }, [pathname])
  const teach = user!.role !== 'student' ? [{ to: '/faculty', label: 'Course packs', icon: GraduationCap }] : []
  if (user!.role === 'admin') teach.push({ to: '/admin', label: 'Requests and cost', icon: Activity })
  const link = ({ to, label, icon: I }: (typeof LEARN)[number]) => (
    <NavLink key={to} to={to} className={({ isActive }) => cx('flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors', isActive ? 'bg-primary-soft text-info' : 'text-ink-2 hover:bg-surface')}>
      <I size={18} strokeWidth={1.9} />{label}
    </NavLink>
  )
  return (
    <div className="min-h-screen lg:pl-60">
      <a href="#main" className="sr-only z-50 rounded-lg bg-card p-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      {open && <div className="fixed inset-0 z-30 bg-ink/20 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cx('fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-card p-4 transition-transform lg:visible lg:translate-x-0', !open && 'invisible -translate-x-full')}>
        <div className="mb-7 flex items-center justify-between px-1 pt-1"><Logo to="/dashboard" /><IconButton label="Close menu" icon={X} className="lg:hidden" onClick={() => setOpen(false)} /></div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto" aria-label="Main">
          {LEARN.map(link)}
          {teach.length > 0 && <p className="mt-6 mb-1 px-3 text-xs font-medium text-ink-2">Teaching</p>}
          {teach.map(link)}
        </nav>
        <div className="mt-4 border-t border-line pt-4">
          {link({ to: '/settings', label: 'Settings', icon: Settings })}
          <div className="mt-3 flex items-center gap-3 px-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-medium text-info">{user!.name[0]?.toUpperCase()}</span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{user!.name}</p><p className="text-xs text-ink-2 capitalize">{user!.role}</p></div>
            <IconButton label="Sign out" icon={LogOut} onClick={signOut} className="size-9" />
          </div>
        </div>
      </aside>
      <div className="flex items-center justify-between px-5 pt-4 sm:px-10 lg:justify-end">
        <IconButton label="Open menu" icon={Menu} className="lg:hidden" onClick={() => setOpen(true)} /><StatusBadge />
      </div>
      <main id="main" className="mx-auto max-w-6xl px-5 pt-4 pb-20 sm:px-10"><Outlet /></main>
    </div>
  )
}
