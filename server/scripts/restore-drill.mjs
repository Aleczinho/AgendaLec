// Only for a disposable PostgreSQL cluster. Uses the native tools on PATH.
import { mkdtempSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'agendalec-drill-'))
const data=join(dir,'pg')
const socket=createServer()
await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve))
const port=String(socket.address().port)
await new Promise(resolve=>socket.close(resolve))
const password=randomBytes(32).toString('hex')
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:port,PGUSER:'drill',PGPASSWORD:password,
  PGDATABASE:'postgres',BACKUP_DIR:dir,RESTORE_DATABASE:'agendalec_restore_drill',BACKUP_PRUNE:'no'}
function run(cmd,args,input) {
  const r=spawnSync(cmd,args,{env,input,stdio:cmd==='pg_ctl'?'ignore':'pipe',encoding:'utf8',cwd:fileURLToPath(new URL('../',import.meta.url)),timeout:60000})
  if(r.status!==0) throw Error(cmd+' failed '+(r.error?.code??'')+' '+r.stderr?.replaceAll(password,'***').slice(-500))
  return r.stdout?.trim()
}
console.log('Synthetic drill',dir)
const pw=join(dir,'init.secret')
writeFileSync(pw,password+'\n',{flag:'wx',mode:0o600})
try {run('initdb',['-D',data,'-U','drill','--auth=scram-sha-256','--pwfile='+pw,'--encoding=UTF8','--locale=C'])}
finally {unlinkSync(pw)}
run('pg_ctl',['start','-w','-D',data,'-l',join(dir,'pg.log'),'-o','-p '+port+' -h 127.0.0.1'])
try {
  const sql=(db,query)=>run('psql',['-XAt','-v','ON_ERROR_STOP=1','-d',db,'-c',query])
  for (const migration of readdirSync(new URL('../prisma/migrations/',import.meta.url)).filter(n=>/^\d/.test(n)).sort()) {
    run('psql',['-X','-v','ON_ERROR_STOP=1','-f','prisma/migrations/'+migration+'/migration.sql'])
  }
  sql('postgres','CREATE ROLE agenda_runtime NOSUPERUSER NOBYPASSRLS')
  run('psql',['-X','-v','ON_ERROR_STOP=1','-v','runtime=agenda_runtime','-f','scripts/runtime-grants.sql'])
  const rights=sql('postgres',"SELECT has_function_privilege('agenda_runtime','agenda_private.bootstrap(uuid)','EXECUTE') OR has_table_privilege('agenda_runtime','agenda_private.audit','DELETE') OR has_table_privilege('agenda_runtime','agenda_private.accounts','UPDATE')")
  if(rights!=='f') throw Error('excess grants')
  sql('postgres',"SET ROLE agenda_runtime; INSERT INTO public.users(email,name) VALUES ('drill@example.invalid','Drill')")
  sql('postgres',`BEGIN;
    UPDATE public.users SET email_verified=true,two_factor_enabled=true WHERE email='drill@example.invalid';
    SELECT agenda_private.bootstrap(id) FROM public.users WHERE email='drill@example.invalid';
    DO $check$ BEGIN
      IF NOT EXISTS(SELECT FROM agenda_private.accounts WHERE role='SUPER_ADMIN') THEN RAISE EXCEPTION 'bootstrap failed'; END IF;
      BEGIN
        UPDATE agenda_private.accounts SET suspended=true WHERE role='SUPER_ADMIN';
        RAISE EXCEPTION 'unprotected owner';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      BEGIN
        PERFORM agenda_private.bootstrap(id) FROM public.users WHERE email='drill@example.invalid';
        RAISE EXCEPTION 'repeated bootstrap';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END $check$;
    ROLLBACK;`)
  console.log('Owner safeguards verified')
  console.log(run(process.execPath,['scripts/backup.mjs']))
  const file=readdirSync(join(dir,'postgres')).find(n=>n.endsWith('.dump'))
  console.log(run(process.execPath,['scripts/backup.mjs',file]))
  const check='SELECT count(*) FROM public.users JOIN agenda_private.accounts USING(id)'
  if(sql(env.RESTORE_DATABASE,check)!=='1') throw Error('row mismatch')
  console.log('Synthetic row and role restored')
  run('createdb',['-T',env.RESTORE_DATABASE,'agendalec_test'])
  run('psql',['-X','-v','ON_ERROR_STOP=1'], "ALTER ROLE agenda_runtime LOGIN PASSWORD '"+password+"';")
  env.DATABASE_URL='postgresql://drill:'+password+'@127.0.0.1:'+port+'/agendalec_test'
  env.TEST_RUNTIME_ROLE='agenda_runtime'
  env.DB_SSL='false'
  const results=run(process.execPath,['scripts/integration.js'])
  console.log(results.split('\n').filter(line=>/tests |pass |fail |skipped /.test(line)).join('\n'))
} finally {run('pg_ctl',['stop','-D',data,'-m','fast','-w'])}
