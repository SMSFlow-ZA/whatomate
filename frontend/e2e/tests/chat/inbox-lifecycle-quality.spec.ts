import { expect,test } from '@playwright/test'
import {createInboxTestContext} from '../../helpers/inbox'
import {createTestScope} from '../../framework'

test('native lifecycle keeps history stable and historical messaging read-only',async({page,request},testInfo)=>{
 test.setTimeout(90000)
 const scope=createTestScope('inbox-lifecycle-quality');const {api}=await createInboxTestContext(request,scope)
 const account=await api.createWhatsAppAccount({name:scope.name('inbox'),phone_id:scope.phone().replace(/\D/g,''),business_id:'100000000009',access_token:'synthetic-no-send'})
 const contact=await api.createContact(scope.phone(),scope.name('customer'))
 const path=`/api/inbox/accounts/${account.id}/contacts/${contact.id}`
 const url=`/chat/${contact.id}?inbox_account=${encodeURIComponent(account.name)}&inbox_account_id=${account.id}`
 try{
  expect((await api.put('/api/inbox/workflows',{enabled:true})).ok()).toBeTruthy()
  expect((await api.put(path,{status:'open'})).ok()).toBeTruthy()
  const profile=(await(await api.get('/api/me')).json()).data
  await page.context().addCookies((await request.storageState()).cookies)
  await page.addInitScript(user=>localStorage.setItem('user',JSON.stringify(user)),profile)
  await page.goto(url)
  const status=page.getByRole('combobox',{name:'Case status',exact:true})
  await expect(status).toHaveValue('open')
  await status.selectOption('pending');await expect(status).toHaveValue('pending')
  await page.getByRole('combobox',{name:'Case priority',exact:true}).selectOption('high')
  await expect(page.getByRole('combobox',{name:'Case priority',exact:true})).toHaveValue('high')
  await page.getByRole('button',{name:'Resolve',exact:true}).focus()
  await page.keyboard.press('Control+Alt+w');await expect(status).toHaveValue('waiting_customer')
  await status.selectOption('snoozed')
  const snooze=page.getByRole('dialog',{name:'Snooze case',exact:true})
  await expect(snooze).toBeVisible()
  const future=new Date(Date.now()+86400000),pad=(n:number)=>String(n).padStart(2,'0')
  await snooze.locator('input[type="datetime-local"]').fill(`${future.getFullYear()}-${pad(future.getMonth()+1)}-${pad(future.getDate())}T12:00`)
  await snooze.getByRole('button',{name:'Snooze case',exact:true}).click()
  await expect(snooze).not.toBeVisible();await expect(status).toHaveValue('snoozed')
  const old=(await(await api.get(path)).json()).data.case.id
  if(process.env.INBOX_CAPTURE){
   await page.setViewportSize({width:1680,height:945});await page.screenshot({path:testInfo.outputPath('inbox-lifecycle-controls-desktop.png'),animations:'disabled'})
   await page.setViewportSize({width:390,height:844})
   await page.getByRole('button',{name:'Case controls',exact:true}).click()
   const controls=page.getByRole('dialog',{name:'Case controls',exact:true});await expect(controls).toBeVisible()
   await page.screenshot({path:testInfo.outputPath('inbox-lifecycle-controls-mobile.png'),animations:'disabled'})
   await page.keyboard.press('Escape');await page.setViewportSize({width:1280,height:720})
  }
  await page.getByRole('button',{name:'Resolve',exact:true}).click()
  const resolution=page.getByRole('dialog',{name:'Resolve this case?',exact:true})
  await expect(resolution).toBeVisible()
  await resolution.getByRole('button',{name:'Resolve case',exact:true}).click()
  await expect(resolution).not.toBeVisible()
  await page.getByRole('button',{name:'Start new case',exact:true}).click()
  await expect(status).toHaveValue('open')
  const current=(await(await api.get(path)).json()).data.case.id;expect(current).not.toBe(old)
  await page.getByRole('button',{name:'Case details',exact:true}).click()
  await page.getByText('Case activity',{exact:true}).click()
  await expect(page.locator('.inbox-case-timeline')).toBeVisible()
  if(process.env.INBOX_CAPTURE){await page.setViewportSize({width:1680,height:945});await page.screenshot({path:testInfo.outputPath('inbox-lifecycle-activity-desktop.png'),animations:'disabled'});await page.setViewportSize({width:1280,height:720})}
  await page.goto(url+'&case_id='+old)
  await expect(page.getByRole('link',{name:'Return to current case',exact:true})).toBeVisible()
  await expect(page.getByRole('textbox',{name:'Type a message',exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Resolve',exact:true})).toHaveCount(0)
  if(process.env.INBOX_CAPTURE)await page.screenshot({path:testInfo.outputPath('inbox-lifecycle-history-readonly.png'),animations:'disabled'})
  await page.getByRole('link',{name:'Return to current case',exact:true}).click()
  await expect(status).toHaveValue('open')
  expect((await(await api.get('/api/inbox/automation')).json()).data.enabled).toBe(false)
 }finally{await api.del('/api/contacts/'+contact.id);await api.del('/api/accounts/'+account.id)}
})
