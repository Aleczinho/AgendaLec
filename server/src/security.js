import { randomUUID } from 'node:crypto'

export function validPassword(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value)>72 || [...value].length<12) return false
  const compact=value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
  return new Set(value).size>=5 && !/^(password|senha|senhaforte|qwerty|agendalec|administrador|abcdefgh|12345678)\d*$/.test(compact)
}

// For one process only. Production replicas also need a shared ingress limit.
const windows = new Map()
export function limit(key,max,now=Date.now()) {
  let item=windows.get(key)
  if (!item || item.end<=now) {
    if(windows.size>=10000) {
      for(const [id,v] of windows) if(v.end<=now) windows.delete(id)
      if(!item && windows.size>=10000) return 60
    }
    item={end:now+60000,hits:0}
    windows.set(key,item)
  }
  return ++item.hits>max ? Math.ceil((item.end-now)/1000) : 0
}
export function guard(origins) {
  return (req,res,next)=>{
    req.id=randomUUID()
    res.set({'X-Request-ID':req.id,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
    const start=Date.now()
    const route=req.path.toLowerCase()
    const auth=route.startsWith('/auth/')
    if(auth) {
      // Never forward an address supplied by an untrusted client.
      req.headers['x-real-ip']=req.ip
      req.headers['x-forwarded-for']=req.ip
    }
    const admin=route.startsWith('/rpc/agenda_')
    const access=route==='/rpc/agenda_access'
    if(access) res.on('close',()=>{
      if(!res.writableFinished) console.warn(JSON.stringify({id:req.id,area:'agenda_access',aborted:true,ms:Date.now()-start}))
    })
    res.on('finish',()=>{
      if (auth || res.statusCode>=400 || Date.now()-start>1000)
        console.log(JSON.stringify({id:req.id,level:res.statusCode>=400?'warn':'info',
          area:auth?'auth':access?'agenda_access':admin?'platform':'api',status:res.statusCode,ms:Date.now()-start}))
    })
    if(req.method==='OPTIONS') return next()
    const origin=req.get('origin')
    if ((origin && !origins.includes(origin)) || (req.method==='POST' && req.get('sec-fetch-site')==='cross-site') ||
        (req.method==='POST' && !origin && req.headers.cookie)) return res.sendStatus(403)
    if(req.method==='POST' && !req.is('application/json') && Number(req.get('content-length'))!==0) return res.sendStatus(415)
    const sensitive=auth && req.method==='POST'
    const kind=sensitive ? (route.includes('two-factor')?'mfa':route.includes('sign-in')?'login':'auth') : admin?'rpc':'data'
    const retry=limit(req.ip+':'+kind, sensitive ? 20 : admin ? 120 : 600)
    if(retry) return res.set('Retry-After',String(retry)).status(429).json({code:'RATE_LIMITED'})
    next()
  }
}
