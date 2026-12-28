import { expect, it } from 'vitest'
import en from '@/i18n/locales/en.json'
const screens = import.meta.glob('../**/*.vue', {query:'?raw',import:'default',eager:true}) as Record<string,string>
it('resolves static inbox labels in the English fallback',()=>{
 const missing = new Set<string>()
 for(const source of Object.values(screens)){
  for(const match of source.matchAll(/["'](inbox[A-Z][\w]+\.[\w.-]+)["']/g)){
   const key=match[1]!
   if(key.endsWith('.')) continue
   let value:unknown=en
   for(const part of key.split('.')) value=value && typeof value==='object' ? (value as Record<string,unknown>)[part] : undefined
   if(value===undefined)missing.add(key)
  }
 }
 expect([...missing]).toEqual([])
})
