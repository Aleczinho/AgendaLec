import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from './config.js'

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Roda o CLI do Prisma (instalado em node_modules) com a DATABASE_URL montada a partir do .env. */
export const prismaCli = args => new Promise((resolve, reject) => {
  const child = spawn('npx', ['--no-install', 'prisma', ...args], {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: config.databaseUrl },
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.on('data', chunk => { output += chunk })
  child.on('error', reject)
  child.on('close', code => resolve({ code, output: output.trim() }))
})

const fail = (what, output) => new Error(`Falha em ${what}:\n${output}`)

// Nunca adotar automaticamente um banco com histórico desconhecido.
export const runMigrations = async (log = console.log) => {
  const result = await prismaCli(['migrate', 'deploy'])
  if (result.code !== 0) throw fail('migrate deploy', result.output)
  const applied = [...result.output.matchAll(/Applying migration `([^`]+)`/g)].map(match => match[1])
  if (applied.length === 0) log('[migrate] banco já está atualizado')
  else applied.forEach(name => log(`[migrate] aplicada ${name}`))
}
