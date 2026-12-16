import test, { describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const BASE = process.env.TEST_API_URL
const ORIGIN = process.env.TEST_ORIGIN || (BASE ? new URL(BASE).origin : undefined)
const opts = { skip: BASE ? false : 'defina TEST_API_URL para rodar' }

const call = async (path, { cookie, body, method = 'POST' } = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(ORIGIN ? { origin: ORIGIN } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : [])
  const cookieHeader = setCookies.map(value => value.split(';', 1)[0]).join('; ')
  let json = null
  try { json = await res.json() } catch { /* resposta sem JSON */ }
  return { status: res.status, json, cookie: cookieHeader }
}

const register = async () => {
  const email = `t-${randomUUID()}@example.com`
  const result = await call('/api/auth/sign-up/email', {
    body: { name: 'Teste', email, password: 'senha-forte-123' },
  })
  assert.equal(result.status, 200, JSON.stringify(result.json))
  assert.ok(result.cookie, 'Better Auth deve definir cookies de sessão')
  return { email, id: result.json.user.id, cookie: result.cookie }
}

describe('autenticação Better Auth (cookies HTTP-only)', opts, () => {
  test('cadastro, sessão, login e credenciais inválidas', async () => {
    const user = await register()
    const session = await call('/api/auth/get-session', { method: 'GET', cookie: user.cookie })
    assert.equal(session.json.user.email, user.email)

    const login = await call('/api/auth/sign-in/email', {
      body: { email: user.email, password: 'senha-forte-123' },
    })
    assert.equal(login.status, 200, JSON.stringify(login.json))
    assert.ok(login.cookie)

    const bad = await call('/api/auth/sign-in/email', {
      body: { email: user.email, password: 'senha-incorreta' },
    })
    assert.equal(bad.status, 401)

    const duplicate = await call('/api/auth/sign-up/email', {
      body: { name: 'Duplicado', email: user.email, password: 'senha-forte-123' },
    })
    assert.notEqual(duplicate.status, 200)
  })

  test('rotas de dados exigem sessão Better Auth', async () => {
    const denied = await call('/api/db', { body: { table: 'events', op: 'select' } })
    assert.equal(denied.status, 401)
    const user = await register()
    const allowed = await call('/api/db', {
      cookie: user.cookie,
      body: { table: 'profiles', op: 'select', filters: [{ col: 'id', op: 'eq', value: user.id }] },
    })
    assert.equal(allowed.status, 200, JSON.stringify(allowed.json))
  })
})

describe('Plataforma PostgreSQL', opts, () => {
  const rpc = (user, name, args = {}) => call('/api/rpc/' + name, {cookie:user.cookie, body:{args}})
  const query = (user, body) => call('/api/db', {cookie:user.cookie, body})
  test('autorização, isolamento e alteração de cargos no banco de testes', async t => {
    const owner = await register()
    const other = await register()
    const table = 'planner_items'
    const title = randomUUID()
    assert.equal((await rpc(owner,'agenda_access')).json.data.role, 'USER')
    assert.equal((await rpc(other,'agenda_console',{section:'metrics'})).status,403)
    assert.equal((await query(owner,{table,op:'insert',values:{kind:'notes',title,user_id:other.id}})).status,200)
    assert.equal((await query(other,{table,op:'select'})).json.data.length,0)
    assert.equal((await rpc(other,'agenda_search',{term:title})).json.data.length,0)
    assert.equal((await rpc(owner,'agenda_search',{term:title})).json.data.length,1)
    assert.equal((await query(other,{table:'requests',op:'insert',values:{}})).status,403)
    assert.equal((await rpc(owner,'agenda_feedback',{topic:'Problema',message:'Mensagem sintética'})).status,200)
    if (process.env.DB_NAME !== 'agendalec_test' || !/^http:\/\/127\.0\.0\.1:/.test(BASE)) return
    const {prisma} = await import('../src/db.js')
    t.after(() => prisma.$disconnect())
    const [target] = await prisma.$queryRaw`SELECT current_database() AS name`
    assert.equal(target.name,'agendalec_test')
    const count = await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='ADMIN', manage_roles=true, manage_settings=true
      WHERE id=${other.id}::uuid AND id IN (SELECT id FROM users WHERE email=${other.email})`
    assert.equal(count,1)
    try {
      assert.equal((await rpc(other,'agenda_console',{section:'users'})).status,200)
      assert.equal((await rpc(other,'agenda_console',{section:'metrics'})).status,200)
      assert.equal((await query(other,{table,op:'select'})).json.data.length,0)
      assert.equal((await rpc(other,'agenda_search',{term:title})).json.data.length,0)
      const manage = operation => rpc(other,'agenda_manage',{operation,target_id:owner.id,justification:'Teste integrado'})
      assert.equal((await manage('promote')).status,200)
      assert.equal((await rpc(owner,'agenda_manage',{operation:'promote',target_id:other.id,justification:'Teste integrado'})).status,403)
      assert.equal((await manage('demote')).status,200)
      assert.equal((await manage('suspend')).status,200)
      assert.equal((await query(owner,{table,op:'select'})).status,403)
      assert.equal((await manage('restore')).status,200)
      assert.equal((await query(owner,{table,op:'select'})).json.data.length,1)
      assert.equal((await rpc(other,'agenda_revoke',{target_id:owner.id,justification:'Teste de sessão'})).status,200)
      assert.equal((await query(owner,{table,op:'select'})).status,403)
    } finally {
      await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='USER',manage_roles=false,manage_settings=false WHERE id=${other.id}::uuid`
    }
  })
})
