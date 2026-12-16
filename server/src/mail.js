import { createTransport } from 'nodemailer'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { config } from './config.js'

const smtp = process.env.SMTP_URL ? createTransport(process.env.SMTP_URL) : null
const local = config.host === '127.0.0.1' && process.env.NODE_ENV !== 'production'
const outbox = join(homedir(), '.agendalec', 'outbox')

export const sendResetPassword = smtp || local ? async ({ user, url }) => {
  const subject = 'Redefina sua senha do AgendaLec'
  const text = 'Para escolher uma nova senha, abra este link pessoal. Se não solicitou a troca, ignore esta mensagem.\n' + url
  if (smtp) {
    await smtp.sendMail({ from:process.env.SMTP_FROM, to:user.email, subject, text })
    return
  }
  await mkdir(outbox, {recursive:true, mode:0o700})
  await writeFile(join(outbox, randomUUID()+'.txt'), [user.email,subject,text].join('\n'), {mode:0o600})
} : undefined
