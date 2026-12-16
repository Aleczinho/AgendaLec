// Windows, only for an idle, standalone AgendaLec development cluster.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { cpSync, mkdtempSync, readFileSync, readdirSync, lstatSync, realpathSync, writeFileSync } from 'node:fs'
import { config } from '../src/config.js'
import { prisma } from '../src/db.js'
const pg=join(process.env.ProgramFiles,'PostgreSQL','18','bin','pg_ctl.exe')
const base=join(process.env.LOCALAPPDATA,'AgendaLec')
const original=join(base,'pg18')
const url=new URL(config.databaseUrl)
if(process.platform!=='win32'||process.argv[2]!=='--idle-local-only'||url.hostname!=='127.0.0.1'||url.port!=='55432'||url.pathname!=='/agendalec')
  throw Error('Requer o cluster local dedicado e confirmação de janela ociosa.')
const paths=dir=>readdirSync(dir,{recursive:true}).sort().filter(path=>{
  const info=lstatSync(join(dir,path))
  if(info.isSymbolicLink())throw Error('Link externo')
  return info.isFile()
})
function manifest(dir){
  return JSON.stringify(paths(dir).map(path=>[path,createHash('sha256').update(readFileSync(join(dir,path))).digest('hex')]))
}
function ctl(action,dir,log,extra=[]){
  execFileSync(pg,[action,'-D',dir,'-w','-t','30',...(action==='start'?['-l',log]:['-m','smart']),...extra],
    {windowsHide:true,stdio:'ignore'})
}
const counts=async db=>JSON.stringify(await db.$queryRaw`SELECT
  (SELECT count(*)::int FROM public.users) AS users,
  (SELECT count(*)::int FROM public.events) AS visible_events,
  (SELECT count(*)::int FROM agenda_private.accounts) AS accounts,
  (SELECT count(*)::int FROM agenda_private.audit) AS logs,
  (SELECT count(*)::int FROM public._prisma_migrations) AS migrations`)
const [state]=await prisma.$queryRaw`SELECT
 EXISTS(SELECT FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS busy,
 EXISTS(SELECT FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres','agendalec','agendalec_test')) AS other,
 pg_postmaster_start_time() AS started`
const pid=readFileSync(join(original,'postmaster.pid'),'utf8').split(/\r?\n/)
if(state.busy||state.other||realpathSync(pid[1])!==realpathSync(original)||pid[3]!=='55432'||
   Math.abs(state.started.getTime()/1000-Number(pid[2]))>3||readdirSync(join(original,'pg_tblspc')).length||
   ['standby.signal','recovery.signal'].some(name=>paths(original).includes(name)))throw Error('Ambiente não isolado ou em uso')
const before=await counts(prisma)
await prisma.$disconnect()
const root=mkdtempSync(join(base,'snapshot-'))
const copy=join(root,'backup')
const restore=join(root,'restore')
ctl('stop',original)
try {
  cpSync(original,copy,{recursive:true,errorOnExist:true,force:false})
  const expected=manifest(original)
  if(manifest(copy)!==expected)throw Error('Cópia divergente')
  writeFileSync(join(root,'sha256.json'),expected,{flag:'wx'})
} finally {ctl('start',original,join(base,'pg.log'))}
console.log('Snapshot verificado:',root)
cpSync(copy,restore,{recursive:true,errorOnExist:true,force:false})
if(manifest(restore)!==readFileSync(join(root,'sha256.json'),'utf8'))throw Error('Restauração divergente')
const listener=createServer()
await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve))
url.port=String(listener.address().port)
await new Promise(resolve=>listener.close(resolve))
ctl('start',restore,join(root,'restore.log'),['-o','-h 127.0.0.1 -p '+url.port+' -c archive_mode=off'])
const db=new prisma.constructor({datasources:{db:{url:url.href}},log:[]})
try {
  if(await counts(db)!==before)throw Error('Contagens divergentes')
  console.log('Cópia recuperada em porta isolada. Histórico e contagens conferidos.')
} finally {
  await db.$disconnect()
  ctl('stop',restore)
}
