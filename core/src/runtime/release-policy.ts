import { parseDuration } from '../records.js'
import type { ReleasePolicy, SessionProcess } from '../session/session.js'

export const defaultReleasePolicy: ReleasePolicy = { idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 }

export const releaseOptions = ['releaseIdleAfter', 'releaseHoldWhileShown', 'releaseMaxBackgroundHold', 'releaseRestingAfter'] as const

export type ReleaseActivity = { readonly shownAt?: number; readonly touchedAt?: number; readonly isPinned?: boolean; readonly isResting?: boolean }

export function releasePolicyOf(options: Readonly<Record<string, unknown>>): ReleasePolicy {
  const { releaseIdleAfter, releaseHoldWhileShown, releaseMaxBackgroundHold, releaseRestingAfter } = options
  return {
    idleAfterMs: releaseIdleAfter === undefined ? defaultReleasePolicy.idleAfterMs : releaseIdleAfter === 'never' ? 'never' : parseDuration(String(releaseIdleAfter)),
    holdWhileShownMs: releaseHoldWhileShown === undefined ? defaultReleasePolicy.holdWhileShownMs : releaseHoldWhileShown === 'off' ? false : parseDuration(String(releaseHoldWhileShown)),
    maxBackgroundHoldMs: releaseMaxBackgroundHold === undefined ? defaultReleasePolicy.maxBackgroundHoldMs : parseDuration(String(releaseMaxBackgroundHold)),
    restingAfterMs: releaseRestingAfter === undefined ? defaultReleasePolicy.restingAfterMs : parseDuration(String(releaseRestingAfter)),
  }
}

export function withRelease(global: ReleasePolicy, override: Partial<ReleasePolicy> | undefined): ReleasePolicy {
  return { ...global, ...override }
}

export function mayRelease(process: Pick<SessionProcess, 'status' | 'statusSince' | 'hasBackgroundWork' | 'startedAt'>, policy: ReleasePolicy, now: number, { shownAt, touchedAt, isPinned, isResting }: ReleaseActivity): boolean {
  if (isPinned === true || policy.idleAfterMs === 'never' || process.status !== 'ready') return false
  const readySince = Date.parse(process.statusSince ?? process.startedAt)
  if (process.hasBackgroundWork && now - readySince < policy.maxBackgroundHoldMs) return false
  if (policy.holdWhileShownMs !== false && shownAt !== undefined && now - shownAt < policy.holdWhileShownMs) return false
  return now - Math.max(readySince, shownAt ?? 0, touchedAt ?? 0) >= (isResting === true ? policy.restingAfterMs : policy.idleAfterMs)
}
