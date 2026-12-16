import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css=readFileSync('src/styles/tokens.css','utf8')
function luminance(hex:string) {
  const rgb=hex.match(/[0-9a-f]{2}/gi)!.map(value=>parseInt(value,16)/255)
    .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722
}
for(const name of ['areia','violeta','azul','verde','vinho','laranja','rosa']){
  test('contraste dos tokens de texto em '+name,()=>{
    const block=css.split('[data-palette="'+name+'"] {')[1].split('}')[0]
    const colors=(token:string)=>['','dark-'].map(prefix=>block.split('--'+prefix+'color-'+token+':')[1].split(';')[0].trim())
    const value=(key:string)=>block.split('--'+key+':')[1].split(';')[0].trim()
    const buttons=[value('category-default'),value('dark-color-primary')]
    const foregrounds=['#ffffff',value('ink')]
    for(const mode of [0,1]){
      const button=luminance(buttons[mode])
      const foreground=luminance(foregrounds[mode])
      expect((Math.max(button,foreground)+.05)/(Math.min(button,foreground)+.05)).toBeGreaterThanOrEqual(4.5)
      for(const background of ['bg','surface','surface-subtle']){
        for(const text of ['text-primary','text-secondary']){
          const a=luminance(colors(background)[mode])
          const b=luminance(colors(text)[mode])
          expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
}
