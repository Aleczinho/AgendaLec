export function authErrorMessage(error: unknown, login: boolean) {
  const { code, status, message } = (error ?? {}) as {
    code?: string
    status?: number
    message?: string
  }
  if (code === 'PASSWORD_POLICY') return 'Use pelo menos 12 caracteres e até 72 bytes. Evite senhas comuns.'
  if (status === 429 || /too many requests|rate limit/i.test(message ?? '')) {
    return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
  }
  if (code === 'EMAIL_NOT_VERIFIED' || /email not (confirmed|verified)/i.test(message ?? '')) {
    return 'Confirme seu e-mail antes de entrar.'
  }
  if (code === 'INVALID_EMAIL') return 'Digite um e-mail válido.'
  if (login && (status === 401 || code === 'INVALID_EMAIL_OR_PASSWORD' ||
    code === 'USER_NOT_FOUND' || code === 'INVALID_PASSWORD' ||
    /invalid login credentials|invalid email or password|user not found/i.test(message ?? ''))) {
    return 'E-mail ou senha incorretos, ou conta não cadastrada. Confira os dados ou cadastre-se.'
  }
  return 'Não foi possível concluir a operação. Verifique sua conexão e tente novamente.'
}

export function passwordStrength(password: string, email: string) {
  if (!password) return { level: 0, label: '', hint: 'Use pelo menos 12 caracteres.' }
  if (new TextEncoder().encode(password).length>72) return {level:1,label:'Longa demais',hint:'O limite é de 72 bytes. Acentos e emojis podem ocupar mais de um byte.'}
  if ([...password].length < 12) return { level: 1, label: 'Fraca', hint: 'Use pelo menos 12 caracteres.' }

  const normalized = password.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
  const name = email.split('@')[0].toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
  if ((name.length >= 4 && normalized.includes(name)) ||
      /senha|password|qwerty|abcdef|123456|654321|agendalec/.test(normalized) ||
      /(.{1,6})\1{2,}/u.test(normalized) || new Set(normalized).size < 5) {
    return { level: 1, label: 'Fraca', hint: 'Evite seu e-mail, sequências e repetições.' }
  }
  const groups = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[\p{P}\p{S}]/u]
    .filter(pattern => pattern.test(password)).length
  const phrase = new Set(password.trim().toLowerCase().split(/\s+/)).size >= 4
  if ((normalized.length >= 10 && password.trim().length >= 12 && groups >= 3) ||
      (normalized.length >= 16 && (groups >= 2 || phrase))) {
    return { level: 3, label: 'Forte', hint: 'Use esta senha apenas nesta conta.' }
  }
  return password.length < 12 && groups < 3
    ? { level: 1, label: 'Fraca', hint: 'Use 12 ou mais caracteres e varie letras, números e símbolos.' }
    : { level: 2, label: 'Média', hint: 'Experimente uma frase com quatro palavras sem relação.' }
}
