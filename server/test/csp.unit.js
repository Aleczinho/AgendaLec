import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ORIGIN = 'https://projeto-itia-dois.cloud.grupopw2c.com.br'
const nginx = readFileSync(new URL('../../docker/nginx.conf', import.meta.url), 'utf8')
const match = nginx.match(/add_header\s+Content-Security-Policy\s+"([^"]+)"/)
assert.ok(match, 'nginx deve definir uma unica Content-Security-Policy')

const policy = match[1]
const directives = new Map(
  policy.split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const [name, ...values] = part.split(/\s+/)
    return [name, values]
  }),
)
const values = name => directives.get(name) ?? []

test('CSP preserva as protecoes existentes', () => {
  assert.deepEqual(values('default-src'), ["'self'"])
  assert.deepEqual(values('object-src'), ["'none'"])
  assert.deepEqual(values('base-uri'), ["'none'"])
  assert.deepEqual(values('frame-ancestors'), ["'none'"])
  assert.deepEqual(values('form-action'), ["'self'"])
  assert.deepEqual(values('img-src'), ["'self'", 'data:', 'blob:'])
})

test('CSP autoriza somente as origens necessarias ao widget Omnia', () => {
  assert.deepEqual(values('script-src'), ["'self'", ORIGIN])
  assert.deepEqual(values('frame-src'), ["'self'", ORIGIN])
  assert.deepEqual(values('style-src'), ["'self'", "'unsafe-inline'", ORIGIN])
  assert.deepEqual(values('font-src'), ["'self'"])
})

test('CSP nao abre comunicacao direta nem permissoes inseguras', () => {
  assert.equal(directives.has('connect-src'), false)
  assert.equal(policy.includes('*'), false)
  assert.equal(policy.includes('unsafe-eval'), false)
  assert.equal(policy.includes('static.cloudflareinsights.com'), false)
  assert.equal(policy.includes('fonts.googleapis.com'), false)
  assert.equal(policy.includes('fonts.gstatic.com'), false)
  assert.equal(values('script-src').includes("'unsafe-inline'"), false)
  const elem = values('script-src-elem')
  if (elem.length > 0) assert.deepEqual(elem, ["'self'", ORIGIN])
})
