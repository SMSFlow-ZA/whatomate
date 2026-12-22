import { onMounted, onUnmounted, ref } from 'vue'

// Keep essential sheet controls above a mobile keyboard. The visual viewport
// can shrink independently of CSS layout height or move during focused scroll.
export function useInboxSheetViewport() {
  const style = ref<Record<string, string>>({})
  let viewport: VisualViewport | null = null
  function update() {
    if (!viewport) return
    style.value = {
      '--inbox-sheet-height': `${Math.max(0, viewport.height)}px`,
      '--inbox-sheet-bottom': `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
    }
  }
  onMounted(() => {
    viewport = window.visualViewport
    update()
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
  })
  onUnmounted(() => {
    viewport?.removeEventListener('resize', update)
    viewport?.removeEventListener('scroll', update)
  })
  return style
}
