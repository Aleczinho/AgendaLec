import {renderToStaticMarkup} from 'react-dom/server'
import {expect, test} from 'vitest'
import {DayView} from './DayView'

const date = new Date(2026,11,16)
const noop = () => {}
const props = {date, onEdit:noop, onDelete:noop, onToggleComplete:noop, onCreateEvent:noop}

test('não anuncia agenda vazia durante carregamento ou falha',()=>{
  expect(renderToStaticMarkup(<DayView {...props} events={[]} filtered={false} showEmpty={false}/>)).toBe('')
})

test('distingue os filtros ativos de um dia vazio',()=>{
  const filtered = renderToStaticMarkup(<DayView {...props} events={[]} filtered showEmpty/>)
  expect(filtered).toContain('filtros atuais')
  expect(filtered).not.toContain('Nenhum compromisso')
  const empty = renderToStaticMarkup(<DayView {...props} events={[]} filtered={false} showEmpty/>)
  expect(empty).toContain('Nenhum compromisso neste dia')
  expect(empty).toContain('Adicionar compromisso')
})

test('mantém itens disponíveis mesmo com falha parcial de carregamento',()=>{
  const event = {id:'1',date,title:'Reunião',start:'10:00',end:'11:00',allDay:false,category:''}
  const html=renderToStaticMarkup(<DayView {...props} events={[event]} filtered={false} showEmpty={false}/>)
  expect(html).toContain('Reunião')
  expect(html).not.toContain('calendar-empty')
})
