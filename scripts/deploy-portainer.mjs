#!/usr/bin/env node
// Deploy automatico no Portainer via API (Docker Standalone).
//
// Fluxo: as imagens ja foram publicadas no GHCR pelo job cd. Este script apenas
// aponta a stack para a tag do commit atual e pede um pull + redeploy. Pela rede
// trafega somente JSON pequeno (a Stack API nao aceita corpo grande; o servidor
// baixa as imagens direto do GHCR).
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
//   GHCR_PAT                 Token de leitura do GHCR para o Portainer puxar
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
const REPO_OWNER = (process.env.GHCR_USERNAME || process.env.GITHUB_REPOSITORY_OWNER || '').trim().toLowerCase()

function fail(message) {
  console.error('ERRO: ' + message)
  process.exit(1)
}
function info(message) {
  console.log('[deploy] ' + message)
}

if (!IMAGE_TAG) fail('IMAGE_TAG/GITHUB_SHA ausente.')
if (!BASE) fail('PORTAINER_URL ausente.')
if (!API_KEY) fail('PORTAINER_API_KEY ausente.')
if (!REPO_OWNER) fail('GHCR_USERNAME/GITHUB_REPOSITORY_OWNER ausente.')

const here = dirname(fileURLToPath(import.meta.url))
const STACK_FILE = resolve(here, '..', 'docker', 'stack.yml')

function ghcrImage(service) {
  return `ghcr.io/${REPO_OWNER}/agendalec-${service}:${IMAGE_TAG}`
}

// Reescreve as referencias de imagem locais (agendalec-<svc>:${IMAGE_TAG:-develop})
// para o registry GHCR imutavel por SHA. Sem fallback: se a tag nao existir, o pull falha.
// Remove tambem pull_policy: never, que bloquearia o download a partir do GHCR.
function buildDeployContent() {
  const raw = readFileSync(STACK_FILE, 'utf8')
  let out = raw
  let replacements = 0
  for (const service of ['web', 'api', 'ops']) {
    const localRef = `agendalec-${service}:\${IMAGE_TAG:-develop}`
    if (!raw.includes(localRef)) fail(`Referencia de imagem nao encontrada em stack.yml: ${localRef}`)
    out = out.split(localRef).join(ghcrImage(service))
    replacements += 1
  }
  if (replacements !== 3 || /agendalec-(web|api|ops):\$\{IMAGE_TAG/.test(out)) {
    fail('Sobraram referencias de imagem locais apos a reescrita.')
  }
  out = out.replace(/^[ \t]*pull_policy:\s*never[ \t]*\r?\n/gm, '')
  return out
}

const API_TIMEOUT = Number(process.env.PORTAINER_API_TIMEOUT_SECONDS || 600) * 1000

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-API-Key': API_KEY, Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let lastError
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(BASE + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(API_TIMEOUT),
      })
      const text = await res.text()
      let data
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        data = text
      }
      if (!res.ok) {
        fail(`${method} ${path} -> HTTP ${res.status}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`)
      }
      return data
    } catch (err) {
      // Erros de rede/timeout tem retry; falhas HTTP (fail acima) lancam e nao sao capturadas.
      if (err && err.name === 'Error' && /HTTP \d+/.test(err.message)) throw err
      lastError = err
      if (attempt < 3) {
        info(`Tentativa ${attempt} falhou (${err.code || err.name}); nova tentativa em ${attempt * 5}s.`)
        await new Promise((r) => setTimeout(r, attempt * 5_000))
      }
    }
  }
  fail(`${method} ${path} falhou apos 3 tentativas: ${lastError && lastError.message}`)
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
  if (!pat) {
    if (existing) {
      info('Registry ghcr.io ja configurado; GHCR_PAT ausente, mantendo como esta.')
      return
    }
    info('AVISO: GHCR_PAT ausente. Se as imagens do GHCR forem privadas, o pull pode falhar.')
    return
  }
  const payload = {
    Name: desiredName,
    Type: 3, // custom registry
    URL: 'ghcr.io',
    Authentication: true,
    Username: REPO_OWNER,
    Password: pat,
  }
  if (DRY) {
    info(`[dry-run] registraria o registry ${desiredName} (ghcr.io) para o usuario ${REPO_OWNER}.`)
    return
  }
  if (existing) {
    await api(`/api/registries/${existing.Id}`, { method: 'PUT', body: payload })
    info(`Registry ${desiredName} atualizado.`)
  } else {
    const created = await api('/api/registries', { method: 'POST', body: payload })
    info(`Registry ${desiredName} criado (id ${created.Id}).`)
  }
}

async function currentEnv(stackId) {
  const detail = await api(`/api/stacks/${stackId}`)
  return Array.isArray(detail.Env) ? detail.Env : []
}

function withImageTag(env) {
  const next = env.map((e) => ({ name: e.name, value: e.value }))
  const found = next.find((e) => e.name === 'IMAGE_TAG')
  if (found) found.value = IMAGE_TAG
  else next.push({ name: 'IMAGE_TAG', value: IMAGE_TAG })
  return next
}

async function waitForHealth(stackId, endpointId) {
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
    // imagem errada = ainda rodando a versao anterior durante a recriacao
    const stale = services.filter((s) => byService[s] && !String(byService[s].Image || '').includes(IMAGE_TAG))
    const unhealthy = services.filter((s) => byService[s] && !/healthy/i.test(byService[s].Status || ''))
    if (missing.length === 0 && stale.length === 0 && unhealthy.length === 0) {
      info('Todos os servicos saudaveis na nova imagem ' + IMAGE_TAG + ': ' + services.join(', '))
      return
    }
    info(`Aguardando... faltando=${missing.join(',') || '-'} imagem-antiga=${stale.join(',') || '-'} nao-saudavel=${unhealthy.join(',') || '-'}`)
    await new Promise((r) => setTimeout(r, 10_000))
  }
  fail(`Timeout de ${timeout / 1000}s aguardando containers saudaveis na imagem nova.`)
}

async function checkReady() {
  const url = process.env.PORTAINER_READY_URL
  if (!url) return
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
    await new Promise((r) => setTimeout(r, 5_000))
  }
  fail(`/api/ready nao respondeu saudavel em ${url}.`)
}

async function main() {
  info(`Deploy da revisao ${IMAGE_TAG} em ${BASE}${DRY ? ' (dry-run)' : ''}.`)
  const endpointId = await resolveEndpointId()
  const stackId = await resolveStackId()
  info(`Ambiente Docker ${endpointId}, stack ${stackId}.`)

  await ensureGhcrRegistry()

  const env = withImageTag(await currentEnv(stackId))
  const content = buildDeployContent()

  if (DRY) {
    info('[dry-run] stackFileContent reescrito:')
    info(content.split('\n').filter((l) => l.includes('image:')).map((l) => '  ' + l.trim()).join('\n'))
    info('[dry-run] IMAGE_TAG=' + IMAGE_TAG)
    return
  }

  await api(`/api/stacks/${stackId}?endpointId=${endpointId}`, {
    method: 'PUT',
    body: {
      stackFileContent: content,
      env,
      prune: true,
      pullImage: true,
    },
  })
  info('Stack atualizada; Portainer esta puxando do GHCR e recriando os containers.')

  await waitForHealth(stackId, endpointId)
  await checkReady()
  info('Deploy concluido com sucesso.')
}

main().catch((err) => fail(err && err.stack ? err.stack : String(err)))
