import { db } from '@/lib/api'

type Preferences = Record<string, unknown>

// O calendário, a rotina e a aparência compartilham o mesmo JSONB.
// Se outra aba gravar entre a leitura e a escrita, refazer a mesclagem.
export async function patchPreferences(id: string, patch: (current: Preferences) => Preferences) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await db.from('profiles').select('preferences').eq('id', id).maybeSingle()
    if (error) throw error
    const current = data?.preferences ?? {}
    const changes = patch(current)
    if (Object.keys(changes).every(key => current[key] === changes[key])) return
    const preferences = { ...current, ...changes }
    if (!data) {
      const result = await db.from('profiles').insert({ id, preferences })
      if (!result.error) return
      if (result.error.code !== '23505') throw result.error
      continue
    }
    const update = db.from('profiles').update({ preferences }).eq('id', id)
    const match = data.preferences === null
      ? update.is('preferences', null)
      : update.eq('preferences', current)
    const result = await match.select('id').maybeSingle()
    if (result.error) throw result.error
    if (result.data) return
  }
  throw new Error('As preferências mudaram durante a gravação. Tente novamente.')
}
