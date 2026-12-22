import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'

process.env.BETTER_AUTH_SECRET = randomUUID()
process.env.BETTER_AUTH_URL = 'http://127.0.0.1:3001'
const { omniaRouter } = await import('../src/omnia.js')

async function checkConfig(t, env, expected) {
  const server = express().use('/api/omnia', omniaRouter(env)).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/omnia/config`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), expected)
}

test('configuração pública omite o agente quando a variável está vazia', async (t) => {
  await checkConfig(t, { OMNIA_AGENT_ID: '  ' }, { registry: false })
})

test('configuração v2 retorna apenas o modo e o ID público do agente', async (t) => {
  const agentId = randomUUID()
  await checkConfig(t, {
    BETTER_AUTH_URL: 'https://agenda.example.org',
    OMNIA_SHARED_EMBED: 'v2',
    OMNIA_AGENT_ID: ` ${agentId} `,
    OMNIA_HOST_KEY: randomUUID(),
    OMNIA_GATEWAY_KEY: randomUUID(),
  }, { registry: true, agentId })
})

test('configuração rejeita um identificador inválido', () => {
  assert.throws(() => omniaRouter({ OMNIA_AGENT_ID: 'inválido' }), /OMNIA_AGENT_ID/)
})
