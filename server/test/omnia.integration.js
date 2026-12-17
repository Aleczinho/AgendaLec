import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.TEST_API_URL
const key = process.env.OMNIA_HOST_KEY
const origin = process.env.TEST_ORIGIN

test('Omnia revalida sessão, conta, grants e argumentos no PostgreSQL', {
  skip: !key || !origin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || process.env.NODE_ENV !== 'test',
}, async () => {
  async function register() {
    const signup = await fetch(base+'/api/auth/sign-up/email', {
      method: 'POST', headers: {origin,'content-type':'application/json'},
      body: JSON.stringify({name:'Teste', email:randomUUID()+'@example.com', password:randomUUID()+'Aa!'}),
    })
    assert.equal(signup.status,200)
    const cookie = signup.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
    const session = await fetch(base+'/api/auth/get-session',{headers:{origin,cookie}})
    const { user, session: current } = await session.json()
    return {cookie,principal:{user_id:user.id,session_id:current.id,host_id:'host_agendalec'}}
  }
  const a = await register()
  const b = await register()
  const execute = (principal, args = {day:'tomorrow'}, tool_name = 'list_calendar_events', secret = key) =>
    fetch(base+'/api/omnia/tools/execute',{
      method:'POST', headers:{authorization:'Bearer '+secret,'content-type':'application/json'},
      body:JSON.stringify({principal,tool_call:{id:randomUUID(),tool_name,arguments:args}}),
    })
  const event = await fetch(base+'/api/db',{
    method:'POST',headers:{cookie:a.cookie,origin,'content-type':'application/json'},
    body:JSON.stringify({table:'events',op:'insert',values:{
      id:randomUUID(),title:'Aurora',start_at:new Date(Date.now()+86400000).toISOString(),notes:'internal_test',
    }}),
  })
  assert.equal(event.status,200)
  const result = await execute(a.principal)
  assert.equal(result.status,200)
  const data = await result.json()
  assert.deepEqual(data.events.map(e=>e.title),['Aurora'])
  assert.ok(!JSON.stringify(data).includes('internal_test'))
  assert.deepEqual((await (await execute(b.principal)).json()).events,[])
  assert.equal((await execute(a.principal,undefined,undefined,'x'.repeat(32))).status,401)
  assert.equal((await execute({...a.principal,user_id:b.principal.user_id})).status,403)
  assert.equal((await execute({...a.principal,host_id:'host_wrong'})).status,403)
  assert.equal((await execute({...a.principal,tenant_id:'other'})).status,403)
  assert.equal((await execute(a.principal,{day:'today',user_id:b.principal.user_id})).status,403)
  assert.equal((await execute(a.principal,{},'delete_event')).status,403)
  const logout = await fetch(base+'/api/auth/sign-out',{
    method:'POST',headers:{cookie:a.cookie,origin,'content-type':'application/json'},body:'{}',
  })
  assert.ok(logout.ok)
  assert.equal((await execute(a.principal)).status,403)
})
