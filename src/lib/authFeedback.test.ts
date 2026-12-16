import { describe, expect, it } from 'vitest'
import { authErrorMessage, passwordStrength } from './authFeedback'

describe('feedback de autenticação', () => {
  it('não revela se a conta existe', () => {
    const message = authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD' }, true)
    expect(message).toContain('conta não cadastrada')
    expect(authErrorMessage({ code: 'USER_NOT_FOUND' }, true)).toBe(message)
    expect(authErrorMessage({ status: 401 }, true)).toBe(message)
  })

  it('distingue bloqueios e falhas de conexão', () => {
    expect(authErrorMessage({ status: 429 }, true)).toContain('Muitas tentativas')
    expect(authErrorMessage({ status: 401, code: 'EMAIL_NOT_VERIFIED' }, true)).toContain('Confirme')
    expect(authErrorMessage(new Error('offline'), true)).toContain('conexão')
  })

  it.each([
    ['', 0], ['Ab3!xyz', 1], ['Password123456!', 1], ['Ab1!Ab1!Ab1!', 1],
    ['Mariana2026!#', 1], ['Sol7!Lua', 1], ['palavralonga', 2], ['Vento!42Luar', 3],
    ['piano montanha café nuvem', 3],
  ] as const)('avalia %s', (password, level) => {
    expect(passwordStrength(password, 'mariana@example.org').level).toBe(level)
  })
})
