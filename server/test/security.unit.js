import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limit, validPassword } from '../src/security.js'
import { acceptedByServer } from '../src/mail.js'
import { permissions } from '../src/authorization.js'
test('bcrypt não trunca novas senhas UTF-8',()=>{
  assert.equal(validPassword('um rio e três estrelas'),true)
  assert.equal(validPassword('password12345'),false)
  assert.equal(validPassword('A1!laranja'+'ç'.repeat(32)),false)
})
test('limite expira e separa operações',()=>{
  assert.equal(limit('login',1,0),0)
  assert.equal(limit('login',1,100),60)
  assert.equal(limit('rpc',1,100),0)
  assert.equal(limit('login',1,60000),0)
})
test('nega por padrão e exige MFA mesmo com grants legados',()=>{
  for (const role of ['ADMIN','SUPER_ADMIN','USER','invalid']) assert.deepEqual(permissions({role},false),[])
  assert.ok(!permissions({role:'ADMIN',manage_roles:true},true).includes('roles.assign'))
  assert.ok(permissions({role:'SUPER_ADMIN'},true).includes('roles.assign'))
  assert.deepEqual(permissions({role:'SUPER_ADMIN',suspended:true},true),[])
  assert.deepEqual(permissions({role:'SUPPORT'},true),['requests.read','requests.respond'])
})
test('só confirma a aceitação SMTP do destinatário esperado',()=>{
  const email='user@example.invalid'
  assert.equal(acceptedByServer({accepted:[email],rejected:[]},email),true)
  assert.equal(acceptedByServer({accepted:[],rejected:[email]},email),false)
  assert.equal(acceptedByServer({accepted:['other@example.invalid']},email),false)
  assert.equal(acceptedByServer({},email),false)
})
