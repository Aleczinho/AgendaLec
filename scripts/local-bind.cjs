// Docker Desktop may ignore bridge.host_binding_ipv4 for published ports.
// Recreate only this development stack's publishers, retaining the named DB volume.
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const socketPath = execFileSync('docker', ['context','inspect','--format','{{.Endpoints.docker.Host}}'], {encoding:'utf8'}).trim().replace(/^npipe:\/\//,'')
if (!/^\/\/\.\/pipe\/docker(DesktopLinuxEngine|_engine)$/.test(socketPath)) throw Error('Docker Desktop local necessário')
function api(method, path, body, tar=false) {
  return new Promise((resolve,reject)=>{
    const content = tar ? body : body ? Buffer.from(JSON.stringify(body)) : null
    const headers = content ? {'Content-Length':content.length,'Content-Type':tar?'application/x-tar':'application/json'} : {}
    const req=http.request({socketPath,method,path:'/v1.47/containers/'+path,headers},res=>{
      const chunks=[]
      res.on('data',c=>chunks.push(c))
      res.on('end',()=>{
        if(res.statusCode>=300) return reject(Error(method+' '+path+' HTTP '+res.statusCode))
        resolve(Buffer.concat(chunks))
      })
    })
    req.on('error',reject)
    req.end(content)
  })
}
async function bind(service,port) {
  const name='supabase_'+service+'_agendalec-local'
  const info=JSON.parse(await api('GET',name+'/json'))
  const host=info.HostConfig
  const ports=Object.values(host.PortBindings).flat()
  const network='agenda-local-only'
  if(host.NetworkMode!==network || ports.length!==1 || ports[0].HostPort!==String(port)) throw Error('Configuração local inesperada')
  if(ports[0].HostIp==='127.0.0.1') return
  if(service==='db'){
    const volume=info.Mounts.find(m=>m.Name===name && m.Destination==='/var/lib/postgresql/data')
    if(!volume) throw Error('Volume local não identificado')
    host.Binds=[name+':'+volume.Destination]
    host.Mounts=[]
  }
  const files=[]
  if(service==='kong') for(const f of ['custom_nginx.template','kong.yml','localhost.crt','localhost.key']){
    files.push(await api('GET',name+'/archive?path=/home/kong/'+f))
  }
  ports[0].HostIp='127.0.0.1'
  const aliases=info.NetworkSettings.Networks[network].Aliases
  await api('POST',name+'/stop')
  await api('POST',name+'/rename?name='+name+'_offline')
  try {
    const config={...info.Config,HostConfig:host,NetworkingConfig:{EndpointsConfig:{[network]:{Aliases:aliases}}}}
    await api('POST','create?name='+name,config)
    for(const file of files) await api('PUT',name+'/archive?path=/home/kong',file,true)
    await api('POST',name+'/start')
    console.log(service,'127.0.0.1',port)
  } catch(e) {
    console.error('Contêiner anterior preservado e parado:',name+'_offline')
    throw e
  }
}
;(async()=>{
  for(const [service,port] of [['kong',55421],['inbucket',55424],['db',55422]]) await bind(service,port)
})()