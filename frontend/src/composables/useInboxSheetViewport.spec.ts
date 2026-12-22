// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { expect, it } from 'vitest'
import { useInboxSheetViewport } from './useInboxSheetViewport'

it('follows keyboard viewport changes and removes listeners when unmounted', async () => {
  const original = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  const viewport = Object.assign(new EventTarget(), {
    height: 400,
    offsetTop: 0,
  })
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: viewport,
  })
  const root = document.createElement('div')
  const app = createApp({
    setup() {
      const style = useInboxSheetViewport()
      return () => h('div', { style: style.value })
    },
  })
  try {
    app.mount(root)
    await nextTick()
    expect(root.firstElementChild?.getAttribute('style')).toContain(
      '--inbox-sheet-height: 400px',
    )
    viewport.height = 250
    viewport.offsetTop = 10
    viewport.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(root.firstElementChild?.getAttribute('style')).toContain(
      '--inbox-sheet-height: 250px',
    )
  } finally {
    app.unmount()
    if (original) Object.defineProperty(window, 'visualViewport', original)
    else Reflect.deleteProperty(window, 'visualViewport')
  }
})
