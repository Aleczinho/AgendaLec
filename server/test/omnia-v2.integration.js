import { randomUUID, randomBytes, createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const origin = 'http://127.0.0.1:3027'
const env = {
  ...process.env,
  NODE_ENV: 'test',
  API_PORT: '3027',
  API_HOST: '127.0.0.1',
  ALLOW_REGISTRATION: 'true',
  BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
  BETTER_AUTH_URL: origin,
  SMTP_URL: '',
  DB_AUTO_MIGRATE: 'false',
  OMNIA_SHARED_EMBED: 'v2',
  OMNIA_GATEWAY_KEY: randomBytes(32).toString('hex'),
  OMNIA_HOST_KEY: randomBytes(32).toString('hex'),
  OMNIA_WRITE_USERS: '',
}
test(
  'AgendaLec v2: identidade, RLS, consentimento e persistência',
  { skip: !process.env.DATABASE_URL || process.env.NODE_ENV !== 'test' },
  async (t) => {
    const url = new URL(env.DATABASE_URL)
    assert.equal(url.hostname, '127.0.0.1')
    assert.equal(url.pathname, '/agendalec_test')
    url.username = 'agenda_runtime'
    env.DATABASE_URL = url.href
    let child
    async function start() {
      child = spawn(process.execPath, ['src/index.js'], {
        env,
        cwd: new URL('../', import.meta.url),
        stdio: 'inherit',
      })
      for (let i = 0; i < 65; i++) {
        await wait(200)
        if (child.exitCode !== null) break
        if ((await fetch(origin + '/api/ready').catch(() => null))?.ok) return
      }
      throw Error('API indisponível')
    }
    async function stop() {
      if (child?.exitCode === null) {
        const exited = once(child, 'exit')
        child.kill()
        await exited
      }
    }
    t.after(stop)
    await start()
    const post = (path, body, headers = {}) =>
      fetch(origin + '/api/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    async function account() {
      const signup = await post(
        'auth/sign-up/email',
        { name: 'Teste', email: randomUUID() + '@example.com', password: randomUUID() + 'Aa!' },
        { origin },
      )
      assert.equal(signup.status, 200)
      const cookie = signup.headers
        .getSetCookie()
        .map((v) => v.split(';')[0])
        .join('; ')
      const client = (path, body = {}) => post(path, body, { origin, cookie })
      const { user, session } = await (
        await fetch(origin + '/api/auth/get-session', { headers: { origin, cookie } })
      ).json()
      return {
        client,
        principal: {
          user_id: user.id,
          session_id: session.id,
          host_id: 'host_agendalec',
          integration_id: 'agendalec_primary',
          tenant_id: 'agendalec',
        },
      }
    }
    const a = await account(),
      b = await account()
    const access = await a.client('rpc/agenda_access', { args: {} })
    assert.equal(access.status, 200)
    assert.equal((await access.json()).data.suspended, false)
    const headers = { authorization: 'Bearer ' + env.OMNIA_HOST_KEY, 'x-omnia-contract-version': '1.0.0' }
    const context = (p) => post('omnia/context', { principal: p, conversation_id: 'test' }, headers)
    const call = (p, name, args, id = randomUUID()) =>
      post(
        'omnia/tools/execute',
        {
          principal: p,
          tool_call: { id, tool_name: name, arguments: args, context: { conversation_id: 'test' } },
        },
        headers,
      )
    const p = a.principal
    assert.equal((await call(p, 'create_task', { title: 'blocked' })).status, 403)
    await stop()
    env.OMNIA_WRITE_USERS = p.user_id
    await start()
    const { token } = await (
      await a.client('omnia/token', { page: 'calendar', user_id: b.principal.user_id })
    ).json()
    const [, payload, signature] = token.split('.')
    assert.equal(
      signature,
      createHmac('sha256', env.OMNIA_GATEWAY_KEY)
        .update('v2.' + payload)
        .digest('base64url'),
    )
    const claims = JSON.parse(Buffer.from(payload, 'base64url'))
    assert.equal(claims.subject, p.user_id)
    assert.equal(claims.session, p.session_id)
    assert.equal(claims.exp - claims.iat, 60)
    assert.equal((await context({ ...p, tenant_id: 'wrong' })).status, 403)
    assert.equal((await context({ ...p, user_id: b.principal.user_id })).status, 403)
    assert.equal((await post('omnia/context', { principal: p })).status, 401)
    assert.equal((await call(p, 'list_calendar_events', { day: 'today', user_id: 'x' })).status, 400)
    assert.equal((await call(b.principal, 'create_task', { title: 'x' })).status, 403)
    assert.equal((await call(p, 'delete_event', {})).status, 403)
    const pending = async (user) => (await user.client('omnia/pending')).json()
    const decide = (user, id, confirm) => user.client('omnia/decide', { id, confirm })
    async function write(name, args, confirm = true) {
      const key = randomUUID()
      for (let i = 0; i < 2; i++) {
        const res = await call(p, name, args, key)
        assert.equal(res.status, 200, name)
        assert.equal((await res.json()).confirmation_required, true)
      }
      const list = await pending(a)
      assert.equal(list.length, 1)
      const id = list[0].id
      assert.deepEqual(await pending(b), [])
      assert.equal((await decide(b, id, true)).status, 403)
      const results = await Promise.all([decide(a, id, confirm), decide(a, id, confirm)])
      for (const r of results) {
        assert.equal(r.status, 200)
        assert.equal((await r.json()).status, confirm ? 'completed' : 'cancelled')
      }
    }
    const list = async (principal, name, args) => (await call(principal, name, args)).json()
    const tasks = (principal) => list(principal, 'list_pending_tasks', { status: 'pending' })
    await write('create_task', { title: 'Cancelar' }, false)
    assert.equal((await tasks(p)).tasks.length, 0)
    await write('create_task', { title: 'Aurora' })
    const { tasks: rows } = await tasks(p)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].title, 'Aurora')
    assert.equal((await tasks(b.principal)).tasks.length, 0)
    await write('update_task', { id: rows[0].id, title: 'Revisada' })
    assert.equal((await tasks(p)).tasks[0].title, 'Revisada')
    await write('complete_task', { id: rows[0].id })
    assert.equal((await tasks(p)).tasks.length, 0)
    const stamp = (ms) => new Date(Date.now() + ms).toISOString().replace(/\.\d+Z$/, 'Z')
    await write('create_event', { title: 'Boreal', start_at: stamp(86400000), end_at: stamp(90000000) })
    const tomorrow = (principal) => list(principal, 'list_calendar_events', { day: 'tomorrow' })
    const { events } = await tomorrow(p)
    assert.equal(events.length, 1)
    assert.equal((await tomorrow(b.principal)).events.length, 0)
    await write('update_event', { id: events[0].id, title: 'Boreal II' })
    assert.equal((await list(p, 'list_upcoming', {})).events[0].title, 'Boreal II')
    assert.deepEqual((await list(p, 'list_routine_rules', {})).rules, [])
    await a.client('auth/sign-out')
    assert.equal((await context(p)).status, 403)
  },
)
