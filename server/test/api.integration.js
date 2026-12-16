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
  const cookieHeader = setCookies.map(value => value.split(';', 1)[0]).filter(value=>!value.endsWith('=')).join('; ')
  let json = null
  try { json = await res.json() } catch { /* resposta sem JSON */ }
  return { status: res.status, json, cookie: cookieHeader }
}

const register = async () => {
  const email = `t-${randomUUID()}@example.com`
  const result = await call('/api/auth/sign-up/email', {
    body: { name: 'Teste', email, password: 'Luar&Mar-4917!' },
  })
  assert.equal(result.status, 200, JSON.stringify(result.json))
  assert.equal(Object.hasOwn(result.json,'token'),false)
  assert.equal(result.json.authenticated,true)
  assert.ok(result.cookie, 'Better Auth deve definir cookies de sessão')
  return { email, id: result.json.user.id, cookie: result.cookie }
}

describe('autenticação Better Auth (cookies HTTP-only)', opts, () => {
  test('cadastro, sessão, login e credenciais inválidas', async () => {
    const user = await register()
    const session = await call('/api/auth/get-session', { method: 'GET', cookie: user.cookie })
    assert.equal(session.json.user.email, user.email)
    assert.equal(Object.hasOwn(session.json.session,'token'),false)

    const login = await call('/api/auth/sign-in/email', {
      body: { email: user.email, password: 'Luar&Mar-4917!' },
    })
    assert.equal(login.status, 200, JSON.stringify(login.json))
    assert.ok(login.cookie)

    const bad = await call('/api/auth/sign-in/email', {
      body: { email: user.email, password: 'senha-incorreta' },
    })
    assert.equal(bad.status, 401)

    const duplicate = await call('/api/auth/sign-up/email', {
      body: { name: 'Duplicado', email: user.email, password: 'Luar&Mar-4917!' },
    })
    assert.notEqual(duplicate.status, 200)
  })

  test('TOTP, desafio de login e recuperação de uso único',{skip:process.env.DB_NAME!=='agendalec_test'||!BASE?.startsWith('http://127.0.0.1:')},async t=>{
    const {createOTP}=await import('@better-auth/utils/otp')
    const {base32}=await import('@better-auth/utils/base32')
    const u=await register()
    const password='Luar&Mar-4917!'
    const start=await call('/api/auth/two-factor/enable',{cookie:u.cookie,body:{password,method:'totp'}})
    assert.equal(start.status,200)
    const otp=createOTP(base32.decode(new URL(start.json.totpURI).searchParams.get('secret')))
    const verify=(cookie,code)=>call('/api/auth/two-factor/verify-totp',{cookie,body:{code}})
    assert.notEqual((await verify(u.cookie,'invalid')).status,200)
    const active=await verify(u.cookie,await otp.totp())
    assert.equal(active.status,200)
    const details=await call('/api/security',{cookie:active.cookie,body:{action:'list'}})
    assert.equal(details.status,200)
    assert.equal(details.json.two_factor_enabled,true)
    assert.ok(details.json.sessions.every(s=>!('token' in s)))
    const {prisma}=await import('../src/db.js')
    const [target]=await prisma.$queryRaw`SELECT current_database() AS name`
    assert.equal(target.name,'agendalec_test')
    t.after(async()=>{await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='USER' WHERE id=${u.id}::uuid`})
    await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='ADMIN' WHERE id=${u.id}::uuid`
    const signIn=()=>call('/api/auth/sign-in/email',{body:{email:u.email,password}})
    const challenge=await signIn()
    assert.equal(challenge.json.twoFactorRedirect,true)
    const recover=cookie=>call('/api/auth/two-factor/verify-backup-code',{cookie,body:{code:start.json.backupCodes[0]}})
    const login=await recover(challenge.cookie)
    assert.equal(login.status,200)
    const consoleResult=await call('/api/rpc/agenda_console',{cookie:login.cookie,body:{args:{section:'metrics'}}})
    assert.equal(consoleResult.status,200)
    assert.equal((await call('/api/auth/two-factor/disable',{cookie:login.cookie,body:{password}})).status,403)
    assert.equal((await call('/api/rpc/agenda_console',{cookie:login.cookie,body:{args:{section:'audit'}}})).status,403)
    assert.notEqual((await recover((await signIn()).cookie)).status,200)
    assert.equal((await call('/api/auth/sign-out',{cookie:login.cookie,body:{}})).status,200)
    assert.equal((await call('/api/db',{cookie:login.cookie,body:{table:'events',op:'select'}})).status,401)
  })

  test('verificação distingue a caixa local e preserva a resposta anônima',{skip:!process.env.TEST_OUTBOX},async()=>{
    const fs=await import('node:fs/promises')
    const {join}=await import('node:path')
    const user=await register()
    const send=cookie=>call('/api/auth/send-verification-email',{cookie,body:{email:user.email,callbackURL:BASE+'/security'}})
    const sent=await send(user.cookie)
    assert.equal(sent.status,200)
    assert.equal(sent.json.delivery,'local')
    const files=await fs.readdir(process.env.TEST_OUTBOX)
    const messages=await Promise.all(files.map(f=>fs.readFile(join(process.env.TEST_OUTBOX,f),'utf8')))
    const link=messages.find(m=>m.startsWith(user.email+'\n'))?.trim().split('\n').pop()
    assert.ok(link)
    const verified=await fetch(link,{redirect:'manual'})
    assert.equal(verified.headers.get('location'),BASE+'/security')
    const result=await call('/api/security',{cookie:user.cookie,body:{action:'list'}})
    assert.equal(result.json.email_verified,true)
    assert.equal((await send(user.cookie)).status,400)
    assert.equal((await send()).json.delivery,undefined)
  })

  test('recuperação local revoga sessão e rejeita token reutilizado',{skip:!process.env.TEST_OUTBOX},async()=>{
    const fs=await import('node:fs/promises')
    const {join}=await import('node:path')
    const u=await register()
    const sent=await call('/api/auth/request-password-reset',{body:{email:u.email,redirectTo:BASE+'/login'}})
    assert.equal(sent.status,200)
    const messages=await Promise.all((await fs.readdir(process.env.TEST_OUTBOX)).map(file=>fs.readFile(join(process.env.TEST_OUTBOX,file),'utf8')))
    const link=messages.find(m=>m.startsWith(u.email+'\n'))?.trim().split('\n').pop()
    assert.ok(link)
    const token=new URL(link).pathname.split('/').pop()
    const reset=()=>call('/api/auth/reset-password',{body:{token,newPassword:'Carambola-Rio982'}})
    assert.equal((await reset()).status,200)
    assert.notEqual((await reset()).status,200)
    assert.equal((await call('/api/security',{cookie:u.cookie,body:{action:'list'}})).status,401)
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
  test('eventos privados e validação de campos',async()=>{
    const a=await register(), b=await register()
    const table='events', id=randomUUID(), filters=[{col:'id',op:'eq',value:id}]
    assert.equal((await query(a,{table,op:'insert',values:{id,title:'Privado',start_at:new Date().toISOString()}})).status,200)
    for(const op of ['select','update','delete']){
      const r=await query(b,{table,op,filters,values:op==='update'?{title:'Outro'}:undefined,returning:true})
      assert.equal(r.status,200)
      assert.deepEqual(r.json.data,[])
    }
    assert.equal((await query(a,{table,op:'select',filters})).json.data[0].title,'Privado')
    assert.equal((await query(a,{table:'profiles',op:'update',values:{role:'ADMIN'}})).status,400)
    assert.equal((await query(a,{table,op:'select',offset:-1})).status,400)
    for (const [resource,record] of [
      ['routine_rules',{schedule_type:'fixed',valid_from:'2026-12-01',weekdays:[1]}],
      ...['tasks','habits','goals','notes','focus'].map(kind=>['planner_items',{kind}])
    ]) {
      const key=randomUUID()
      const match=[{col:'id',op:'eq',value:key}]
      const put=await query(a,{table:resource,op:'insert',values:{...record,id:key,title:'Pessoal'}})
      assert.equal(put.status,200,resource+' '+record.kind)
      for(const op of ['select','update','delete']){
        const result=await query(b,{table:resource,op,filters:match,values:op==='update'?{title:'Indevido'}:undefined,returning:true})
        assert.deepEqual(result.json.data,[])
      }
      assert.equal((await query(a,{table:resource,op:'select',filters:match})).json.data[0].title,'Pessoal')
    }
    const ownProfile=await query(b,{table:'profiles',op:'select',filters:[{col:'id',op:'eq',value:a.id}]})
    assert.deepEqual(ownProfile.json.data,[])
    assert.equal((await fetch(BASE+'/api/db',{method:'POST',headers:{origin:'https://invalid.example','content-type':'application/json',cookie:a.cookie},body:'{}'})).status,403)
    const login=await call('/api/auth/sign-in/email',{body:{email:a.email,password:'Luar&Mar-4917!'}})
    assert.equal((await query(login,{table,op:'select',filters})).json.data[0].title,'Privado')
    assert.equal((await call('/api/security',{cookie:a.cookie,body:{action:'others'}})).status,200)
    assert.equal((await query(login,{table,op:'select'})).status,401)
    assert.equal((await call('/api/auth/sign-up/email',{body:{name:'Teste',email:randomUUID()+'@example.org',password:'Luar&Mar-4917!',role:'ADMIN'}})).status,400)
  })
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
    assert.equal((await rpc(owner,'agenda_feedback',{topic:'Problema',message:title})).status,200)
    if (process.env.DB_NAME !== 'agendalec_test' || !/^http:\/\/127\.0\.0\.1:/.test(BASE)) return
    const {prisma} = await import('../src/db.js')
    t.after(() => prisma.$disconnect())
    const [target] = await prisma.$queryRaw`SELECT current_database() AS name`
    assert.equal(target.name,'agendalec_test')
    await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='SUPPORT' WHERE id=${other.id}::uuid`
    const support=await call('/api/auth/sign-in/email',{body:{email:other.email,password:'Luar&Mar-4917!'}})
    assert.equal(support.status,200)
    const inbox=await rpc(support,'agenda_messages',{section:'feedback'})
    assert.equal(inbox.status,200)
    const resource=inbox.json.data.find(row=>row.body===title).id
    assert.equal((await rpc(owner,'agenda_reply',{resource,message:'Resposta'})).status,403)
    assert.equal((await rpc(support,'agenda_reply',{resource,message:'Resposta'})).status,200)
    assert.equal((await rpc(owner,'agenda_replies',{resource})).json.data[0].body,'Resposta')
    assert.ok(inbox.json.data.every(row=>!('user_id' in row)))
    assert.equal((await rpc(support,'agenda_manage',{operation:'promote',target_id:owner.id})).status,403)
    const count = await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='ADMIN', manage_roles=true, manage_settings=true
      WHERE id=${other.id}::uuid AND id IN (SELECT id FROM users WHERE email=${other.email})`
    assert.equal(count,1)
    try {
      // A promoção revoga a sessão antiga. O login sem MFA não libera o console.
      assert.equal((await rpc(support,'agenda_console',{section:'users'})).status,401)
      const login=await call('/api/auth/sign-in/email',{body:{email:other.email,password:'Luar&Mar-4917!'}})
      assert.equal(login.status,200)
      other.cookie=login.cookie
      assert.equal((await rpc(other,'agenda_console',{section:'metrics'})).status,403)
      assert.equal((await query(other,{table,op:'select'})).json.data.length,0)
      assert.equal((await rpc(other,'agenda_manage',{operation:'promote',target_id:other.id,justification:'Teste integrado'})).status,403)
      await prisma.$executeRaw`UPDATE agenda_private.accounts SET suspended=true WHERE id=${other.id}::uuid`
      assert.equal((await query(other,{table,op:'select'})).status,401)
      assert.equal((await query(owner,{table,op:'select'})).json.data.length,1)
    } finally {
      await prisma.$executeRaw`UPDATE agenda_private.accounts SET role='USER',suspended=false,manage_roles=false,manage_settings=false WHERE id=${other.id}::uuid`
    }
  })
})
