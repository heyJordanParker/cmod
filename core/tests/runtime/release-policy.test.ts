import { expect, test } from 'bun:test'
import { defaultReleasePolicy, mayRelease, releasePolicyOf, withRelease } from '../../src/runtime/release-policy.js'
import type { ReleasePolicy, SessionProcess } from '../../src/session/session.js'

const policy: ReleasePolicy = { idleAfterMs: 120_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 4 * 3_600_000, restingAfterMs: 300_000 }
const readyAt = Date.parse('2026-12-07T10:00:00.000Z')
const ready = (changes: Partial<Pick<SessionProcess, 'status' | 'hasBackgroundWork'>> = {}): Pick<SessionProcess, 'status' | 'statusSince' | 'hasBackgroundWork' | 'startedAt'> => ({ status: 'ready', statusSince: new Date(readyAt).toISOString(), hasBackgroundWork: false, startedAt: '2026-12-07T09:00:00.000Z', ...changes })

test('mayRelease releases a ready process once it has been ready for idleAfterMs, and not before', () => {
  expect(mayRelease(ready(), policy, readyAt + 119_999, {})).toBe(false)
  expect(mayRelease(ready(), policy, readyAt + 120_000, {})).toBe(true)
})

test('mayRelease never releases a running, waiting, starting, or stopped process', () => {
  for (const status of ['running', 'waiting', 'starting', 'stopped', 'error'] as const) expect(mayRelease(ready({ status }), policy, readyAt + 10 * 3_600_000, {})).toBe(false)
})

test('mayRelease holds a ready process with background work until maxBackgroundHoldMs after it went ready', () => {
  const working = ready({ hasBackgroundWork: true })
  expect(mayRelease(working, policy, readyAt + policy.maxBackgroundHoldMs - 1, {})).toBe(false)
  expect(mayRelease(working, policy, readyAt + policy.maxBackgroundHoldMs, {})).toBe(true)
})

test('mayRelease holds a process whose session was shown within holdWhileShownMs, and counts the show as activity', () => {
  const shownAt = readyAt + 100_000
  expect(mayRelease(ready(), policy, shownAt + 89_999, { shownAt })).toBe(false)
  expect(mayRelease(ready(), policy, shownAt + 90_000, { shownAt })).toBe(false)
  expect(mayRelease(ready(), policy, shownAt + 120_000, { shownAt })).toBe(true)
  expect(mayRelease(ready(), { ...policy, holdWhileShownMs: false }, readyAt + 120_000, { shownAt: readyAt + 110_000 })).toBe(false)
})

test('mayRelease counts an open or a send after the process went ready as activity that restarts the idle clock', () => {
  expect(mayRelease(ready(), policy, readyAt + 150_000, { touchedAt: readyAt + 100_000 })).toBe(false)
  expect(mayRelease(ready(), policy, readyAt + 220_000, { touchedAt: readyAt + 100_000 })).toBe(true)
})

test("mayRelease never releases with idleAfterMs 'never'", () => {
  expect(mayRelease(ready(), { ...policy, idleAfterMs: 'never' }, readyAt + 100 * 3_600_000, {})).toBe(false)
})

test('releasePolicyOf reads the three cmod plugin options as durations, with never and off, and falls back to the defaults', () => {
  expect(releasePolicyOf({})).toEqual(defaultReleasePolicy)
  expect(releasePolicyOf({ releaseIdleAfter: 'never', releaseHoldWhileShown: 'off', releaseMaxBackgroundHold: '24h' })).toEqual({ idleAfterMs: 'never', holdWhileShownMs: false, maxBackgroundHoldMs: 86_400_000, restingAfterMs: 300_000 })
  expect(releasePolicyOf({ releaseIdleAfter: '30s' }).idleAfterMs).toBe(30_000)
  expect(() => releasePolicyOf({ releaseIdleAfter: 'soon' })).toThrow('"soon" is no duration')
})

test("a session's override replaces only the fields it names in the global policy", () => {
  expect(withRelease(defaultReleasePolicy, { idleAfterMs: 'never' })).toEqual({ ...defaultReleasePolicy, idleAfterMs: 'never' })
  expect(withRelease(defaultReleasePolicy, undefined)).toEqual(defaultReleasePolicy)
})

test('defaultReleasePolicy releases a session only after a day idle, so a session the person left for hours keeps its process', () => {
  expect(defaultReleasePolicy).toEqual({ idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 })
})

test('mayRelease never releases a pinned session, however long it has been ready', () => {
  expect(mayRelease(ready(), policy, readyAt + 1000 * 3_600_000, { isPinned: true })).toBe(false)
})

test('mayRelease releases a resting session restingAfterMs after it was last shown or ready, whichever is later, and holds it for background work', () => {
  const shownAt = readyAt + 3_600_000

  expect(mayRelease(ready(), { ...policy, idleAfterMs: 86_400_000 }, readyAt + 300_000, { isResting: true })).toBe(true)
  expect(mayRelease(ready(), { ...policy, idleAfterMs: 86_400_000 }, shownAt + 299_000, { isResting: true, shownAt })).toBe(false)
  expect(mayRelease(ready(), { ...policy, idleAfterMs: 86_400_000 }, shownAt + 300_000, { isResting: true, shownAt })).toBe(true)
  expect(mayRelease(ready({ hasBackgroundWork: true }), policy, readyAt + 300_000, { isResting: true })).toBe(false)
})
