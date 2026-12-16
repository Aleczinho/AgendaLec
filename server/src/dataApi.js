import { accountSecurity } from './account.js'
import { authorize } from './authorization.js'
import { throttle } from './throttle.js'
import { Router } from 'express'
import { requireAuth } from './auth.js'
import { ApiError, toApiError } from './errors.js'
import { execute } from './dataOps.js'
import { RPCS, coerceArg } from './routineOps.js'

import { platformRpc, scoped, platformQuery } from './platform.js'

const sendError = (res, error) => {
  if (error.meta?.code === '42501') return res.status(403).json({error:{message:'Acesso negado.'}})
  if (error.code === 'P2010') return res.status(400).json({error:{message:'Operação inválida ou indisponível.'}})
  const apiError = toApiError(error)
  if (apiError) {
    return res.status(apiError.status).json({ data: null, error: { message: apiError.message, code: apiError.code } })
  }
  console.error(JSON.stringify({event:'data_error',status:500}))
  return res.status(500).json({ data: null, error: { message: 'Erro interno do servidor.' } })
}

export const dataRouter = Router()
dataRouter.use(requireAuth)
dataRouter.post('/security',async(req,res)=>{
  try {res.json(await accountSecurity(req))}
  catch(error){sendError(res,error)}
})

dataRouter.post('/db', async (req, res) => {
  try {
    const body = req.body ?? {}
    if(body.limit>=500){
      const retry=await throttle('bulk',req.user.id,120)
      if(retry) return res.set('Retry-After',String(retry)).sendStatus(429)
    }
    const result = await scoped(req, async tx => {
      const special = await platformQuery(tx, body)
      return special ?? execute(tx, req.user.id, body)
    })
    res.json({ ...result, error: null })
  } catch (error) {
    sendError(res, error)
  }
})

dataRouter.post('/rpc/:name', async (req, res) => {
  try {
    if (!req.body || Object.keys(req.body).some(k=>k!=='args') ||
        !req.body.args || Array.isArray(req.body.args) || typeof req.body.args !== 'object') {
      throw new ApiError('Argumentos inválidos.')
    }
    const rpc = Object.hasOwn(RPCS, req.params.name) ? RPCS[req.params.name] : undefined
    if (!rpc && Object.hasOwn(platformRpc,req.params.name)) {
      const name=req.params.name
      if(['agenda_manage','agenda_switch','agenda_revoke'].includes(name)) {
        const retry=await throttle('privileged',req.user.id,8)
        if(retry) return res.set('Retry-After',String(retry)).sendStatus(429)
      }
      const data = await scoped(req, tx => authorize(tx,req,name,req.body.args,
        ()=>platformRpc[name](tx,req.body.args)), name==='agenda_access')
      return res.json({data,error:null})
    }
    if (!rpc) throw new ApiError(`Função desconhecida: ${req.params.name}`, { status: 404, code: '42883' })
    const args = req.body?.args ?? {}
    if(Object.keys(args).some(k=>!rpc.args.some(([field])=>field===k))) throw new ApiError('Campo inválido.')
    const parsed = {}
    for (const [name, type] of rpc.args) {
      if (args[name] === undefined || args[name] === null) throw new ApiError(`Parâmetro obrigatório: ${name}`)
      parsed[name] = coerceArg(type, args[name], name)
    }
    await scoped(req, tx => rpc.run(tx, req.user.id, parsed))
    res.json({ data: null, error: null })
  } catch (error) {
    sendError(res, error)
  }
})
