import { expect, test } from '@playwright/test'
import { createInboxTestContext } from '../../helpers/inbox'
import { createTestScope } from '../../framework'
import { inboxContrast } from '../../helpers/inbox-contrast'

test('reviews consent-based intake mapping without enabling collection or sends', async ({page,request},testInfo)=>{
  test.setTimeout(180000)
  const scope=createTestScope('guided-intake')
  const {api}=await createInboxTestContext(request,scope)
  expect((await api.put('/api/inbox/workflows',{enabled:true})).ok()).toBe(true)
  const before=(await(await api.get('/api/inbox/automation')).json()).data
  expect(before.dispatch_available).toBe(false)
  const definition=await api.post('/api/inbox/fields',{key:'intake_reference',label:'Enquiry reference',scope:'case',kind:'text',required_on_resolve:false})
  expect(definition.ok()).toBe(true)
  const field=(await definition.json()).data.definition
  const account=await api.createWhatsAppAccount({name:scope.name('inbox'),phone_id:scope.phone().replace(/\D/g,''),business_id:'100000000056',access_token:'synthetic-no-send'})
  const contact=await api.createContact(scope.phone(),'Example intake customer')
  const thread=`/api/inbox/accounts/${account.id}/contacts/${contact.id}`
  const opened=(await(await api.put(thread,{status:'open'})).json()).data.case
  const summary=await api.get(thread+'/intake?case_id='+opened.id)
  expect(summary.status(),await summary.text()).toBe(200)
  expect((await summary.json()).data).toMatchObject({case_id:opened.id,summaries:[],has_more:false})
  const profile=(await(await api.get('/api/me')).json()).data
  await page.context().addCookies((await request.storageState()).cookies)
  await page.addInitScript(user=>localStorage.setItem('user',JSON.stringify(user)),profile)
  await page.goto('/settings/custom-fields')
  await page.getByRole('tab',{name:'Guided intake',exact:true}).click()
  await page.locator('#intake-new-mapping').click()
  const form=page.locator('form').filter({has:page.getByRole('heading',{name:'New intake mapping',exact:true})})
  await form.getByLabel('Name',{exact:true}).fill('Enquiry details')
  await form.getByLabel('Description',{exact:true}).fill('Collect an agreed reference before human handoff.')
  await form.getByRole('button',{name:'Add answer mapping',exact:true}).click()
  await form.getByLabel('Answer 1 — input name',{exact:true}).fill('answer')
  expect(field.id).toMatch(/^[0-9a-f-]{36}$/)
  await form.getByRole('combobox',{name:'Answer 1 — destination field',exact:true}).selectOption(field.id)
  for(const width of [1366,390]) for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:width===390?844:1000})
    await page.evaluate(async value=>{
      document.documentElement.style.colorScheme=value
      await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
      for(const animation of document.getAnimations()) if(Number.isFinite(animation.effect?.getComputedTiming().endTime)) try{animation.finish()}catch{}
    },theme)
    await expect(form).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
    expect((await inboxContrast(page)).filter(row=>row.ratio+.02<row.minimum)).toEqual([])
    if(process.env.INBOX_CAPTURE)await page.screenshot({path:testInfo.outputPath(`guided-intake-editor-${theme}-${width}.png`),animations:'disabled'})
  }
  await form.getByRole('button',{name:'Save',exact:true}).click()
  await expect(page.getByText('Enquiry details',{exact:true})).toBeVisible()
  const mappings=(await(await api.get('/api/inbox/intake-mappings')).json()).data.mappings
  expect(mappings).toHaveLength(1)
  expect(mappings[0].enabled).toBe(false)
  expect(mappings[0].consent_key).toBe('consent')
  expect(mappings[0].fields[0].definition_id).toBe(field.id)
  await page.getByRole('button',{name:'Edit',exact:true}).click()
  await page.getByLabel('Name',{exact:true}).fill('Unsaved mapping edit')
  await page.getByRole('button',{name:'Back to guided intake',exact:true}).click()
  await expect(page.locator('dialog[open][role=alertdialog]')).toBeVisible()
  await page.locator('dialog[open][role=alertdialog]').getByRole('button',{name:/Keep editing|Stay/}).click()
  await expect(page.getByLabel('Name',{exact:true})).toHaveValue('Unsaved mapping edit')
  expect((await(await api.get('/api/inbox/automation')).json()).data).toEqual(before)
})
