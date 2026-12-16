import { createTransport } from 'nodemailer'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { config } from './config.js'

const local = config.host === '127.0.0.1' && process.env.NODE_ENV !== 'production'
const smtp = process.env.SMTP_URL && process.env.NODE_ENV !== 'test'
  ? createTransport({url:process.env.SMTP_URL, requireTLS:true, tls:{rejectUnauthorized:true}, connectionTimeout:10000})
  : null
const outbox = process.env.NODE_ENV==='test' && process.env.TEST_OUTBOX ? process.env.TEST_OUTBOX : join(homedir(), '.agendalec', 'outbox')
export const verifyTransport = async () => smtp?.verify()
export const mailReady = Boolean(smtp || local)

export const deliveryMode = smtp ? 'smtp' : local ? 'local' : 'unavailable'

export function acceptedByServer(info, recipient) {
  return Array.isArray(info?.accepted) && info.accepted.length === 1 &&
    info.accepted[0].toLowerCase() === recipient.toLowerCase() && !info.rejected?.length
}

const message = (subject, intro) => mailReady ? async ({user,url}) => {
  if (url && new URL(url).origin !== config.authUrl) throw Error('Origem de e-mail inválida')
  const text = [intro,'Se você não fez esta solicitação, proteja sua conta.',url].filter(Boolean).join('\n')
  const link = url ? '<p><a href="'+url.replaceAll('&','&amp;').replaceAll('"','&quot;')+'">Continuar no AgendaLec</a></p>' : ''
  const html = '<main style="max-width:540px;margin:auto;font:16px/1.6 sans-serif"><strong>AgendaLec</strong><h2>'+subject+'</h2><p>'+intro+'</p>'+link+'Se você não fez esta solicitação, proteja sua conta.</main>'
  if (smtp) {
    try {
      const info = await smtp.sendMail({from:process.env.SMTP_FROM,to:user.email,subject,text,html})
      if (!acceptedByServer(info,user.email)) throw Error('Destinatário recusado')
      console.info(JSON.stringify({event:'smtp_accepted',status:info.response?.slice(0,3)}))
    } catch (error) {
      console.error(JSON.stringify({event:'smtp_failed',code:error.code,status:error.responseCode}))
      throw Error('Falha no envio')
    }
  } else {
    await mkdir(outbox,{recursive:true,mode:0o700})
    await writeFile(join(outbox, randomUUID()+'.txt'), [user.email,subject,text].join('\n'), {mode:0o600})
  }
} : undefined

export const sendResetPassword = message('Redefina sua senha','Abra o link pessoal em até 15 minutos.')
export const sendVerificationEmail = message('Verifique seu e-mail','Confirme este endereço em até 30 minutos.')
export const passwordChanged = message('Senha alterada','Sua senha foi atualizada e as outras sessões foram encerradas.')
export const emailChange = message('Alteração de e-mail','Confirme a mudança de endereço.')
export const securityNotice = message('Segurança da conta','A configuração da autenticação em dois fatores mudou.')
