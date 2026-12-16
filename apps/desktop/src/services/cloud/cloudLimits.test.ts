import { expect, it } from 'vitest'
import {
  assertDocumentSize,
  assertUploadSize,
  CloudLimitError,
  CLOUD_LIMITS,
  storageFullMessage,
} from './cloudLimits'
import { limitMessage } from './cloudProjectsService'

it('gives clear messages for each limit', () => {
  expect(() => assertUploadSize('model', CLOUD_LIMITS.modelBytes + 1, 'Kitchen')).toThrow(
    'This model is too big to upload (max 50 MB): Kitchen.',
  )
  expect(() => assertUploadSize('model', CLOUD_LIMITS.modelBytes)).not.toThrow()
  expect(() => assertUploadSize('part', CLOUD_LIMITS.partBytes + 1)).toThrow(CloudLimitError)
  expect(() => assertDocumentSize('x'.repeat(CLOUD_LIMITS.documentBytes + 1))).toThrow(
    /too big to sync/,
  )
  expect(storageFullMessage()).toBe(
    'Your cloud storage is full (500 MB). Delete old cloud projects to make room.',
  )
})

it('reads database limit errors', () => {
  expect(
    limitMessage(
      "limit:share_links_per_day:You've made many share links today, try again tomorrow.",
    ),
  ).toBe("You've made many share links today, try again tomorrow.")
  expect(limitMessage('permission denied')).toBeNull()
})
