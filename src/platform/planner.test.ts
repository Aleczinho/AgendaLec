import { expect, test } from 'vitest'
import { elapsed, habitStats, type Item } from './planner'

test('o foco usa timestamps, pausa e limita ao tempo da sessão',()=>{
  const timer={progress:20,target:60,running_since:'2026-04-01T12:00:00Z'}
  expect(elapsed(timer,Date.parse('2026-04-01T12:00:15Z'))).toBe(35)
  expect(elapsed(timer,Date.parse('2026-04-01T12:20:00Z'))).toBe(60)
  expect(elapsed({...timer,running_since:null},Date.now())).toBe(20)
})
test('a sequência ignora dias não previstos e a semana ainda incompleta',()=>{
  const habit={id:'h',starts:'2026-12-01',status:'pending',weekdays:[1,5],weekly:null} as Item
  const history=['2026-12-07','2026-12-11','2026-12-14'].map(day=>({day,habit_id:'h'}))
  const now=new Date(2026,11,15)
  expect(habitStats(habit,history,now,1).streak).toBe(3)
  expect(habitStats({...habit,weekly:2},history,now,1).streak).toBe(1)
})
