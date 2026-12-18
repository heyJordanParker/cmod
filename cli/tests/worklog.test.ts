import { expect, test } from 'bun:test'
import { workLine } from '../src/commands/worklog.js'

test.failing("a line of cmod serve's own log carries the time it was written, after the cmod serve prefix as the exit line does", () => {
  expect(workLine(new Date('2026-12-18T16:21:00.000Z'), 'messages to other devices in the last 60 s: 12')).toBe('cmod serve: 2026-12-18T16:21:00.000Z messages to other devices in the last 60 s: 12\n')
})
