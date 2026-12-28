import { onUnmounted } from 'vue'

// Keep tall inbox filter forms within the viewport. Native dropdown positioning
// remains responsible for the trigger and dismissal; this bounds form panels.
export function useInboxPopover() {
  const active = new Map<HTMLElement, () => void>()
  function stop(panel: HTMLElement) {
    active.get(panel)?.()
    active.delete(panel)
  }
  function onPopoverToggle(event: Event) {
    const panel = event.currentTarget as HTMLElement
    stop(panel)
    if ((event as ToggleEvent).newState !== 'open') return
    const trigger = panel.closest('ot-dropdown')?.querySelector<HTMLElement>('[popovertarget]')
    if (!trigger) return
    let frame = 0
    const place = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!panel.isConnected || !panel.matches(':popover-open')) return
        const anchor = trigger.getBoundingClientRect()
        const padding = 12, gap = 6
        const below = Math.max(0, innerHeight - anchor.bottom - padding - gap)
        const above = Math.max(0, anchor.top - padding - gap)
        const down = below >= above
        panel.style.maxHeight = `${Math.max(44, down ? below : above)}px`
        panel.style.maxWidth = `${Math.max(44, innerWidth - 2 * padding)}px`
        panel.style.overflow = 'auto'
        const size = panel.getBoundingClientRect()
        panel.style.top = `${down ? anchor.bottom + gap : Math.max(padding, anchor.top - gap - size.height)}px`
        panel.style.left = `${Math.max(padding, Math.min(anchor.left, innerWidth - padding - size.width))}px`
      })
    }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
    observer?.observe(panel)
    active.set(panel, () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      observer?.disconnect()
    })
    place()
  }
  onUnmounted(() => {
    for (const panel of [...active.keys()]) stop(panel)
  })
  return { onPopoverToggle }
}
