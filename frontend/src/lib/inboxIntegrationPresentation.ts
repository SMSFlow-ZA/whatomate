// An external result never establishes the completion of its parent workflow.
export function integrationOutcomeTone(state: string) {
  if (state === 'succeeded') return 'success'
  if (state === 'failed') return 'danger'
  if (['unknown', 'submitting'].includes(state)) return 'warning'
  return 'neutral'
}

export function integrationWorkflowTone(state: string) {
  if (
    [
      'sequence_unknown',
      'sequence_review',
      'sequence_blocked',
      'unknown',
    ].includes(state)
  )
    return 'warning'
  if (['sent', 'applied'].includes(state)) return 'success'
  if (state === 'failed') return 'danger'
  return 'neutral'
}
