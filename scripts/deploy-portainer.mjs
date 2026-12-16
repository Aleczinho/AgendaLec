#!/usr/bin/env node
// Deploy automatico no Portainer via API (Docker Standalone).
//
// As imagens ja foram publicadas no GHCR pelo job cd. Este script baixa as tres
// imagens no servidor ANTES de atualizar a stack e so entao faz o redeploy, que
// passa a ser rapido (containers recriados a partir das imagens ja locais).
//
// Motivo: a API de update de stack do Portainer e sincrona e so responde depois
// de puxar as imagens e recriar os containers. Atras de Cloudflare, respostas
// acima de 120 s resultam em erro 524 e cancelam a operacao. Por isso dividimos:
//   1. POST /images/create (pull) tolerante a timeout  -> Docker segue baixando
//      no servidor mesmo se a conexao cair; repetimos ate a imagem existir
//      (camadas ja baixadas ficam em cache e o pull continua).
//   2. PUT /api/stacks/{id} com pullImage=false         -> responde em segundos.
//
// Variaveis de ambiente exigidas:
//   PORTAINER_URL          Ex.: https://portainer-alec.aleczon.dpdns.org
//   PORTAINER_API_KEY      Token de acesso (X-API-Key)
//   PORTAINER_ENDPOINT_ID  Id do ambiente Docker (ex.: 3). Se omitido, resolvido por nome.
//   PORTAINER_STACK_ID     Id da stack a atualizar. Se omitido, resolvido por nome.
// Opcionais:
//   PORTAINER_ENDPOINT_NAME  Nome do ambiente (default: local)
//   PORTAINER_STACK_NAME     Nome da stack (default: agendalec)
//   IMAGE_TAG                SHA/revisao a publicar (default: GITHUB_SHA)
//   GHCR_USERNAME            Usuario do GHCR (default: github.repository_owner)
//   GHCR_PAT                 Token de leitura do GHCR para o servidor puxar
//   PORTAINER_READY_URL      URL de /api/ready para validar apos o deploy
//   DEPLOY_TIMEOUT_SECONDS   Espera maxima pela saude dos containers (default 300)
//   DEPLOY_DRY_RUN           "1" apenas valida e imprime o plano, sem alterar nada.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DRY = process.env.DEPLOY_DRY_RUN === '1'
const IMAGE_TAG = (process.env.IMAGE_TAG || process.env.GITHUB_SHA || '').trim()
const BASE = (process.env.PORTAINER_URL || '').replace(/\/+$/, '')
const API_KEY = (process.env.PORTAINER_API_KEY || '').trim()
const GHCR_AUTH_USER = (process.env.GHCR_USERNAME || process.env.GITHUB_REPOSITORY_OWNER || '').trim()
const REPO_OWNER = GHCR_AUTH_USER.toLowerCase()

function fail(message) {
  console.error('ERRO: ' + message)
  process.exit(1)
}
function info(message) {
  console.log('[deploy] ' + message)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!IMAGE_TAG) fail('IMAGE_TAG/GITHUB_SHA ausente.')
if (!BASE) fail('PORTAINER_URL ausente.')
if (!API_KEY) fail('PORTAINER_API_KEY ausente.')
if (!REPO_OWNER) fail('GHCR_USERNAME/GITHUB_REPOSITORY_OWNER ausente.')

const here = dirname(fileURLToPath(import.meta.url))
const STACK_FILE = resolve(here, '..', 'docker', 'stack.yml')

function ghcrImage(service) {
  return `ghcr.io/${REPO_OWNER}/agendalec-${service}:${IMAGE_TAG}`
}

// Header X-Registry-Auth esperado pela API do Docker (base64 de um JSON).
function registryAuthHeader() {
  const pat = (process.env.GHCR_PAT || '').trim()
  if (!pat) return ''
  const json = JSON.stringify({ username: GHCR_AUTH_USER, password: pat, serveraddress: 'ghcr.io' })
  return Buffer.from(json, 'utf8').toString('base64')
}

