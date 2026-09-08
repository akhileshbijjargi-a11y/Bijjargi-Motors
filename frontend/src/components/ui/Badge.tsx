import clsx from 'clsx'

export type BadgeTone = 'green' | 'yellow' | 'red' | 'blue' | 'grey'

// PRD section 48: colour semantics used consistently everywhere.
// green=match/healthy, yellow=warning/pending, red=variance/critical, blue=info, grey=inactive.
const TONE_BY_RESULT: Record<string, BadgeTone> = {
  MATCH: 'green',
  APPROVED: 'green',
  FOUND: 'green',
  RESOLVED: 'green',

  PENDING: 'yellow',
  PENDING_APPROVAL: 'yellow',
  UNVERIFIED: 'yellow',
  UNDER_REVIEW: 'yellow',
  NOT_COUNTED: 'yellow',
  IN_PROGRESS: 'yellow',
  SUBMITTED: 'yellow',

  INVESTIGATE: 'red',
  UNEXPECTED: 'red',
  STATUS_MISMATCH: 'red',
  NOT_FOUND: 'red',
  SHORT: 'red',
  EXCESS: 'red',
  REJECTED: 'red',
  OPEN: 'red',
  MISSING: 'red',
  ERROR: 'red',

  IGNORED: 'grey',
  INACTIVE: 'grey',
  APPROVED_ADJUSTMENT: 'blue',
  MATCHED: 'green',
  UNMATCHED: 'yellow',
}

export function toneForStatus(status: string): BadgeTone {
  return TONE_BY_RESULT[status] ?? 'blue'
}

export function Badge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return <span className={clsx('badge', `badge-${tone}`)}>{children}</span>
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={toneForStatus(status)}>{label ?? status.replace(/_/g, ' ')}</Badge>
}
