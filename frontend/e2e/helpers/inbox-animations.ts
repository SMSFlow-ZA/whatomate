import type { Page } from '@playwright/test'

// Finish finite transitions explicitly: a paused transition never resolves
// animation.finished. Keep infinite activity indicators running and test their
// actual loading state separately rather than awaiting them for screenshots.
export async function settleInboxAnimations(page: Page) {
  await page.evaluate(async () => {
    for (const animation of document.getAnimations()) {
      if (!Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))) continue
      try { animation.finish() } catch { /* An animation may have been removed. */ }
    }
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
}
