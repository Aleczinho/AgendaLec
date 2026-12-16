import { Activity } from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { CalendarDays, CalendarClock, LayoutDashboard, LogOut, Settings, ListChecks, Menu, Plus, Search, ShieldCheck, User, Bell, Repeat, Target, Timer, Notebook, ChartColumn, MessageSquare } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'

import { Dialog } from '@/components/ui/Dialog'
import { useAccess } from '@/platform/Access'

const primary = [
  { to: '/overview', label: 'Visão geral', icon: LayoutDashboard },
  { to: '/calendar', label: 'Calendário', icon: CalendarDays },
  { to: '/tasks', label: 'Tarefas', icon: ListChecks },
]
const extra = [
  { to:'/security',label:'Segurança',icon:ShieldCheck },
  { to: '/flow', label: 'Flow do dia', icon: Activity },
  { to: '/routine', label: 'Rotina', icon: CalendarClock },
  { to: '/habits', label: 'Hábitos', icon: Repeat },
  { to: '/goals', label: 'Metas', icon: Target },
  { to: '/focus', label: 'Modo foco', icon: Timer },
  { to: '/notes', label: 'Anotações', icon: Notebook },
  { to: '/reports', label: 'Relatórios', icon: ChartColumn },
  { to: '/notifications', label: 'Notificações', icon: Bell },
  { to: '/profile', label: 'Minha conta', icon: User },
  { to: '/feedback', label: 'Feedback', icon: MessageSquare },
  { to: '/settings', label: 'Configurações', icon: Settings },
]

