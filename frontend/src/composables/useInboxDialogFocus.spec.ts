// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import { useInboxDialogFocus } from './useInboxDialogFocus'

it('returns focus to the stable picker when its temporary option was removed', async () => {
  const origin = document.createElement('button')
  const stable = document.createElement('button')
  document.body.append(origin, stable)
  origin.focus()
  const open = ref(false)
  let restore!: (event: Event) => void
  const root = document.createElement('div')
  const app = createApp({
    setup() {
      restore = useInboxDialogFocus(open, () => stable)
      return () => h('div')
    },
  })
  app.mount(root)
  try {
    open.value = true
    await nextTick()
    origin.remove()
    open.value = false
    const event = new Event('closeAutoFocus', { cancelable: true })
    restore(event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(stable)
    stable.blur()
    open.value = true
    await nextTick()
    const afterPortalClosed = new Event('closeAutoFocus', { cancelable: true })
    restore(afterPortalClosed)
    expect(document.activeElement).toBe(stable)
  } finally {
    app.unmount()
    origin.remove()
    stable.remove()
  }
})
