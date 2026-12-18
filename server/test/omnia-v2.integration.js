import { randomUUID, createHmac } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareAgenda } from './omnia-fixture.js'
test(
  'AgendaLec v2: identidade, RLS, consentimento e persistência',
  { skip: !process.env.DATABASE_URL || process.env.NODE_ENV !== 'test' },
  async (t) => {
    const { a, b, p, env, context, call, post } = await prepareAgenda(process.env.DATABASE_URL, (fn) =>
      t.after(fn),
    )
    assert.equal((await a.client('omnia/token', { session: b.principal.session_id })).status, 403)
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
    assert.ok(
      (await list(p, 'search_records', { term: 'Boreal' })).results.some((row) =>
        row.title.includes('Boreal'),
      ),
    )
    assert.deepEqual((await list(p, 'list_routine_rules', {})).rules, [])
    const id = randomUUID()
    const values = { id, title: 'Rotina', schedule_type: 'fixed', weekdays: [1], valid_from: '2026-12-01' }
    assert.equal((await a.client('db', { table: 'routine_rules', op: 'insert', values })).status, 200)
    await write('update_routine', { id, title: 'Rotina revisada' })
    assert.equal((await list(p, 'list_routine_rules', {})).rules[0].title, 'Rotina revisada')
    assert.deepEqual((await list(b.principal, 'list_routine_rules', {})).rules, [])
    assert.equal((await call(p, 'update_routine', { id, title: 'Proposta antiga' })).status, 200)
    const [stale] = await pending(a)
    const change = await a.client('db', {
      table: 'routine_rules',
      op: 'update',
      filters: [{ col: 'id', op: 'eq', value: id }],
      values: { title: 'Edição manual' },
    })
    assert.equal(change.status, 200)
    assert.equal((await decide(a, stale.id, true)).status, 409)
    assert.equal((await list(p, 'list_routine_rules', {})).rules[0].title, 'Edição manual')
    await a.client('auth/sign-out')
    assert.equal((await context(p)).status, 403)
  },
)
