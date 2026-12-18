import { randomUUID, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:3027'
export async function prepareAgenda(databaseUrl, after) {
  assert.equal(process.env.NODE_ENV, 'test')
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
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
  after(stop)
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
    const client = (path, body = {}) =>
      post(path, path.startsWith('omnia/') ? { session: session.id, ...body } : body, { origin, cookie })
    const { user, session } = await (
      await fetch(origin + '/api/auth/get-session', { headers: { origin, cookie } })
    ).json()
    return {
      client,
      cookie,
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
  return { a, b, p, env, context, call, post, origin }
}
