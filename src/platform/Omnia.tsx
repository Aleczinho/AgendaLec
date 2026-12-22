import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { authClient } from '@/lib/auth-client'
import { API_URL } from '@/lib/api'
import { useAccess } from './Access'

type Proposal = { id: string; summary: string; expires_at: string }
type Outcome = { status: 'completed' | 'cancelled'; resource: string }
const systemId = 'host_agendalec'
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
    signal: path === 'config' ? AbortSignal.timeout(10000) : undefined,
    redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(body),
  })
  if (!res.ok) throw Error('Omnia indisponível')
  return res.json()
}

async function loadWidget() {
  const template = document.querySelector<HTMLTemplateElement>('#omnia-widget')
  if (!template) throw Error('Template Omnia ausente')
  const { registry, agentId } = await request<{ registry: boolean; agentId?: string }>('config')
  const script = document.importNode(template.content, true).querySelector('script')
  if (!script) throw Error('Script Omnia ausente')
  // O SDK aguarda o provedor de token quando recebe um sistema ou agente.
  if (registry) {
    script.dataset.systemId = systemId
    if (agentId) script.dataset.agentId = agentId
  }
  await new Promise<void>((resolve, reject) => {
    const fail = () => {
      script.remove()
      reject(Error('Falha ao carregar o widget Omnia'))
    }
    script.onload = () => window.Omnia ? resolve() : fail()
    script.onerror = fail
    document.body.append(script)
  })
  if (!registry) return
  return window.Omnia
}

declare global {
  interface Window {
    Omnia?: SDK
  }
}

// O SDK é global. Compartilhe a inicialização entre montagens do React.
let widget: Promise<SDK | undefined> | undefined

export function Omnia() {
  const session = authClient.useSession().data?.session.id
  const access = useAccess()
  const [sdk, setSdk] = useState<SDK>()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let timer: number | undefined
    widget ??= loadWidget().catch((error) => {
      widget = undefined
      throw error
    })
    widget.then((api) => {
      if (active) setSdk(api)
    }).catch((error) => {
      if (!active) return
      console.warn(error)
      if (attempt === 0) timer = window.setTimeout(() => setAttempt(1), 2000)
      else setFailed(true)
    })
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [attempt])
  if (failed && session && access.available) {
    return (
      <button
        type="button"
        className="btn btn-secondary"
        style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 1000 }}
        onClick={() => {
          setFailed(false)
          setAttempt((n) => n + 1)
        }}
      >
        Tentar abrir o Omnia novamente
      </button>
    )
  }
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
      systemId,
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
