import { createHmac } from 'node:crypto'
import { config } from './config.js'
import { prisma } from './db.js'

// HMAC avoids storing raw e-mail addresses, user IDs or IPs in the counter table.
export async function throttle(group,identity,quota){
  const key=createHmac('sha256',config.authSecret).update(group+'\n'+identity).digest('hex')
  const [row]=await prisma.$queryRaw`SELECT agenda_private.consume_limit(${key},${quota}::int) AS retry`
  return row.retry
}
