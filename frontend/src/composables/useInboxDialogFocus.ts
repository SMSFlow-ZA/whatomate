import { watch, type Ref } from 'vue'

// These dialogs can be opened by a shortcut or an external case action, so
// there may be no DialogTrigger for the primitive to restore focus to.
export function useInboxDialogFocus(
  open: Ref<boolean>,
  fallback?: () => HTMLElement | null,
) {
  let opener: HTMLElement | null = null
  watch(
    open,
    (value, previous) => {
      if (value && !previous)
        opener =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null
    },
    { flush: 'sync' },
  )
  return (event: Event) => {
    // A previous close transition can finish after the same dialog reopened.
    // Never let that stale callback pull focus behind the current modal.
    if (open.value) {
      event.preventDefault()
      return
    }
    const target =
      opener?.isConnected &&
      opener !== document.body &&
      opener !== document.documentElement
        ? opener
        : fallback?.()
    if (target?.isConnected) {
      event.preventDefault()
      target.focus({ preventScroll: true })
    }
  }
}
