const {chromium}=require('playwright-core')
const {AxeBuilder}=require('@axe-core/playwright')
const assert=require('node:assert/strict')
const origin=process.env.QA_ORIGIN || 'http://127.0.0.1:5187'
const admin=process.argv[2]==='admin'
async function test(email,password){
 const browser=await chromium.launch({channel:'chrome'})
 let step='start'
 try{
 const ctx=await browser.newContext({reducedMotion:'reduce'})
 const p=await ctx.newPage()
 p.setDefaultTimeout(6500)
 p.on('pageerror',e=>console.log('page error',e.name))
 p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),new URL(r.url()).pathname)})
 await ctx.route('**/*',r=>['127.0.0.1:5173','127.0.0.1:5187'].includes(new URL(r.request().url()).host)?r.continue():r.abort())
 const go=async path=>{step=path;await p.goto(origin+'/'+path);await p.locator('main h1').first().waitFor();await p.waitForTimeout(300)}
 const click=name=>p.getByRole('button',{name,exact:true}).first().click()
 const auth=async path=>{
 await go(path)
 await p.fill('#email',email);await p.fill('#password',password)
 await p.click('.auth-submit')
 await p.waitForSelector('.platform-nav')
 console.log(path,'ok')
 }
 if(!admin && process.argv[2]!=='fixture'){
 await auth('register')
 await p.click('.logout-button')
 await p.waitForSelector('#email')
 }
 await auth('login')
 if(!admin){
 await go('admin')
 assert.equal(new URL(p.url()).pathname,'/overview')
 assert.equal(await p.locator('a[href="/admin"]').count(),0)
 console.log('admin guard ok')
 for(const kind of ['categories','tasks','habits','notes','goals']){
 await go(kind+'?edit=new')
 await p.fill('input[name=title]','QA '+kind)
 if(kind==='tasks'){await p.fill('textarea[name=list]','Primeira parte');await p.selectOption('select[name=priority]','3')}
 if(kind==='goals'){await p.fill('input[name=target]','10');await p.fill('input[name=progress]','3')}
 await click('Salvar')
 await p.waitForSelector('dialog',{state:'detached'})
 await p.locator('.item-title').first().waitFor()
 if(kind==='tasks'){
 await click('Concluir');await click('Reabrir')
 await p.click('article summary');await p.click('article input[type=checkbox]');await p.waitForSelector('article input:checked')
 await p.waitForTimeout(260)
 await click('Editar');await p.fill('input[name=title]','QA atualizada');await click('Salvar')
 await p.getByText('QA atualizada').first().waitFor()
 }
 if(kind==='habits'){await click('Registrar hoje');await p.getByText('Desfazer hoje').waitFor()}
 console.log(kind,'ok')
 }
 await go('focus')
 await click('Iniciar');await p.waitForTimeout(1600);await click('Pausar')
 await p.getByText('Retomar').waitFor()
 await p.reload();await click('Retomar');await click('Encerrar')
 await p.locator('.entry').first().waitFor()
 await go('search')
 await p.fill('input[type=search]','QA')
 await p.locator('a.entry').first().waitFor()
 await go('reports')
 await p.locator('.stats').waitFor()
 await go('notifications');await p.check('input[type=checkbox]');await click('Marcar todas como lidas')
 await go('profile')
 const [download]=await Promise.all([p.waitForEvent('download'),click('Exportar meus dados em JSON')])
 const data=JSON.parse(require('fs').readFileSync(await download.path(),'utf8'))
 assert.equal(data.email,email); assert.equal(data.planner_items.length,6)
 assert.equal(data.planner_items.find(i=>i.kind==='tasks').checklist[0].done,true)
 console.log('focus, search, reports, export ok')
 await go('feedback');await p.fill('textarea','Teste local automatizado');await click('Enviar')
 await p.getByText('Solicitação enviada.').waitFor()
 }
 for(const path of admin?['admin','admin/users','admin/flags','admin/announcements','admin/feedback','admin/audit','admin/system']:['tasks','habits','goals','notes','focus','overview','routine','calendar','profile','search','reports','notifications','feedback']){
 await go(path)
 if(admin)assert.ok(await p.locator('.admin-area').count())
 if(path==='admin/users'){
   await p.selectOption('select[aria-label="Ordenar"]','users_name')
   await p.fill('input[aria-label="Pesquisar"]',email)
   await p.waitForTimeout(500)
   await p.locator('.entry summary').first().click()
   await p.getByText('Sua conta',{exact:false}).first().waitFor()
 }
 if(path==='admin/flags'){
   await p.locator('.entry button').first().click()
   await p.fill('input[name=reason]','Verificação local')
   await click('Cancelar')
   await p.waitForSelector('dialog',{state:'detached'})
   await p.emulateMedia({colorScheme:'dark'})
 }
 for(const [width,height] of [[320,568],[390,844],[768,1024],[1366,768]]){
 await p.setViewportSize({width,height})
 await p.waitForTimeout(70)
 const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
 assert.equal(overflow,0,path+' em '+width)
 if(width===390&&!admin)assert.equal(await p.locator('.platform-nav > :visible').count(),4)
 }
 const a=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()
 console.log(path,'alerts',await p.locator('[role=alert]').count(),a.violations.map(v=>[v.id,v.nodes[0].target]))
 }
 await go('settings')
 await p.check('input[value="escuro"]')
 await p.check('input[value="verde"]')
 assert.equal(await p.locator('.theme-preview[data-theme="escuro"]').getAttribute('data-palette'),'verde')
 await go('overview')
 await p.setViewportSize({width:390,height:844})
 await click('Mais')
 await p.locator('dialog a[href="/profile"]').click()
 await p.locator('a[href="/feedback"]').last().waitFor()
 console.log('E2E ok')
 }catch(e){console.log('failed',step,e.name);process.exitCode=1}
 finally{await browser.close()}
}
if(admin){
 process.stdin.setRawMode(true)
 console.log('Digite o e-mail e a senha locais separados por espaço, sem eco, e pressione Enter')
 let input=''
 process.stdin.on('data',chunk=>{if(chunk.includes(3)) process.exit(1); input+=chunk;if(/[\r\n]/.test(input)){process.stdin.pause();const [email,...parts]=input.trim().split(' ');test(email,parts.join(' '))}})
}else if(process.argv[2]==='fixture'){
 const {QA_EMAIL,QA_PASSWORD}=process.env
 assert(/^visual-[\da-f-]+@example.org$/.test(QA_EMAIL)&&QA_PASSWORD)
 test(QA_EMAIL,QA_PASSWORD)
}else{
 const email='qa-'+crypto.randomUUID()+'@example.org'
 console.log('fixture',email)
 test(email,crypto.randomUUID())
}
