// Uso:
//   node scripts/user.js create email@exemplo.com
//   node scripts/user.js password email@exemplo.com
import { Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import bcrypt from 'bcryptjs'
import { prisma } from '../src/db.js'
import { validPassword } from '../src/security.js'

const [command, rawEmail, unexpected] = process.argv.slice(2)
const BCRYPT_ROUNDS = 12

const usage = () => {
  console.error('Uso: node scripts/user.js <create|password> <email>')
  process.exitCode = 1
}

const askPassword = async () => {
  if (!stdin.isTTY) throw new Error('Use um terminal interativo.')
  const silent = new Writable({write(_chunk,_encoding,done){done()}})
  const rl = readline.createInterface({ input: stdin, output: silent, terminal:true })
  stdout.write('Senha (oculta) ')
  try { return await rl.question('') } finally { rl.close(); stdout.write('\n') }
}

try {
  if (unexpected !== undefined || !['create', 'password'].includes(command) || !rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    usage()
  } else {
    const email = rawEmail.trim().toLowerCase()
    const password = await askPassword()
    if (!validPassword(password)) {
      throw new Error('Use uma senha não previsível com 12 caracteres ou mais e até 72 bytes.')
    }


    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS)

    if (command === 'create') {
      const id = randomUUID()
      await prisma.$transaction(async tx => {
        const user = await tx.users.create({
          data: { id, name: email.split('@')[0], email, email_verified: false },
          select: { id: true },
        })
        await tx.profiles.create({ data: { id: user.id, display_name: email.split('@')[0] } })
        await tx.accounts.create({
          data: {
            id: randomUUID(), account_id: user.id, provider_id: 'credential',
            user_id: user.id, password: hash,
          },
        })
      })
      console.log(`Usuário criado: ${email}`)
    } else {
      const user = await prisma.users.findFirst({ where: { email }, select: { id: true } })
      if (!user) throw new Error('Usuário não encontrado.')
      await prisma.$transaction(async tx => {
        const updated = await tx.accounts.updateMany({
          where: { user_id: user.id, provider_id: 'credential', account_id: user.id },
          data: { password: hash, updated_at: new Date() },
        })
        if (updated.count === 0) throw new Error('Credencial de senha não encontrada para este usuário.')
        // Revoga as sessões existentes quando a senha é redefinida pelo administrador.
        await tx.sessions.deleteMany({ where: { user_id: user.id } })
      })
      console.log(`Senha atualizada: ${email}; sessões anteriores revogadas.`)
    }
  }
} catch (error) {
  console.error(error.name==='Error' ? error.message : 'Operação não concluída.')
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
