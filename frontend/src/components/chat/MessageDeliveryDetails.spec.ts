// @vitest-environment happy-dom
import { createApp } from 'vue'
import { expect, it } from 'vitest'
import MessageDeliveryDetails from './MessageDeliveryDetails.vue'
it('keeps separate attempts and explains unknown outcomes without suggesting another send',()=>{
 const root=document.createElement('div');document.body.append(root)
 const app=createApp(MessageDeliveryDetails,{channel:'whatsapp',attempts:[{id:'wa',channel:'whatsapp',status:'failed',is_fallback:false},{id:'sms',channel:'sms',status:'unknown',is_fallback:true,connection_id:'connection-reference'}]})
 app.mount(root)
 try{expect(root.textContent).toContain('WhatsApp · Failed');expect(root.textContent).toContain('SMS fallback · Unknown');expect(root.textContent).toContain('Wait for the delivery report');expect(root.querySelectorAll('button')).toHaveLength(0)}finally{app.unmount();root.remove()}
})
it('never represents an SMS as read even when older data has a read status',()=>{
 const root=document.createElement('div');const app=createApp(MessageDeliveryDetails,{channel:'sms',attempts:[{id:'sms',channel:'sms',status:'read',is_fallback:false}]});app.mount(root)
 try{expect(root.textContent).toContain('SMS · Delivered');expect(root.textContent).toContain('SMS has no read receipt');expect(root.textContent).not.toContain('SMS · Read')}finally{app.unmount()}
})
