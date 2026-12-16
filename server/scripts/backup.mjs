import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, writeFile, readFile, readdir, unlink, rename } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'

const { PGDATABASE, PGHOST, PGUSER, BACKUP_DIR, RESTORE_DATABASE } = process.env
const run = (name, args) => {
  const result = spawnSync(name, ['-w', ...args], { stdio:['ignore','ignore','inherit'] })
  if (result.status !== 0) throw Error(name + ' failed')
}
async function digest(path) {
  const hash = createHash('sha256')
  for await (const block of createReadStream(path)) hash.update(block)
  return hash.digest('hex')
}
async function main() {
  if (!PGDATABASE || !PGHOST || !PGUSER || !isAbsolute(BACKUP_DIR || '') || !/^[a-z0-9_]+$/.test(PGDATABASE)) throw Error('environment')
  process.umask(0o077)
  const dir = join(BACKUP_DIR, PGDATABASE)
  const file = process.argv[2]
  if (file) {
    if (!/^\d{4}-\d\d-\d\dT\d{9}Z\.dump$/.test(file) || !/^agendalec_restore_[a-z0-9_]+$/.test(RESTORE_DATABASE || '') ||
        PGDATABASE === RESTORE_DATABASE || !['127.0.0.1','localhost'].includes(PGHOST)) throw Error('isolated restore required')
    const path = join(dir,file)
    if (await digest(path) !== (await readFile(path+'.sha256','utf8')).trim()) throw Error('checksum')
    // createdb fails if the destination exists. Never reuse a database.
    run('createdb',[RESTORE_DATABASE])
    run('pg_restore',['--exit-on-error','--single-transaction','-d',RESTORE_DATABASE,path])
    run('psql',['-X','-v','ON_ERROR_STOP=1','-d',RESTORE_DATABASE,'-c',
      'SELECT count(*) FROM public.users; SELECT count(*) FROM agenda_private.audit; SELECT count(*) FROM public.events;'])
    console.log('restore_ok')
    return
  }
  await mkdir(dir,{recursive:true,mode:0o700})
  const now = new Date()
  const path = join(dir,now.toISOString().replace(/[:.]/g,'')+'.dump')
  run('pg_dump',['-Fc','--lock-wait-timeout=10s','-f',path+'.partial',PGDATABASE])
  run('pg_restore',['-l',path+'.partial'])
  await writeFile(path+'.sha256',await digest(path+'.partial'),{flag:'wx'})
  await rename(path+'.partial',path)
  console.log('backup_ok',path)
  if (process.env.BACKUP_PRUNE !== 'yes') return
  const limits = ['DAYS','WEEKS','MONTHS'].map((k,i)=>Number(process.env['BACKUP_'+k] ?? [7,4,3][i]))
  if (limits.some(n=>!Number.isSafeInteger(n)||n<1)) throw Error('retention')
  const buckets = limits.map(()=>new Set())
  for (const name of (await readdir(dir)).filter(n=>/^\d{4}-\d\d-\d\dT\d{9}Z\.dump$/.test(n)).sort().reverse()) {
    const day = name.slice(0,10)
    const groups = [day, Math.floor((Date.parse(day)/86400000+3)/7), day.slice(0,7)]
    let keep = false
    groups.forEach((key,i)=>{
      if (!buckets[i].has(key) && buckets[i].size < limits[i]) { buckets[i].add(key); keep=true }
    })
    if (!keep && Date.parse(day)<now.getTime()-(limits[0]+1)*86400000) {
      await unlink(join(dir,name))
      await unlink(join(dir,name+'.sha256'))
    }
  }
}
main().catch(()=>{ console.error('backup_or_restore_failed'); process.exitCode=1 })
