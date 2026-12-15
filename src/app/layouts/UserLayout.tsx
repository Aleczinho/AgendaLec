import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { CalendarDays, CalendarClock, LayoutDashboard, LogOut, PanelLeft, Settings, ListChecks, Menu, Plus, Search, ShieldCheck, User, Bell, Repeat, Target, Timer, Notebook, ChartColumn, MessageSquare } from 'lucide-react'
import { useAuth } from '@/app/providers/AuthProvider'

import { Dialog } from '@/components/ui/Dialog'
import { useAccess } from '@/platform/Access'

const primary = [
  { to: '/overview', label: 'Visão geral', icon: LayoutDashboard },
  { to: '/flow', label: 'Flow do dia', icon: Activity },
  { to: '/calendar', label: 'Calendário', icon: CalendarDays },
  { to: '/tasks', label: 'Tarefas', icon: ListChecks },
]
const extra = [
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
  const [collapsed, setCollapsed] = useState(false)
  const {available,role,flags}=useAccess()
  const [menu,setMenu]=useState<'more'|'create'|null>(null)
  const secondary=extra.filter(entry=>available?flags[entry.to.slice(1)]!==false:['/routine','/settings'].includes(entry.to))
  if(role==='ADMIN') secondary.push({to:'/admin',label:'Administração',icon:ShieldCheck})
  const navigation=[...primary.filter(entry=>available||entry.to!=='/tasks'),...secondary]
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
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
      <aside className="app-sidebar">
        <NavLink to="/calendar" className="brand-lockup desktop-brand" aria-label="AgendaLec">
          <span className="brand-mark"><CalendarDays size={19} /></span>
          <span>Agenda<span className="brand-accent">Lec</span></span>
        </NavLink>

        <button className="icon-button collapse" aria-expanded={!collapsed} title={collapsed ? 'Expandir menu' : 'Recolher menu'} onClick={() => setCollapsed(!collapsed)}>
          <PanelLeft size={19} />
        </button>
        <nav className={available?'sidebar-navigation platform-nav':'sidebar-navigation'} aria-label="Navegação principal">
          {available&&<button className="sidebar-link desktop-tool" onClick={()=>setMenu('create')} title="Criar"><Plus size={19}/><span>Criar</span></button>}
          {flags.search&&<NavLink className="sidebar-link desktop-tool" to="/search" title="Buscar"><Search size={19}/><span>Buscar · Ctrl K</span></NavLink>}
          {navigation.map(({ to, label, icon: Icon }) => (
            <NavLink
              to={to}
              key={to}
              end={to === '/calendar'}
              title={label}
              aria-label={label}
              className={({ isActive }) => `sidebar-link${available && secondary.some(item=>item.to===to)?' secondary':''}${isActive ? ' is-active' : ''}`}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
          {available&&<button className="sidebar-link more" onClick={()=>setMenu('more')}><Menu size={19}/><span>Mais</span></button>}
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
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Navegação rápida">
        {navigation.map(({ to, label, icon: Icon }) => (
          <NavLink to={to} key={to} onClick={closeMenu} className={({ isActive }) => `mobile-bottom-link${isActive ? ' is-active' : ''}`}>
            <Icon size={19} strokeWidth={1.9} />
            <span>{label === 'Flow do dia' ? 'Flow' : label === 'Visão geral' ? 'Início' : label === 'Calendário' ? 'Agenda' : label === 'Configurações' ? 'Ajustes' : label}</span>
          </NavLink>
        ))}
      </nav>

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
          <div className="event-form-card">
            <div className="tools"><h2 id="menu-title">{menu==='more'?'Mais':'Criar'}</h2>
              <button className="btn btn-secondary" onClick={()=>setMenu(null)}>Fechar</button></div>
            {(menu==='more'?secondary:[
              {to:'/calendar?new=event',label:'Compromisso',icon:CalendarDays},
              {to:'/tasks?edit=new',label:'Tarefa',icon:ListChecks},
              {to:'/routine?new=rule',label:'Rotina',icon:CalendarClock},
              ...secondary.filter(i=>['/goals','/habits','/notes'].includes(i.to)).map(i=>({...i,to:i.to+'?edit=new'}))
            ]).map(({to,label,icon:Icon})=><NavLink key={to} to={to} onClick={()=>setMenu(null)} className="sidebar-link"><Icon size={18}/>{label}</NavLink>)}
          </div>
        </Dialog>}
        {logoutError && <p role="alert" className="inline-error app-notice">{logoutError}</p>}
        <Outlet />
      </main>
    </div>
  )
}

export default UserLayout
