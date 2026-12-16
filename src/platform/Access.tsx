import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '@/app/providers/AuthProvider'
import { db } from '@/lib/api'
import './platform.css'

type Access = {
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN' | 'SUPPORT'
  permissions:string[]
  suspended: boolean
  revoked?: boolean
  manage_roles: boolean
  manage_settings: boolean
  flags: Record<string, boolean>
  available: boolean
}
const restricted: Access = {
  role: 'USER', permissions:[], suspended: false, manage_roles: false, manage_settings: false, flags: {}, available: false,
}
const Context = createContext(restricted)
export const useAccess = () => useContext(Context)

export function AccessProvider({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const id = user?.id
  const [access, setAccess] = useState<{ id: string, data: Access }>()
  useEffect(() => {
    if (!id) { setAccess(undefined); return }
    let active = true
    let revision = 0
    const check = async () => {
      const request = ++revision
      const { data, error } = await db.rpc('agenda_access')
      if (!active || request !== revision) return
      setAccess({ id, data: error || !data ? restricted : { ...data, permissions:data.permissions??[], available: true } })
    }
    void check()
    const timer = window.setInterval(check, 30000)
    window.addEventListener('focus', check)
    window.addEventListener('agenda-access', check)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('agenda-access', check)
    }
  }, [id])
  if (id && id !== access?.id) return <p role="status" className="calendar-loading">Verificando conta…</p>
  const value = id && access ? access.data : restricted
  if (value.suspended || value.revoked) return <main className="studio">
    <h1>{value.suspended?'Conta suspensa':'Entre novamente'}</h1>
    <p>{value.suspended?'O acesso está suspenso. Procure a administração do AgendaLec.':'A administração solicitou um novo login. Saia e entre para continuar.'}</p>
    <button className="btn btn-secondary" onClick={() => void logout()}>Sair</button></main>
  return <Context.Provider value={value}>{children}</Context.Provider>
}
