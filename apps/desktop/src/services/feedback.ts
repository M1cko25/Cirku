/** "Send feedback" (step 7.5): no server, the message goes into a prefilled GitHub issue or an email. */

export const FEEDBACK_ISSUE_URL = 'https://github.com/M1cko25/Cirku/issues/new'
/** Empty until Mico picks a support address; then the form also offers "Email instead". */
export const FEEDBACK_EMAIL = ''

export interface FeedbackDraft {
  readonly message: string
  /** Optional reply address; only included when the user typed one. */
  readonly email: string
  readonly appVersion: string
  readonly os: string
}

const MAX_URL_BODY = 6000

export function feedbackTitle(message: string): string {
  const first = message.trim().split(/\r?\n/)[0] ?? ''
  const short = first.length > 70 ? `${first.slice(0, 67)}…` : first
  return `Feedback: ${short || 'Cirku'}`
}

export function feedbackBody(draft: FeedbackDraft): string {
  const lines = [draft.message.trim(), '', '---', `Cirku ${draft.appVersion} · ${draft.os}`]
  if (draft.email.trim()) lines.push(`Reply to: ${draft.email.trim()}`)
  return lines.join('\n').slice(0, MAX_URL_BODY)
}

export function githubIssueUrl(draft: FeedbackDraft): string {
  const q = new URLSearchParams({
    title: feedbackTitle(draft.message),
    body: feedbackBody(draft),
    labels: 'feedback',
  })
  return `${FEEDBACK_ISSUE_URL}?${q.toString()}`
}

export function mailtoUrl(draft: FeedbackDraft, to = FEEDBACK_EMAIL): string | null {
  if (!to) return null
  const q = new URLSearchParams({
    subject: feedbackTitle(draft.message),
    body: feedbackBody(draft),
  })
  return `mailto:${to}?${q.toString().replace(/\+/g, '%20')}`
}

export function isValidEmail(email: string): boolean {
  return email.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}