// Reescreve as referencias de imagem locais (agendalec-<svc>:${IMAGE_TAG:-develop})
// para o registry GHCR imutavel por SHA. Sem fallback: se a tag nao existir, o pull falha.
// Remove tambem pull_policy: never, que bloquearia o download a partir do GHCR.
function buildDeployContent() {
  const raw = readFileSync(STACK_FILE, 'utf8')
  let out = raw
  for (const service of ['web', 'api', 'ops']) {
    const localRef = `agendalec-${service}:\${IMAGE_TAG:-develop}`
    if (!raw.includes(localRef)) fail(`Referencia de imagem nao encontrada em stack.yml: ${localRef}`)
    out = out.split(localRef).join(ghcrImage(service))
  }
  if (/agendalec-(web|api|ops):\$\{IMAGE_TAG/.test(out)) {
    fail('Sobraram referencias de imagem locais apos a reescrita.')
  }
  out = out.replace(/^[ \t]*pull_policy:\s*never[ \t]*\r?\n/gm, '')
  return out
}

const API_TIMEOUT = Number(process.env.PORTAINER_API_TIMEOUT_SECONDS || 110) * 1000

// Chamada crua: devolve { ok, status, data } sem encerrar o processo.
async function apiRaw(path, { method = 'GET', body, headers: extra = {}, timeout = API_TIMEOUT } = {}) {
  const headers = { 'X-API-Key': API_KEY, Accept: 'application/json', ...extra }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
  const text = await res.text()
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { ok: res.ok, status: res.status, data }
}

// Chamada com retry para erros de rede/timeout. Falhas HTTP nao sao repetidas.
async function api(path, opts = {}) {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const r = await apiRaw(path, opts)
      if (!r.ok) {
        fail(`${opts.method || 'GET'} ${path} -> HTTP ${r.status}: ${typeof r.data === 'string' ? r.data.slice(0, 300) : JSON.stringify(r.data).slice(0, 300)}`)
      }
      return r.data
    } catch (err) {
      lastError = err
      if (attempt < 3) {
        info(`Tentativa ${attempt} falhou (${err.code || err.name}); nova tentativa em ${attempt * 4}s.`)
        await sleep(attempt * 4_000)
      }
    }
  }
  fail(`${opts.method || 'GET'} ${path} falhou apos 3 tentativas: ${lastError && lastError.message}`)
}

async function resolveEndpointId() {
  if (process.env.PORTAINER_ENDPOINT_ID) return Number(process.env.PORTAINER_ENDPOINT_ID)
  const name = process.env.PORTAINER_ENDPOINT_NAME || 'local'
  const endpoints = await api('/api/endpoints')
  const match = (endpoints || []).find((e) => e.Name === name)
  if (!match) fail(`Ambiente Docker "${name}" nao encontrado. Defina PORTAINER_ENDPOINT_ID.`)
  return match.Id
}

async function resolveStackId() {
  if (process.env.PORTAINER_STACK_ID) return Number(process.env.PORTAINER_STACK_ID)
  const name = process.env.PORTAINER_STACK_NAME || 'agendalec'
  const stacks = await api('/api/stacks')
  const match = (stacks || []).find((s) => s.Name === name)
  if (!match) fail(`Stack "${name}" nao encontrada. Defina PORTAINER_STACK_ID.`)
  return match.Id
}

async function ensureGhcrRegistry() {
  const pat = (process.env.GHCR_PAT || '').trim()
  const desiredName = 'ghcr-cd'
  const registries = (await api('/api/registries')) || []
  const existing = registries.find((r) => r.URL === 'ghcr.io' && r.Name === desiredName)
  if (DRY) {
    info(`[dry-run] registry ${desiredName} (ghcr.io) ${existing ? 'seria atualizado' : 'seria criado'}.`)
    return
  }
  if (!pat) {
    if (!existing) info('AVISO: GHCR_PAT ausente e registry ghcr-cd inexistente; pull de imagem privada pode falhar.')
    return
  }
  const payload = { Name: desiredName, Type: 3, URL: 'ghcr.io', Authentication: true, Username: GHCR_AUTH_USER, Password: pat }
  if (existing) {
    await api(`/api/registries/${existing.Id}`, { method: 'PUT', body: payload })
    info(`Registry ${desiredName} atualizado.`)
  } else {
    const created = await api('/api/registries', { method: 'POST', body: payload })
    info(`Registry ${desiredName} criado (id ${created.Id}).`)
  }
}

async function imagePresent(endpointId, ref) {
  // /images/{ref}/json nao lida bem com "/" no nome; casamos pelas tags em /images/json.
  try {
    const r = await apiRaw(`/api/endpoints/${endpointId}/docker/images/json`)
    if (!r.ok || !Array.isArray(r.data)) return false
    return r.data.some((img) => (img.RepoTags || []).includes(ref))
  } catch {
    return false
  }
}