const UserLayout = () => {
  const { logout, displayName, email } = useAuth()
  const navigate = useNavigate()
  const [logoutError, setLogoutError] = useState('')
  const [collapsed, setCollapsed] = useState(() => window.matchMedia('(min-width: 768px) and (max-width: 1023px)').matches)
  useEffect(() => {
    const tablet = window.matchMedia('(min-width: 768px) and (max-width: 1023px)')
    const update = () => { setCollapsed(tablet.matches); setTip(undefined) }
    tablet.addEventListener('change',update)
    return () => tablet.removeEventListener('change',update)
  },[])
  const {available,permissions,flags}=useAccess()
  const [menu,setMenu]=useState<'more'|'tools'|'create'|null>(null)
  const secondary=extra.filter(entry=>available?flags[entry.to.slice(1)]!==false:['/routine','/settings','/security'].includes(entry.to))
  if(permissions.includes('requests.read')) secondary.push({to:'/admin',label:'Administração',icon:ShieldCheck})
  const { pathname } = useLocation()
  const [tip, setTip] = useState<{ label: string; top: number }>()
  const showTip = (target: EventTarget) => {
    if (!collapsed) return
    const link = target instanceof Element && target.closest<HTMLElement>('.sidebar-link')
    const label = link && link.getAttribute('aria-label')
    setTip(label ? { label, top: link.getBoundingClientRect().top } : undefined)
  }
  const accountRoutes = ['/notifications', '/profile', '/security', '/settings', '/admin']
  const accountLinks = secondary.filter(item => accountRoutes.includes(item.to))
  const tools = secondary.filter(item => item.to !== '/routine' && !accountRoutes.includes(item.to))
  const menuLink = ({to,label,icon:Icon}: typeof primary[number]) =>
    <NavLink key={to} to={to} onClick={()=>setMenu(null)} className="sidebar-link"><Icon size={18}/>{label}</NavLink>
  const navigation = [
    ...primary.filter(entry => available || entry.to !== '/tasks'),
    ...secondary.filter(item => item.to === '/routine'),
  ]
  const renderLink = ({ to, label, icon: Icon }: typeof primary[number]) => (
    <NavLink
      to={to}
      key={to}
      end={to === '/calendar'}
      aria-label={label}
      className={({ isActive }) => `sidebar-link${secondary.some(item=>item.to===to)?' secondary':''}${isActive ? ' is-active' : ''}`}
    >
      <Icon size={19} strokeWidth={1.8} />
      <span>{label}</span>
    </NavLink>
  )
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if (e.key === 'Escape') setTip(undefined)
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&flags.search&&!document.querySelector('dialog[open]')){
        e.preventDefault()
        navigate('/search')
      }
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[flags,navigate])
  const handleLogout = async () => {
    setLogoutError('')
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      console.error('Unable to sign out:', error)
      setLogoutError('Não foi possível encerrar a sessão. Tente novamente.')
    }
  }

  return (
    <div className={collapsed ? 'app-shell compact' : 'app-shell'}>
      <aside className="app-sidebar" onScroll={() => setTip(undefined)}>
        <div className="brand-lockup desktop-brand">
          <button type="button" className="brand-mark" aria-expanded={!collapsed}
            aria-controls="primary-navigation" aria-label={collapsed?'Expandir menu':'Recolher menu'}
            title={collapsed?'Expandir menu':'Recolher menu'}
            onClick={()=>{ setTip(undefined); setCollapsed(value=>!value) }}>
            <CalendarDays size={21} aria-hidden/>
          </button>
          <NavLink to="/calendar">Agenda<span className="brand-accent">Lec</span></NavLink>
        </div>
        <nav id="primary-navigation" className="sidebar-navigation platform-nav" aria-label="Navegação principal"
          onPointerOver={e => showTip(e.target)} onPointerLeave={() => setTip(undefined)}
          onFocus={e => showTip(e.target)} onBlur={() => setTip(undefined)}>
          {available&&<button className="sidebar-link desktop-tool" onClick={()=>setMenu('create')} aria-label="Criar"><Plus size={19}/><span>Criar</span></button>}
          {flags.search&&<NavLink className="sidebar-link desktop-tool" to="/search" aria-label="Buscar"><Search size={19}/><span>Buscar · Ctrl K</span></NavLink>}
          {navigation.map(renderLink)}
          {tools.length > 0 && <button aria-label="Produtividade e feedback" aria-haspopup="dialog"
            className={`sidebar-link desktop-tool group-menu${tools.some(item => item.to === pathname) ? ' is-active' : ''}`}
            onClick={() => setMenu('tools')}><Menu size={19}/><span>Produtividade</span></button>}

          {accountLinks.map(renderLink)}
          <button aria-haspopup="dialog" className={`sidebar-link more${secondary.some(item => item.to === pathname) ? ' is-active' : ''}`} onClick={()=>setMenu('more')}><Menu size={19}/><span>Mais</span></button>
        </nav>

        <div className="sidebar-account">
          <div className="account-avatar" aria-hidden="true">
            {(displayName || email || 'A').charAt(0).toUpperCase()}
          </div>
          <div className="account-details">
            <strong>{displayName || 'Minha conta'}</strong>
            <span>{email}</span>
          </div>
          <button type="button" className="icon-button logout-button" onClick={() => void handleLogout()} aria-label="Sair" title="Sair">
            <LogOut size={18} />
          </button>
        </div>
        {tip && <span aria-hidden="true" className="rail-tip" style={{top:tip.top}}>{tip.label}</span>}
      </aside>

      <main className="app-main">
        <div className="mobile-topbar">
          <span className="brand-lockup"><CalendarDays size={18} /> AgendaLec</span>
          <div className="tools">
          {flags.search&&<NavLink className="icon-button" to="/search" title="Buscar"><Search size={17}/></NavLink>}
          {available&&<button className="icon-button" title="Criar" onClick={()=>setMenu('create')}><Plus size={18}/></button>}
          <button className="icon-button" title="Sair" onClick={() => void handleLogout()}><LogOut size={18} /></button>
          </div>
        </div>
        {menu&&<Dialog titleId="menu-title" onClose={()=>setMenu(null)}>
          <div className="event-form-card destination-menu">
            <div className="tools"><h2 id="menu-title">{menu === 'tools' ? 'Produtividade' : menu === 'more' ? 'Mais' : 'Criar'}</h2>
              <button className="btn btn-secondary" onClick={()=>setMenu(null)}>Fechar</button></div>
            {menu === 'more' ? <>
              <h3 className="eyebrow">Produtividade</h3>
              {secondary.filter(item=>!accountRoutes.includes(item.to)).map(menuLink)}
              <h3 className="eyebrow">Conta e acesso</h3>
              {accountLinks.map(menuLink)}
            </> : (menu === 'tools' ? tools : [
              {to:'/calendar?new=event',label:'Compromisso',icon:CalendarDays},
              {to:'/tasks?edit=new',label:'Tarefa',icon:ListChecks},
              {to:'/routine?new=rule',label:'Rotina',icon:CalendarClock},
              ...secondary.filter(i=>['/goals','/habits','/notes'].includes(i.to)).map(i=>({...i,to:i.to+'?edit=new'}))
            ]).map(menuLink)}
          </div>
        </Dialog>}
        {logoutError && <p role="alert" className="inline-error app-notice">{logoutError}</p>}
        <Outlet />
      </main>
    </div>
  )
}

export default UserLayout
