import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const origin='http://127.0.0.1:3011'
Object.assign(process.env,{TEST_OUTBOX:mkdtempSync(join(tmpdir(),'agenda-mail-')),NODE_ENV:'test',DB_NAME:'agendalec_test',DB_AUTO_MIGRATE:'false',
  API_HOST:'127.0.0.1',API_PORT:'3011',ALLOW_REGISTRATION:'true',SMTP_URL:'',
  BETTER_AUTH_URL:origin,TEST_API_URL:origin,TEST_ORIGIN:origin,BETTER_AUTH_SECRET:randomBytes(48).toString('hex')})
const {config}=await import('../src/config.js')
const url=new URL(config.databaseUrl)
if (url.pathname!=='/agendalec_test'||!['localhost','127.0.0.1'].includes(url.hostname)) throw Error('Requer agendalec_test local')
const cwd=fileURLToPath(new URL('../',import.meta.url))
const child=args=>spawn(process.execPath,args,{cwd,stdio:'inherit'})
const runtime = new URL(url)
if(process.env.TEST_RUNTIME_ROLE) runtime.username=process.env.TEST_RUNTIME_ROLE
const server=spawn(process.execPath,['src/index.js'],{cwd,stdio:'inherit',env:{...process.env,DATABASE_URL:runtime.href}})
try {
  let ready=false
  for(let i=0;i<50;i++){
    await wait(200)
    if(server.exitCode!==null) break
    if((await fetch(origin+'/api/ready').catch(()=>null))?.ok) { ready=true; break }
  }
  if(!ready||server.exitCode!==null) throw Error('API de teste indisponível')
  const [code]=await once(child(['--test','test/api.integration.js']),'exit')
  process.exitCode=code??1
} finally {server.kill('SIGTERM')}