// Puxa uma imagem tolerando timeouts: o Docker continua baixando no servidor
// mesmo que a conexao (atras do proxy) caia. Repetimos ate a imagem existir,
// aproveitando o cache das camadas ja baixadas.
async function pullImage(endpointId, ref) {
  if (DRY) {
    info(`[dry-run] puxaria ${ref}.`)
    return
  }
  const auth = registryAuthHeader()
  const extra = auth ? { 'X-Registry-Auth': auth } : {}
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    if (await imagePresent(endpointId, ref)) {
      info(`Imagem pronta: ${ref}`)
      return
    }
    try {
      const r = await apiRaw(
        `/api/endpoints/${endpointId}/docker/images/create?fromImage=${encodeURIComponent(ref)}`,
        { method: 'POST', headers: extra, timeout: API_TIMEOUT },
      )
      if (!r.ok) {
        fail(`Pull de ${ref} -> HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 300)}`)
      }
    } catch (err) {
      // timeout/queda de conexao: o pull pode seguir no servidor; apenas repete.
      info(`Pull em andamento (tentativa ${attempt} interrompida: ${err.code || err.name}); verificando novamente.`)
    }
    await sleep(4_000)
  }
  if (await imagePresent(endpointId, ref)) {
    info(`Imagem pronta: ${ref}`)
    return
  }
  fail(`Nao foi possivel confirmar o pull de ${ref} apos varias tentativas.`)
}

async function waitForHealth(endpointId) {
  const timeout = Number(process.env.DEPLOY_TIMEOUT_SECONDS || 300) * 1000
  const deadline = Date.now() + timeout
  const services = ['postgres', 'api', 'web', 'backup']
  while (Date.now() < deadline) {
    const snapshot = await api(`/api/endpoints/${endpointId}/docker/containers/json?all=true`)
    const byService = {}
    for (const c of snapshot || []) {
      const name = (c.Names && c.Names[0]) || ''
      const m = name.match(/agendalec-(postgres|api|web|backup)-1$/)
      if (m) byService[m[1]] = c
    }
    const missing = services.filter((s) => !byService[s])
    const stale = services.filter((s) => byService[s] && !String(byService[s].Image || '').includes(IMAGE_TAG))
    const unhealthy = services.filter((s) => byService[s] && !/healthy/i.test(byService[s].Status || ''))
    if (missing.length === 0 && stale.length === 0 && unhealthy.length === 0) {
      info('Todos os servicos saudaveis na imagem ' + IMAGE_TAG + ': ' + services.join(', '))
      return
    }
    info(`Aguardando... faltando=${missing.join(',') || '-'} imagem-antiga=${stale.join(',') || '-'} nao-saudavel=${unhealthy.join(',') || '-'}`)
    await sleep(10_000)
  }
  fail(`Timeout de ${timeout / 1000}s aguardando containers saudaveis na imagem nova.`)
}

async function checkReady() {
  const url = process.env.PORTAINER_READY_URL
  if (!url || DRY) return
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8_000) })
      if (res.ok) {
        info(`/api/ready respondeu ${res.status}.`)
        return
      }
    } catch {
      /* tenta de novo */
    }
    await sleep(5_000)
  }
  fail(`/api/ready nao respondeu saudavel em ${url}.`)
}

async function main() {
  info(`Deploy da revisao ${IMAGE_TAG} em ${BASE}${DRY ? ' (dry-run)' : ''}.`)
  const endpointId = await resolveEndpointId()
  const stackId = await resolveStackId()
  info(`Ambiente Docker ${endpointId}, stack ${stackId}.`)

  await ensureGhcrRegistry()

  // 1. Baixa as imagens no servidor antes de mexer na stack.
  for (const service of ['web', 'api', 'ops']) {
    await pullImage(endpointId, ghcrImage(service))
  }

  const env = (await api(`/api/stacks/${stackId}`)).Env || []
  const nextEnv = env.map((e) => ({ name: e.name, value: e.value }))
  const tagEntry = nextEnv.find((e) => e.name === 'IMAGE_TAG')
  if (tagEntry) tagEntry.value = IMAGE_TAG
  else nextEnv.push({ name: 'IMAGE_TAG', value: IMAGE_TAG })

  const content = buildDeployContent()

  if (DRY) {
    info('[dry-run] stackFileContent reescrito:')
    for (const line of content.split('\n')) if (line.includes('image:')) info('  ' + line.trim())
    info('[dry-run] IMAGE_TAG=' + IMAGE_TAG)
    return
  }

  // 2. Atualiza a stack. As imagens ja estao locais, entao pullImage=false
  //    mantem a resposta rapida. Se ainda assim a conexao expirar (524), a
  //    operacao provavelmente continua: nao trata como falha e valida a saude.
  try {
    await api(`/api/stacks/${stackId}?endpointId=${endpointId}`, {
      method: 'PUT',
      body: { stackFileContent: content, env: nextEnv, prune: true, pullImage: false },
    })
    info('Stack atualizada; containers sendo recriados com as imagens locais.')
  } catch (err) {
    info(`AVISO: update retornou erro de transporte (${err.message || err}); validando a saude mesmo assim.`)
  }

  await waitForHealth(endpointId)
  await checkReady()
  info('Deploy concluido com sucesso.')
}

main().catch((err) => fail(err && err.stack ? err.stack : String(err)))
