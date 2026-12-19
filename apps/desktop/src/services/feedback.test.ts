import { describe, expect, it } from 'vitest'
import { feedbackBody, feedbackTitle, githubIssueUrl, isValidEmail, mailtoUrl } from './feedback'

const draft = {
  message: 'The wire snaps wrong\nsecond line',
  email: '',
  appVersion: '0.1.0',
  os: 'windows',
}

describe('feedback', () => {
  it('titles from the first line and prefills a GitHub issue', () => {
    expect(feedbackTitle(draft.message)).toBe('Feedback: The wire snaps wrong')
    const url = new URL(githubIssueUrl(draft))
    expect(url.origin + url.pathname).toBe('https://github.com/M1cko25/Cirku/issues/new')
    expect(url.searchParams.get('body')).toContain('Cirku 0.1.0 · windows')
    expect(url.searchParams.get('body')).not.toContain('Reply to')
  })
  it('includes the email only when typed, and validates it', () => {
    expect(feedbackBody({ ...draft, email: 'a@b.co' })).toContain('Reply to: a@b.co')
    expect(isValidEmail('')).toBe(true)
    expect(isValidEmail('nope')).toBe(false)
  })
  it('mailto needs an address', () => {
    expect(mailtoUrl(draft)).toBeNull()
    expect(mailtoUrl(draft, 'hi@example.com')).toMatch(/^mailto:hi@example.com\?subject=/)
  })
})
