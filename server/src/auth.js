import bcrypt from 'bcryptjs'
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { fromNodeHeaders } from 'better-auth/node'
import { config } from './config.js'
import { prisma } from './db.js'

import { createAuthMiddleware, APIError } from 'better-auth/api'
import { twoFactor } from 'better-auth/plugins'
import { throttle } from './throttle.js'
import { validPassword } from './security.js'
import { deliveryMode, sendResetPassword, sendVerificationEmail, passwordChanged, securityNotice } from './mail.js'

const BCRYPT_ROUNDS = 12

export const auth = betterAuth({
  appName: 'AgendaLec',
  baseURL: config.authUrl,
  basePath: '/api/auth',
  secret: config.authSecret,
  trustedOrigins: config.trustedOrigins,
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  plugins: [{
    id:'cookie-only-responses',
    async onResponse(response) {
      if(!response.headers.get('content-type')?.includes('application/json')) return
      if(!response.body || !response.ok) return
      const body=await response.clone().json().catch(()=>null)
      if(!body || typeof body!=='object') return
      // The web client authenticates exclusively with the HttpOnly cookie.
      if(Object.hasOwn(body,'token')) {
        body.authenticated=Boolean(body.token)
        delete body.token
      }
      if(body.session) {
        delete body.session.token
        delete body.session.ipAddress
      }
      const headers=new Headers(response.headers)
      headers.delete('content-length')
      return {response:Response.json(body,{headers,status:response.status})}
    }
  },twoFactor({
    issuer:'AgendaLec',
    schema:{user:{fields:{twoFactorEnabled:'two_factor_enabled'}}},
    backupCodeOptions:{storeBackupCodes:'encrypted'},
  })],
  disabledPaths:['/list-sessions','/revoke-session','/totp/generate','/two-factor/get-totp-uri'],
  emailVerification: {sendVerificationEmail, expiresIn:1800, sendOnSignUp:process.env.NODE_ENV==='production'},
  rateLimit:{enabled:true,window:60,max:120,customRules:{
    '/sign-in/email':{window:60,max:10},'/request-password-reset':{window:60,max:4},
    '/send-verification-email':{window:60,max:4},'/two-factor/*':{window:60,max:10},'/sign-up/email':{window:60,max:15},
  }},
  hooks: {
    before:createAuthMiddleware(async ctx=>{
      const body=ctx.body ?? {}
      const quotas={'/sign-in/email':10,'/sign-up/email':5,'/request-password-reset':4,'/send-verification-email':4}
      if(Object.hasOwn(quotas,ctx.path) && typeof body.email==='string'){
        const retry=await throttle(ctx.path,body.email.trim().toLowerCase(),quotas[ctx.path])
        if(retry) throw new APIError('TOO_MANY_REQUESTS',{code:'RATE_LIMITED',message:'Aguarde antes de tentar novamente.'},{'Retry-After':String(retry)})
      }
      if(ctx.path.startsWith('/two-factor/')){
        const retry=await throttle('second-factor',ctx.headers?.get('x-real-ip')??'unknown',20)
        if(retry) throw new APIError('TOO_MANY_REQUESTS',{code:'RATE_LIMITED'})
      }
      if (['role','permissions','isAdmin','isSuperAdmin','twoFactorEnabled','two_factor_enabled','emailVerified'].some(k=>Object.hasOwn(body,k)))
        throw new APIError('BAD_REQUEST',{message:'Campos não permitidos.'})
      const password=ctx.path==='/sign-up/email'?body.password:body.newPassword
      if(password!==undefined && !validPassword(password))
        throw new APIError('BAD_REQUEST',{code:'PASSWORD_POLICY',message:'Use ao menos 12 caracteres e até 72 bytes. Evite senhas comuns.'})
      if(ctx.path==='/two-factor/disable') {
        const {getSessionFromCtx}=await import('better-auth/api')
        const session=await getSessionFromCtx(ctx)
        if(!session?.user) throw new APIError('UNAUTHORIZED')
        const [access]=await prisma.$queryRaw`SELECT role FROM agenda_private.accounts WHERE id=${session.user.id}::uuid`
        if(!access||['ADMIN','SUPER_ADMIN'].includes(access.role)) throw new APIError('FORBIDDEN')
      }
      if(ctx.path==='/change-password') body.revokeOtherSessions=true
      if(ctx.path.startsWith('/two-factor/')) body.trustDevice=false
    }),
    after:createAuthMiddleware(async ctx=>{
      // Anonymous requests must keep Better Auth's generic, non-enumerating response.
      if (ctx.path === '/send-verification-email' && ctx.context.session?.user &&
          ctx.context.returned?.status === true) {
        return ctx.json({status:true,delivery:deliveryMode})
      }
      const current=ctx.context.newSession
      if(current && ['/two-factor/verify-totp','/two-factor/verify-backup-code'].includes(ctx.path)){
        await prisma.sessions.updateMany({where:{id:current.session.id,user_id:current.user.id},data:{mfa_at:new Date()}})
      }
      if(current && ctx.path==='/change-password') await passwordChanged?.({user:current.user})
      if(current && (ctx.path==='/two-factor/disable'||(ctx.path==='/two-factor/verify-totp'&&ctx.context.session))) await securityNotice?.({user:current.user})
    }),
  },
  emailAndPassword: {
    resetPasswordTokenExpiresIn:900,
    onPasswordReset:async ({user})=>passwordChanged?.({user}),
    enabled: true,
    disableSignUp: !config.allowRegistration,
    minPasswordLength: 12,
    maxPasswordLength: 200,
    autoSignIn: process.env.NODE_ENV!=='production',
    requireEmailVerification:process.env.NODE_ENV==='production',
    sendResetPassword,
    revokeSessionsOnPasswordReset: true,
    password: {
      hash: password => {
        if (!validPassword(password)) throw new APIError('BAD_REQUEST',{code:'PASSWORD_POLICY'})
        return bcrypt.hash(password, BCRYPT_ROUNDS)
      },
      verify: ({ hash, password }) => bcrypt.compare(password, hash),
    },
  },
  user: {
    modelName: 'users',
    fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
  },
  session: {
    modelName: 'sessions',
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    fields: {
      userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address',
      userAgent: 'user_agent', createdAt: 'created_at', updatedAt: 'updated_at',
    },
  },
  account: {
    modelName: 'accounts',
    fields: {
      accountId: 'account_id', providerId: 'provider_id', userId: 'user_id',
      accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token',
      accessTokenExpiresAt: 'access_token_expires_at', refreshTokenExpiresAt: 'refresh_token_expires_at',
      createdAt: 'created_at', updatedAt: 'updated_at',
    },
  },
  verification: {
    modelName: 'verifications',
    fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
  },
  databaseHooks: {
    user: {
      create: {
        after: async user => {
          await prisma.profiles.upsert({
            where: { id: user.id },
            create: { id: user.id, display_name: user.name || null },
            update: {},
          })
        },
      },
    },
  },
  advanced: {
    useSecureCookies:process.env.NODE_ENV==='production' || config.authUrl.startsWith('https:'),
    defaultCookieAttributes:{httpOnly:true,sameSite:'lax',path:'/'},
    ipAddress:{ipAddressHeaders:['x-real-ip']},
    database: { generateId: false, joins: false } },
})

const fail = (res, status, message, code) =>
res.status(status).json({ error: { message, code } })

/** Protege a API de dados usando a sessão de cookie validada pelo Better Auth. */
export const requireAuth = async (req, res, next) => {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session?.user) return fail(res, 401, 'Autenticação necessária. Entre novamente.', 'unauthenticated')
    req.user = { id: session.user.id, email: session.user.email, sessionId: session.session.id }
    return next()
  } catch (error) {
    return next(error)
  }
}
