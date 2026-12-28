// @vitest-environment happy-dom
import { createApp } from 'vue'
import { expect, it, vi } from 'vitest'
import Preview from './InboxIntegrationRecoveryPreview.vue'
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
it('shows scoped typed investigated values and preserves zero, false and missing values independently', () => {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(Preview, {
    preview: {
      execution_id: 'operation',
      run_id: 'run',
      case_id: 'case',
      case_version: 1,
      account_id: 'account',
      action: 'confirm_succeeded',
      eligible: true,
      confirmation: 'a'.repeat(64),
      manual_attestation: true,
      fact_only: false,
      remaining_steps_require_review: true,
      evidence_reference: 'INV-1',
      result_reference: 'RESULT-1',
      field_changes: [
        {
          id: 'count',
          label: 'Count',
          scope: 'case',
          kind: 'number',
          current: 10,
          proposed: 0,
        },
        {
          id: 'flag',
          label: 'Flag',
          scope: 'contact',
          kind: 'boolean',
          current: true,
          proposed: false,
        },
        {
          id: 'missing',
          label: 'Missing',
          scope: 'case',
          kind: 'text',
          current: 'Before',
          proposed: null,
        },
        {
          id: 'text',
          label: 'Text',
          scope: 'case',
          kind: 'text',
          current: 'Before',
          proposed: '<script>untrusted</script>',
        },
      ],
    },
  })
  try {
    app.config.globalProperties.$t=(key:string)=>key
  app.mount(root)
    const rows = root.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(4)
    expect(rows[0]!.querySelector('td:last-child')?.textContent?.trim()).toBe(
      '0',
    )
    expect(rows[1]!.querySelector('td:last-child')?.textContent?.trim()).toBe(
      'common.no',
    )
    expect(rows[2]!.querySelector('td:last-child')?.textContent?.trim()).toBe(
      'inboxInvestigation.empty',
    )
    expect(rows[1]!.querySelector('[data-scope=contact]')).toBeTruthy()
    expect(rows[0]!.textContent).toContain('inboxFields.kind.number')
    expect(root.textContent).toContain('inboxInvestigation.manualPreviewHelp')
    expect(root.textContent).toContain('inboxInvestigation.remainingReview')
    expect(root.textContent).not.toContain('inboxInvestigation.currentValue')
    expect(root.querySelector('script')).toBeNull()
    expect(root.querySelector('button')).toBeNull()
  } finally {
    app.unmount()
    root.remove()
  }
})
