import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/app/providers/AuthProvider'
import { CalendarProvider } from '@/app/providers/CalendarProvider'
import { ThemeProvider } from '@/app/providers/ThemeProvider'
import AuthLayout from '@/app/layouts/AuthLayout'
import UserLayout from '@/app/layouts/UserLayout'

import { Omnia } from '@/platform/Omnia'
import { AccessProvider, useAccess } from '@/platform/Access'

const Security = lazy(()=>import('./platform/Security'))
const Profile = lazy(() => import('@/platform/Profile'))
const Messages = lazy(() => import('@/platform/Messages'))
const Search = lazy(() => import('@/platform/Insights').then(m=>({default:m.Search})))
const Reports = lazy(() => import('@/platform/Insights').then(m=>({default:m.Reports})))
const Notifications = lazy(() => import('@/platform/Insights').then(m=>({default:m.Notifications})))
const Focus = lazy(() => import('@/platform/Focus'))
const Planner = lazy(() => import('@/platform/PlannerPage'))
const Admin = lazy(() => import('@/platform/Admin'))
const CalendarPage = lazy(() => import('@/pages/CalendarPage').then(module => ({ default: module.CalendarPage })))
const DashboardPage = lazy(() => import('@/pages/DashboardPage').then(module => ({ default: module.DashboardPage })))
const DailyFlowPage = lazy(() => import('@/pages/DailyFlowPage').then(module => ({ default: module.DailyFlowPage })))
const LoginPage = lazy(() => import('@/pages/LoginPage').then(module => ({ default: module.LoginPage })))
const RoutinePage = lazy(() => import('@/pages/RoutinePage').then(module => ({ default: module.default })))
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(module => ({ default: module.SettingsPage })))

const AppRoutes = () => {
  const { isAuthenticated, loading, user } = useAuth()

  const { permissions, available, flags } = useAccess()
  if (loading) {
    return <div role="status" className="calendar-loading">Carregando...</div>
  }

  return (
    <Suspense fallback={<div role="status" className="calendar-loading">Carregando página...</div>}>
      <Routes>
        <Route
          element={isAuthenticated ? <Navigate to="/calendar" replace /> : <AuthLayout />}
        >
          <Route path="/login" element={<LoginPage key="login" />} />
          <Route path="/register" element={<LoginPage key="register" initialMode="register" />} />
        </Route>
        <Route path="/admin/:section?" element={isAuthenticated && permissions.includes('requests.read')
          ? <Admin /> : <Navigate to={isAuthenticated ? '/overview' : '/login'} replace />} />
        <Route
          element={isAuthenticated ? <UserLayout /> : <Navigate to="/login" replace />}
        >
          <Route path="/" element={<Navigate to="/calendar" replace />} />
          <Route path="/overview" element={<DashboardPage />} />
          <Route path="/flow" element={<DailyFlowPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/agenda/:date?" element={<Navigate to="/calendar" replace />} />
          <Route path="/calendars" element={<Navigate to="/calendar" replace />} />
          <Route path="/routine" element={<RoutinePage />} />
          <Route path="/security" element={<Security />} />
          {available && <Route path="/profile" element={<Profile />} />}
          {available && <Route path="/feedback" element={<Messages />} />}
          {available && <Route path="/notifications" element={<Notifications />} />}
          {flags.search && <Route path="/search" element={<Search />} />}
          {flags.reports && <Route path="/reports" element={<Reports />} />}
          {flags.focus && <Route path="/focus" element={<Focus />} />}
          {available && (['tasks','habits','categories','notes','goals'] as const).map(kind =>
            flags[kind] !== false && <Route key={kind} path={'/'+kind} element={<Planner key={kind} kind={kind} />} />)}
          <Route path="/settings" element={<SettingsPage userId={user?.id ?? ''} />} />
        </Route>
        <Route
          path="*"
          element={<Navigate to={isAuthenticated && user ? '/calendar' : '/login'} replace />}
        />
      </Routes>
    </Suspense>
  )
}

function App() {
  return (
    <AuthProvider>
      <AccessProvider>
        <ThemeProvider>
          <CalendarProvider>
            <Omnia />
            <AppRoutes />
          </CalendarProvider>
        </ThemeProvider>
      </AccessProvider>
    </AuthProvider>
  )
}

export default App
