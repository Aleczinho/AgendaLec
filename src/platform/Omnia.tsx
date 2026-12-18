import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { authClient } from '@/lib/auth-client'
import { API_URL } from '@/lib/api'
import { useAccess } from './Access'

type Proposal = { id: string; summary: string; expires_at: string }
type Outcome = { status: 'completed' | 'cancelled'; resource: string }
type SDK = {
  destroy(): void
  init(options: { systemId: string; tokenProvider: () => Promise<string> }): void
  setContext(context: { page: string }): void
  decide(
    id: string,
    confirm: boolean,
    submit: (id: string, confirm: boolean) => Promise<Outcome>,
  ): Promise<Outcome>
}

async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(API_URL + '/omnia/' + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(body),
  })
  if (!res.ok) throw Error('Omnia indisponível')
  return res.json()
}

export function Omnia() {
  const session = authClient.useSession().data?.session.id
  const access = useAccess()
  const [sdk, setSdk] = useState<SDK>()
  useEffect(() => {
    let active = true
    const setup = async () => {
      const api = (window as Window & { Omnia?: SDK }).Omnia
      if (!api) return
      const config = await request<{ registry: boolean }>('config').catch(() => null)
      if (active && config?.registry) {
        api.destroy()
        setSdk(api)
      }
    }
    if (document.readyState === 'complete') void setup()
    else window.addEventListener('load', setup)
    return () => {
      active = false
      window.removeEventListener('load', setup)
    }
  }, [])
  return sdk && session && access.available ? <Assistant key={session} session={session} sdk={sdk} /> : null
}

function Assistant({ sdk, session }: { sdk: SDK; session: string }) {
  const page = useLocation().pathname.split('/')[1] || 'overview'
  const current = useRef(page)
  const dialog = useRef<HTMLDialogElement>(null)
  const { loadEvents, loadRoutineRules } = useCalendar()
  const [proposal, setProposal] = useState<Proposal>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    let canWrite = false
    sdk.init({
      systemId: 'host_agendalec',
      tokenProvider: async () => {
        if (!active) throw Error('Sessão encerrada')
        const response = await request<{ token: string; canWrite: boolean }>('token', {
          session,
          page: current.current,
        })
        if (!active) throw Error('Sessão encerrada')
        canWrite = response.canWrite
        return response.token
      },
    })
    let timer: number
    async function poll() {
      if (canWrite && !document.hidden && document.getElementById('omnia-embed-frame')) {
        try {
          const rows = await request<Proposal[]>('pending', { session })
          if (active) setProposal((prev) => prev || rows[0])
        } catch {
          if (active) setNotice('Não foi possível verificar as confirmações do Omnia.')
        }
      }
      if (active) timer = window.setTimeout(poll, 4000)
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
      sdk.destroy()
    }
  }, [sdk, session])
  useEffect(() => {
    current.current = page
    sdk.setContext({ page })
  }, [sdk, page])
  useEffect(() => {
    if (proposal) dialog.current?.showModal()
  }, [proposal])
  async function decide(confirm: boolean) {
    if (!proposal || busy) return
    setBusy(true)
    try {
      const result = await sdk.decide(proposal.id, confirm, (id, confirm) =>
        request<Outcome>('decide', { session, id, confirm }),
      )
      if (result.status === 'completed') {
        if (result.resource === 'events') await loadEvents()
        if (result.resource === 'routine_rules') await loadRoutineRules()
        if (result.resource === 'planner_items') window.dispatchEvent(new Event('omnia-planner_items'))
        setNotice('Alteração confirmada no AgendaLec.')
      } else setNotice('Proposta cancelada.')
    } catch {
      setNotice('Verifique os dados no AgendaLec antes de tentar novamente.')
    } finally {
      setBusy(false)
      setProposal(undefined)
    }
  }
  return (
    <>
      {notice && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 12,
            left: 12,
            zIndex: 2147483647,
            background: 'Canvas',
            color: 'CanvasText',
            padding: 12,
          }}
        >
          {notice} <button onClick={() => setNotice('')}>Fechar</button>
        </div>
      )}
      {proposal && (
        <dialog
          ref={dialog}
          onCancel={(e) => {
            e.preventDefault()
            void decide(false)
          }}
          aria-labelledby="omnia-review"
          style={{ maxWidth: 'min(92vw,32rem)', overflowWrap: 'anywhere' }}
        >
          <h2 id="omnia-review">Revisar alteração no AgendaLec</h2>
          <p dir="ltr">{proposal.summary}</p>
          <p>Expira às {new Date(proposal.expires_at).toLocaleTimeString()}</p>
          <button disabled={busy} onClick={() => void decide(false)}>
            Cancelar
          </button>
          <button disabled={busy} onClick={() => void decide(true)}>
            Confirmar alteração
          </button>
        </dialog>
      )}
    </>
  )
}
