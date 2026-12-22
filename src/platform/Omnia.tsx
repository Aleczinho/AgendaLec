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

async function loadWidget() {
  const template = document.querySelector<HTMLTemplateElement>('#omnia-widget')
  if (!template) return
  const { registry, agentId } = await request<{ registry: boolean; agentId?: string }>('config')
  const script = document.importNode(template.content, true).querySelector('script')
  if (!script) return
  if (agentId) script.dataset.agentId = agentId
  await new Promise<void>((resolve, reject) => {
    script.onload = () => resolve()
    script.onerror = () => reject(Error('Falha ao carregar o widget Omnia'))
    document.body.append(script)
  })
  if (!registry) return
  const sdk = (window as Window & { Omnia?: SDK }).Omnia
  sdk?.destroy()
  return sdk
}

// O SDK é global. Compartilhe a inicialização entre montagens do React.
let widget: Promise<SDK | undefined> | undefined

export function Omnia() {
  const session = authClient.useSession().data?.session.id
  const access = useAccess()
  const [sdk, setSdk] = useState<SDK>()
  useEffect(() => {
    let active = true
    widget ??= loadWidget().catch(() => {
      widget = undefined
      console.warn('Não foi possível iniciar o assistente AgendaLec.')
      return undefined
    })
    void widget.then((api) => {
      if (active) setSdk(api)
    })
    return () => {
      active = false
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
