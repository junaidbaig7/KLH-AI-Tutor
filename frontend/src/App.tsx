import { lazy, Suspense } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Robot } from './components/Robot'
import { LinkButton, Spinner } from './components/ui'
import { useAuth } from './context'
import AppLayout from './layouts/AppLayout'
import Auth from './pages/Auth'
import Landing from './pages/Landing'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Courses = lazy(() => import('./pages/Courses'))
const CoursePage = lazy(() => import('./pages/CoursePage'))
const Teach = lazy(() => import('./pages/Teach'))
const Ask = lazy(() => import('./pages/Ask'))
const Practice = lazy(() => import('./pages/Practice'))
const Feedback = lazy(() => import('./pages/Feedback'))
const ProgressPage = lazy(() => import('./pages/ProgressPage'))
const Settings = lazy(() => import('./pages/Settings'))
const Admin = lazy(() => import('./pages/Admin'))
const FacultyHome = lazy(() => import('./pages/faculty/FacultyHome'))
const FacultyCourse = lazy(() => import('./pages/faculty/FacultyCourse'))
const LessonEditor = lazy(() => import('./pages/faculty/LessonEditor'))

function Guard({ roles }: { roles?: string[] }) {
  const { user, ready, leftByChoice } = useAuth()
  const loc = useLocation()
  if (!ready) return <Spinner />
  if (!user) return <Navigate to="/login" replace state={leftByChoice() ? null : { from: loc.pathname + loc.search }} />
  if (roles && !roles.includes(user.role)) return <Message title="403: this page is for faculty" text="Your account does not have access. The server applies the same rule to every request." />
  return <Outlet />
}
const Message = ({ title, text }: { title: string; text: string }) => (
  <div className="flex flex-col items-center px-6 py-16 text-center"><Robot className="w-32" /><h1 className="mt-6 text-2xl font-semibold">{title}</h1><p className="mt-2 max-w-md text-ink-2">{text}</p><LinkButton to="/dashboard" className="mt-6">Go to the dashboard</LinkButton></div>
)

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Auth mode="login" />} />
        <Route path="/register" element={<Auth mode="register" />} />
        <Route element={<Guard />}>
          <Route path="/learn/:id" element={<Teach />} />
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/courses/:id" element={<CoursePage />} />
            <Route path="/ask" element={<Ask />} />
            <Route path="/practice" element={<Practice />} />
            <Route path="/feedback" element={<Feedback />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/settings" element={<Settings />} />
            <Route element={<Guard roles={['faculty', 'admin']} />}>
              <Route path="/faculty" element={<FacultyHome />} />
              <Route path="/faculty/courses/:id" element={<FacultyCourse />} />
              <Route path="/faculty/lessons/:id" element={<LessonEditor />} />
            </Route>
            <Route element={<Guard roles={['admin']} />}><Route path="/admin" element={<Admin />} /></Route>
          </Route>
        </Route>
        <Route path="*" element={<Message title="Page not found" text="The address may be wrong, or the page may have moved." />} />
      </Routes>
    </Suspense>
  )
}
