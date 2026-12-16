// QA local. Use uma conta sintética exclusiva, nunca credenciais de produção.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const dir = path.join(require('node:os').tmpdir(), 'agendalec-qa', 'postgres')
fs.mkdirSync(dir, { recursive: true })
const { QA_EMAIL, QA_PASSWORD } = process.env
assert(/^visual-[\da-f-]+@example.org$/.test(QA_EMAIL) && QA_PASSWORD)
const phase = process.argv[2]
async function run(browser) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: {width:1366,height:900} })
  const p = await ctx.newPage()
  p.setDefaultTimeout(6500)
  await ctx.route('**/*', r => ['127.0.0.1:5173','127.0.0.1:5187'].includes(new URL(r.request().url()).host) ? r.continue() : r.abort())
  p.on('pageerror', e => console.error(e.name))
  const go = async route => {
    await p.goto((process.env.QA_ORIGIN || 'http://127.0.0.1:5187')+'/' + route)
    await p.locator('main h1').first().waitFor()
    await p.waitForTimeout(180)
  }
  const shot = async name => p.screenshot({path:path.join(dir,name+'.png'), style:'.sidebar-account {visibility:hidden}'})
  const auth = async route => {
    await go(route)
    await p.fill('#email', QA_EMAIL)
    await p.fill('#password', QA_PASSWORD)
    await p.click('.auth-submit')
    await p.waitForSelector('.platform-nav')
    console.log(route,'ok')
  }
  async function save(palette,mode) {
    await go('settings')
    await p.check('input[value="'+palette+'"]')
    await p.check('input[value="'+mode+'"]')
    await p.evaluate(() => window.scrollTo(0,0))
    if (await p.locator('.preferences-footer button').count()) {
      await p.click('.preferences-footer button')
      await p.waitForSelector('.preferences-footer [role=status]')
    }
    await p.evaluate(() => window.scrollTo(0,0))
    await p.waitForSelector('html[data-palette="'+palette+'"][data-theme="'+mode+'"]')
  }
  if (phase === 'register') {
    await auth('register')
    await p.click('.logout-button')
    await p.waitForSelector('#email')
  }
  await auth('login')
  if (['register','before'].includes(phase)) {
    await go('admin')
    assert.equal(new URL(p.url()).pathname,'/overview')
    for (const mode of ['claro','escuro']) {
      await save('violeta',mode)
      await shot('antes-'+mode+'-settings')
      await go('routine')
      await shot('antes-'+mode+'-routine')
    }
    return
  }
  if (phase === 'data') {
    await go('routine?new=rule')
    await p.fill('dialog input[required]', 'Leitura diária')
    for (const el of await p.locator('.routine-weekday-picker input').all()) await el.check()
    await p.locator('dialog input[type=time]').first().fill('09:00')
    await p.locator('dialog input[type=time]').last().fill('09:30')
    await p.click('dialog [type=submit]')
    await p.waitForSelector('dialog',{state:'detached'})
    await go('routine')
    await p.locator('.routine-timeline').first().waitFor()
    console.log('routine ok')
  }
  if (['data','event'].includes(phase)) {
    await go('calendar?new=event')
    await p.waitForURL('**/calendar')
    await p.fill('#event-start','14:00')
    await p.fill('[name=end_time]','15:00')
    await p.fill('#event-title','Planejamento mensal')
    await p.click('dialog [type=submit]')
    await p.waitForSelector('dialog',{state:'detached'})
    await go('routine')
    await p.getByText('Planejamento mensal').first().waitFor()
    console.log('event ok')
    return
  }
  const { AxeBuilder } = require('@axe-core/playwright')
  const report = []
  async function inspect(name, axe = false) {
    const overflow = await p.evaluate(() => {
      const issues = []
      for (const el of [document.documentElement,...document.querySelectorAll('dialog[open]')])
        if (el.scrollWidth > el.clientWidth + 1) issues.push(el.tagName+' '+el.scrollWidth+'/'+el.clientWidth)
      return issues
    })
    if (overflow.length) console.log(name,overflow)
    const issues = []
    if (axe) {
      const result = await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()
      for (const v of result.violations) issues.push([v.id,v.nodes[0].target,v.nodes[0].failureSummary])
      if (issues.length) console.log(name, issues.map(i=>i.slice(0,2)))
    }
    report.push({name,overflow,issues})
    await shot(name)
    fs.writeFileSync(path.join(dir,phase+'.json'),JSON.stringify(report,null,2))
  }
  async function contrast(preview = false) {
    return p.evaluate(preview => {
      const ctx = document.createElement('canvas').getContext('2d')
      const probe = (preview ? document.querySelector('.theme-preview') : document.body).appendChild(document.createElement('span'))
      probe.style.setProperty('transition','none','important')
      const color = token => {
        probe.style.color = 'var(--'+token+')'
        ctx.fillStyle = getComputedStyle(probe).color
        ctx.fillRect(0,0,1,1)
        return [...ctx.getImageData(0,0,1,1).data].slice(0,3)
      }
      const lum = token => color(token).reduce((sum,c,i) => {
        const x=c/255
        return sum+[0.2126,0.7152,0.0722][i]*(x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
      },0.05)
      const results = []
      function pair(a,b,min=4.5) {
        const x=lum(a)/lum(b)
        results.push({a,b,ratio:Math.max(x,1/x),min})
      }
      for(const bg of ['color-bg','color-sidebar','color-surface','color-surface-subtle','color-elevated','field-bg','color-header']) {
        for(const fg of ['color-text-primary','color-text-secondary','color-primary-dark']) pair(fg,bg)
        pair('focus-ring',bg,3)
      }
      for(const bg of ['color-primary','color-primary-dark','primary-active','color-error']) pair('primary-foreground',bg)
      for(const bg of ['color-surface','field-bg','color-header']) pair('control-border',bg,3)
      for(const status of ['error','success','warning','info']) pair('color-'+status,status+'-bg')
      pair('selected-foreground','selected-background')
      pair('promo-text','promo-start')
      pair('color-primary','color-bg')
      pair('color-primary','color-primary-soft')
      const canvas=color('color-bg')
      probe.remove()
      return {canvas,results}
    }, preview)
  }
  const ids = ['violeta','areia','verde','azul','rosa','vinho','laranja']
  if (phase === 'preview') {
    await go('settings')
    const canvases = new Set()
    for (const palette of ids) for (const mode of ['claro','escuro']) {
      await p.check('input[value="'+palette+'"]')
      await p.check('input[value="'+mode+'"]')
      const {canvas,results} = await contrast(true)
      assert(results.every(x=>x.ratio>=x.min))
      canvases.add(canvas.join(','))
    }
    assert.equal(canvases.size,14)
    await go('categories?edit=new')
    assert.equal(await p.inputValue('input[type=color]'),await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--category-default').trim()))
    console.log('14 previews, contrast and category ok')
    return
  }
  if (phase === 'verify') {
    await go('admin')
    assert.equal(new URL(p.url()).pathname, '/overview')
    await save('violeta','escuro')
    const saved = await p.evaluate(async () => {
      const { db } = await import('/src/lib/api.ts')
      const { patchPreferences } = await import('/src/services/preferences.ts')
      const { user } = await (await fetch('/api/auth/get-session')).json()
      if (!user.email.startsWith('visual-') || !user.email.endsWith('@example.org')) return false
      const read = async () => (await db.from('profiles').select('preferences').eq('id',user.id).single()).data.preferences
      const before = await read()
      const day = before.calendarReferenceDay === 1 ? 2 : 1
      await Promise.all([
        patchPreferences(user.id, () => ({ calendarReferenceDay:day })),
        patchPreferences(user.id, () => ({ accentPalette:'azul' })),
      ])
      const after = await read()
      await patchPreferences(user.id, () => ({calendarReferenceDay:before.calendarReferenceDay,accentPalette:before.accentPalette}))
      return after.calendarReferenceDay === day && after.accentPalette === 'azul' && after.theme === 'escuro'
    })
    assert(saved)
    console.log('concurrent saves ok')
    await p.emulateMedia({colorScheme:'light'})
    await p.check('input[value=automatico]')
    await p.check('input[value=verde]')
    await p.waitForTimeout(100)
    assert.equal(await p.locator('.theme-preview').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(238, 241, 235)')
    await go('routine')
    await p.waitForSelector('html[data-theme=escuro][data-palette=violeta]')
    await p.getByText('Planejamento mensal').first().waitFor()
    await p.locator('.routine-timeline').getByText('Leitura diária').first().waitFor()
    for (const width of [320,390,768,1280,1600]) {
      await p.setViewportSize({width,height:width<768?780:900})
      await p.click(width<768?'.platform-nav .more':'.group-menu')
      await inspect(width+'-menu',true)
      await p.keyboard.press('Escape')
    }
    await p.click('.collapse')
    await p.locator('.sidebar-link[href="/routine"]').focus()
    await p.waitForSelector('.rail-tip')
    await p.keyboard.press('Escape')
    await p.waitForSelector('.rail-tip',{state:'hidden'})
    assert(!report.some(x=>x.overflow.length || x.issues.length))
    console.log('preview, menu, keyboard ok')
    return
  }
  if (phase==='responsive') {
    await save('violeta','automatico')
    for(const colorScheme of ['light','dark']) {
      await p.emulateMedia({colorScheme})
      await p.waitForTimeout(80)
      assert.deepEqual((await contrast()).canvas,colorScheme==='light'?[242,240,247]:[23,21,29])
    }
    await p.click('.logout-button')
    await p.waitForSelector('#email')
    await inspect('login',true)
    await p.click('.auth-links button')
    await p.fill('#email',QA_EMAIL)
    await p.click('.auth-submit')
    await p.waitForSelector('.auth-success')
    console.log('recovery request ok')
    await auth('login')
    await p.waitForSelector('html[data-theme=automatico][data-palette=violeta]')
    for(const width of [320,390,768,1280,1600]) {
      await p.setViewportSize({width,height:width<768?780:900})
      for(const route of ['routine','overview','settings','calendar','tasks','admin']) {
        await go(route)
        await inspect(width+'-'+route,width===390)
        if(route==='routine') {
          await p.click('.routine-tools summary')
          await p.click('.routine-week-panel summary')
          await inspect(width+'-details')
          await p.click('.routine-heading .btn-primary')
          await inspect(width+'-dialog')
          await p.keyboard.press('Escape')
          await p.click(width<768?'.platform-nav .more':'.group-menu')
          await inspect(width+'-menu')
        }
      }
    }
    assert(!report.some(x=>x.overflow.length || x.issues.length),'Verifique responsive.json')
    return
  }
  assert.equal(phase,'matrix')
  for (const palette of ids) for (const mode of ['claro','escuro']) {
    const key=palette+'-'+mode
    const audit=palette==='violeta'
    console.log(key)
    await save(palette,mode)
    const values=await contrast()
    const failed=values.results.filter(x=>x.ratio<x.min)
    if(failed.length) console.log(failed)
    report.push({name:key,...values})
    await inspect(key+'-settings',audit)
    for(const route of ['overview','admin','calendar','routine','tasks']) {
      await go(route)
      await p.waitForSelector('html[data-palette="'+palette+'"][data-theme="'+mode+'"]')
      if(route==='admin') await p.waitForSelector('.admin-area .stats')
      await inspect(key+'-'+route,audit)
      if(route==='routine'){
        await p.click('.collapse')
        await p.locator('.sidebar-link[href="/routine"]').focus()
        await p.waitForSelector('.rail-tip')
        await inspect(key+'-tooltip')
        await p.keyboard.press('Escape')
        await p.click('.group-menu')
        await inspect(key+'-menu')
        await p.keyboard.press('Escape')
        await p.click('.routine-heading .btn-primary')
        await inspect(key+'-dialog',audit)
      }
      if(route==='calendar') {
        await p.click('.calendar-create-button')
        await p.fill('#event-title','Teste de validação')
        await p.fill('#event-start','15:00')
        await p.fill('[name=end_time]','14:00')
        await p.click('dialog [type=submit]')
        await p.waitForSelector('dialog [role=alert]')
        await inspect(key+'-error',audit)
      }
    }
  }
  assert(!report.some(x=>x.overflow?.length || x.issues?.length || x.results?.some(t=>t.ratio<t.min)),'Verifique matrix.json')
}
chromium.launch({channel:'chrome'}).then(async browser => {
  try { await run(browser) } finally { await browser.close() }
}).catch(e => { console.error(e.message); process.exitCode=1 })
