// Run from the repository root. Never copy the development DB credentials.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { parse } from '../server/node_modules/dotenv/lib/main.js'

const check=process.argv[2]==='--check'
const url=new URL(check?'http://127.0.0.1:18080':process.argv[2] || 'http://localhost:8080')
if(url.protocol!=='http:' || url.origin+'/'!==url.href) throw Error('Informe apenas a origem HTTP da rede privada, com a porta.')
const secret=()=>randomBytes(36).toString('hex')
const filename=check?'.audit-dist/stack-check.env':'docker/stack.env'
if(check) mkdirSync('.audit-dist',{recursive:true})
if(!existsSync(filename)){
  const settings={IMAGE_TAG:check?'verify-local':'develop',APP_PORT:check?'127.0.0.1:18080':url.port||'80',
    BETTER_AUTH_URL:url.origin,BETTER_AUTH_SECRET:secret(),PG_BOOTSTRAP_PASSWORD:secret(),
    DB_PASSWORD:secret(),MIGRATION_PASSWORD:secret(),BACKUP_PASSWORD:secret(),
    ALLOW_REGISTRATION:check?'true':'false',SMTP_URL:'',SMTP_FROM:''}
  writeFileSync(filename,Object.entries(settings).map(([k,v])=>k+'='+v+'\n').join(''),{flag:'wx',mode:0o600})
  console.log('Configuração privada gerada em '+filename)
} else console.log('Configuração existente preservada em '+filename)

if(!check && existsSync('.env')){
  let text=readFileSync('.env','utf8')
  const current=parse(text)
  const examples=parse(readFileSync('.env.example'))
  const defaults={APP_PORT:'8080',IMAGE_TAG:'develop',TRUSTED_PROXY:'loopback'}
  for(const key of ['PG_BOOTSTRAP_PASSWORD','BACKUP_PASSWORD','MIGRATION_PASSWORD']) defaults[key]=secret()
  for(const [k,v] of Object.entries(examples)){
    if(current[k]) continue
    if(!Object.hasOwn(current,k)) text+='\n'+k+'='+(defaults[k]??v)
    else if(defaults[k]) text=text.replace(new RegExp('^'+k+'=[ \\t]*$','m'),k+'='+defaults[k])
  }
  writeFileSync('.env',text.trimEnd()+'\n',{mode:0o600})
  console.log('Configuração local conferida. Credenciais existentes preservadas.')
}
